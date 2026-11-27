// The collector, tested without any network use. The answers here are made up in the
// shape of real ones and are used only in these tests. Real recorded answers are tested
// in recordings.test.ts.

import { describe, expect, it } from "vitest";
import { PAGE_SIZE, parseAnswer, SEARCH_URL, searchRequest } from "../src/collect/google.ts";
import { CLIENT_NAME } from "../src/collect/transport.ts";
import { failed, fakeModelForTests } from "./doubles/fake-model-for-tests.ts";
import { adImage, misplaced, runResult } from "./helpers.ts";
import {
  sourceBody as answerBody,
  collect,
  fakeSource as live,
  LIVE_NOW as NOW,
  sourceAd,
} from "./live-helpers.ts";

const testAd = (n: number, first: string, last: string, over: Record<string, unknown> = {}) =>
  sourceAd(n, { "12": "Test Advertiser Inc.", "14": "example-builder.test", ...over }, first, last);

describe("the request", () => {
  it("asks for one day, with the end date exclusive, in the public page's own format", () => {
    const request = searchRequest("lovable.dev", "2026-10-01");
    expect(request.url).toBe(SEARCH_URL);
    expect(JSON.parse(request.form["f.req"] as string)).toEqual({
      "2": PAGE_SIZE,
      "3": { "6": 20261001, "7": 20261002, "12": { "1": "lovable.dev", "2": true } },
      "7": { "1": 1, "2": 0, "3": 2376 },
    });
  });

  it("rolls over the end of a month and of a year", () => {
    const end = (day: string) => JSON.parse(searchRequest("a.test", day).form["f.req"] as string)["3"]["7"];
    expect(end("2026-10-31")).toBe(20261101);
    expect(end("2026-12-31")).toBe(20270101);
    expect(end("2028-02-28")).toBe(20280229);
  });

  it("asks about the day eight weeks before collection, in the marketers' zone", async () => {
    const { transport, log } = live({ "example-builder.test": { body: "{}" } });
    const run = await collect(transport);
    expect(run.result.run.collection.asked_about_day).toBe("2026-10-01");
    const sent = JSON.parse(new URLSearchParams(String(log[0]?.init.body)).get("f.req") ?? "{}");
    expect(sent["3"]["6"]).toBe(20261001);
  });

  it("carries a generic client name and nothing that identifies a person", async () => {
    const { transport, log } = live({ "example-builder.test": { body: "{}" } });
    await collect(transport);
    const headers = log[0]?.init.headers as Record<string, string>;
    expect(Object.keys(headers).sort()).toEqual(["accept", "content-type", "user-agent"]);
    expect(headers["user-agent"]).toBe(CLIENT_NAME);
    expect(CLIENT_NAME).toBe("ads-research-script/0.1");
    expect(JSON.stringify(log)).not.toMatch(/cookie|authorization|@|token/i);
  });

  it("waits between requests and sends one request per domain", async () => {
    const competitors = [
      { name: "A", domains: ["a.test"] },
      { name: "B", domains: ["b.test", "b2.test"] },
    ];
    const { transport, log, sleeps } = live({
      "a.test": { body: "{}" },
      "b.test": { body: "{}" },
      "b2.test": { body: "{}" },
    });
    await collect(transport, { competitors });
    expect(log.length).toBe(3);
    expect(sleeps).toEqual([5000, 5000]);
  });
});

describe("reading an answer", () => {
  it("reads the ads with their first and last shown times", () => {
    const parsed = parseAnswer(answerBody([testAd(1, "2026-09-10T21:02:41Z", "2026-11-26T12:05:57Z")]));
    expect(parsed.problem).toBeNull();
    expect(parsed.ads).toEqual([
      {
        ref: "CR00000000000000000001",
        advertiserRef: "AR00000000000000000001",
        advertiser: "Test Advertiser Inc.",
        firstShown: "2026-09-10T21:02:41Z",
        lastShown: "2026-11-26T12:05:57Z",
        format: "text",
        landingDomain: "example-builder.test",
        url: "https://adstransparency.google.com/advertiser/AR00000000000000000001/creative/CR00000000000000000001?region=anywhere",
        imageUrl: "https://tpc.googlesyndication.com/archive/simgad/1001",
      },
    ]);
  });

  it("treats an empty answer as no ads, not as a failure", () => {
    expect(parseAnswer("{}")).toMatchObject({ ads: [], problem: null, hasMore: false });
  });

  it("says so when the answer is not the expected kind", () => {
    expect(parseAnswer("<html>blocked</html>").problem).toBe("the answer was not JSON");
    expect(parseAnswer("[]").problem).toBe("the answer was not an object");
    expect(parseAnswer('{"1": "x"}').problem).toBe("the answer's list of ads was not a list");
  });

  it("leaves out entries it cannot trust, and counts them", () => {
    const good = testAd(1, "2026-09-10T00:00:00Z", "2026-11-26T00:00:00Z");
    const parsed = parseAnswer(
      answerBody([
        good,
        null,
        "text",
        { ...good, "2": "CR1; DROP TABLE" },
        { ...good, "2": "../../etc/passwd" },
        { ...good, "1": "javascript:alert(1)" },
        { ...good, "6": { "1": "not a number" } },
        { ...good, "7": { "1": "99999999999999" } },
        { ...good, "6": undefined },
      ]),
    );
    expect(parsed.ads.length).toBe(1);
    expect(parsed.unusable).toBe(8);
  });

  it("builds links only from checked references, and takes an image link only from the expected host", () => {
    const good = testAd(1, "2026-09-10T00:00:00Z", "2026-11-26T00:00:00Z");
    const evil = { "3": { "3": { "2": '<img src="https://evil.test/x.png" onerror="alert(1)">' } } };
    const script = {
      "3": {
        "3": { "2": '<img src="https://tpc.googlesyndication.com/archive/simgad/1"><script>x</script>' },
      },
    };
    for (const over of [evil, script, { "3": "text" }, { "3": null }]) {
      const [ad] = parseAnswer(answerBody([{ ...good, ...over }])).ads;
      expect(ad?.imageUrl).toBeNull();
      expect(ad?.url.startsWith("https://adstransparency.google.com/advertiser/AR")).toBe(true);
    }
  });

  it("reports the total and that there is more", () => {
    const parsed = parseAnswer(answerBody([testAd(1, "2026-09-10T00:00:00Z", "2026-11-26T00:00:00Z")], true));
    expect(parsed.hasMore).toBe(true);
    expect(parsed.totalBetween).toEqual([1000, 2000]);
  });
});

describe("a collection run", () => {
  const body = answerBody([
    testAd(1, "2026-09-10T21:02:41Z", "2026-11-26T12:05:57Z"),
    testAd(2, "2026-06-26T10:00:00Z", "2026-10-20T12:00:00Z"),
  ]);

  it("turns ads into signals in the cases format and runs them through the engine", async () => {
    const { transport } = live({ "example-builder.test": { body } });
    const run = await collect(transport);
    expect(run.cases.week).toBe("2026-W48");
    expect(run.cases.timezone).toBe("Asia/Jerusalem");
    const signals = run.cases.signals as Record<string, unknown>[];
    expect(signals.map((s) => [s.id, s.type, s.competitor, s.channel, s.first_seen, s.last_seen])).toEqual([
      ["CR00000000000000000001", "ad", "TestCo", "google", "2026-09-10T21:02:41Z", "2026-11-26T12:05:57Z"],
      ["CR00000000000000000002", "ad", "TestCo", "google", "2026-06-26T10:00:00Z", "2026-10-20T12:00:00Z"],
    ]);
    expect(signals[0]).toMatchObject({
      source: "Google Ads Transparency Center",
      collected_at: "2026-11-26T13:00:00Z",
      replayed: false,
    });
    // Every collected id is accounted for by the engine.
    const placed = [...run.result.items.flatMap((i) => i.source_ids), ...run.result.skipped.map((s) => s.id)];
    expect(placed.sort()).toEqual(["CR00000000000000000001", "CR00000000000000000002"]);
    expect(run.result.run.collection).toMatchObject({
      mode: "live",
      requests: 1,
      answers: 1,
      missing_recordings: 0,
      ads_collected: 2,
    });
    expect(run.result.run.started_at).toBe("2026-11-26T13:00:00Z");
    // Two scripted readings and one scripted grouping, at the double's fixed price per call.
    expect(run.result.run.cost_usd).toBe(0.0003);
  });

  it("gives the same items when the collected cases are fed back as a file run", async () => {
    const { transport } = live({ "example-builder.test": { body } });
    const run = await collect(transport);
    const again = runResult(JSON.stringify(run.cases), { now: NOW });
    expect(again.items).toEqual(run.result.items);
    expect(again.skipped).toEqual(run.result.skipped);
  });

  it("reports an unreachable source and collects nothing for it", async () => {
    const { transport, entries } = live({});
    const run = await collect(transport);
    expect(run.cases.signals).toEqual([]);
    expect(run.result.items).toEqual([]);
    expect(run.result.run.errors).toEqual([
      "collect: Google Ads Transparency Center, TestCo (example-builder.test): the source could not be reached (TypeError); nothing was collected for it",
    ]);
    expect(entries[0]?.response).toMatchObject({ status: 0, body: "", failure: "TypeError" });
  });

  it("reports a refusal or a strange answer and collects nothing for it", async () => {
    for (const [answer, text] of [
      [{ status: 429, body: "slow down" }, "the source answered with status 429"],
      [{ status: 200, body: "<html>Sorry</html>" }, "the answer was not JSON"],
    ] as const) {
      const { transport } = live({ "example-builder.test": answer });
      const run = await collect(transport);
      expect(run.cases.signals).toEqual([]);
      expect(run.result.run.errors[0]).toContain(text);
      expect(JSON.stringify(run.result)).not.toMatch(/slow down|Sorry/);
    }
  });

  it("is marked incomplete, with what could not be done, when the ads could not be grouped", async () => {
    const { transport } = live({ "example-builder.test": { body } });
    const run = await collect(transport, {
      model: fakeModelForTests({ group: () => failed("call_failed") }),
    });
    expect(run.result.run.health).toEqual({
      status: "incomplete",
      problems: [
        "1 model call(s) failed or were refused.",
        "The ads of at least one competitor could not be grouped into angles.",
      ],
    });
  });

  it("says when the source has more ads than were collected", async () => {
    const { transport } = live({
      "example-builder.test": {
        body: answerBody([testAd(1, "2026-09-10T00:00:00Z", "2026-11-26T00:00:00Z")], true),
      },
    });
    const run = await collect(transport);
    expect(run.result.run.errors[0]).toBe(
      "collect: Google Ads Transparency Center, TestCo (example-builder.test): the source reports between 1000 and 2000 matching ads; only the first 100, in the source's order, were collected",
    );
  });
});

describe("which ads count as the competitor's own", () => {
  const body = answerBody([
    sourceAd(1),
    sourceAd(2, { "12": "LOVABLE LABS, INC" }),
    sourceAd(3, { "12": "Some Other Company Ltd" }),
  ]);
  const answering = (text: string) => async () => ({
    kind: "response" as const,
    response: { status: 200, fetched_at: "2026-11-26T13:00:00Z", body: text },
    replayed: false,
  });

  it("skips an ad placed by another advertiser, without spending a model call on it", async () => {
    const model = fakeModelForTests({
      group: () => ({ groups: [{ label: "One angle.", members: [1, 2] }] }),
    });
    const run = await collect(answering(body), {
      model,
      competitors: [{ name: "Lovable", domains: ["lovable.dev"], advertisers: ["Lovable Labs Inc."] }],
    });
    // The second ad's advertiser differs only in case and punctuation: it is the same company.
    expect(model.readCalls).toEqual([adImage(1), adImage(2)]);
    expect(run.result.run.collection.asked[0]).toMatchObject({ ads: 3, placed_by_other_advertisers: 1 });
    expect(run.result.skipped.find((s) => s.id === "CR00000000000000000003")?.reason).toBe(
      "Placed by another advertiser, not by the competitor's own company, so it does not show what the competitor runs.",
    );
    expect(run.result.items[0]?.source_ids).toEqual(["CR00000000000000000001", "CR00000000000000000002"]);
    expect(
      misplaced(
        [1, 2, 3].map((n) => `CR0000000000000000000${n}`),
        run.result,
      ),
    ).toEqual([]);
  });

  it("skips nothing for this reason when a competitor has no list of its own advertisers", async () => {
    const run = await collect(answering(body), {
      competitors: [{ name: "Lovable", domains: ["lovable.dev"] }],
    });
    expect(run.result.run.collection.asked[0]?.placed_by_other_advertisers).toBe(0);
    expect(run.result.skipped.some((s) => s.reason.startsWith("Placed by another advertiser"))).toBe(false);
  });

  it("says plainly which competitor the source has no ads for", async () => {
    const run = await collect(answering("{}"), {
      competitors: [{ name: "v0", domains: ["v0.app", "v0.dev"], advertisers: ["Vercel Inc."] }],
    });
    expect(run.result.run.errors).toEqual([
      "collect: Google Ads Transparency Center, v0: no ads were found under its own landing domains (v0.app, v0.dev), so this run does not cover it",
    ]);
    expect(run.result.run.collection.asked.map((c) => c.ads)).toEqual([0, 0]);
  });
});
