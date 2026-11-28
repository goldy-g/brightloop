import { describe, expect, it } from "vitest";
import { MAX_ERROR_LINES } from "../src/core/engine.ts";
import { MAX_SIGNALS } from "../src/core/parse.ts";
import { isErrorPageText, MAX_FIELD_CHARS } from "../src/core/signal.ts";
import type { Result } from "../src/core/types.ts";
import { ad, adRunning, cases, launch, misplaced, run, runResult, skippedReason } from "./helpers.ts";

function expectValid(result: Result): void {
  expect(Object.keys(result)).toEqual(["built_for", "items", "skipped", "run"]);
  expect(result.built_for).toBe("daniel");
  expect(Object.keys(result.run)).toEqual(["started_at", "cost_usd", "errors"]);
  expect(JSON.parse(JSON.stringify(result))).toEqual(result);
}

describe("input that is not a cases file", () => {
  const broken: [string, string][] = [
    ["empty text", ""],
    ["not JSON", "{ signals: [ oops"],
    ["JSON with a comment", '{ "signals": [] } // done'],
    ["a list at the top", "[1, 2, 3]"],
    ["a string at the top", '"signals"'],
    ["null", "null"],
    ["no signals field", '{"week": "2026-W43"}'],
    ["signals is an object", '{"signals": {"id": "a"}}'],
    ["signals is a string", '{"signals": "a,b,c"}'],
  ];
  for (const [name, text] of broken) {
    it(`gives an empty, honest result for: ${name}`, () => {
      const result = run(text);
      expectValid(result);
      expect(result.items).toEqual([]);
      expect(result.skipped).toEqual([]);
      expect(result.run.errors.length).toBeGreaterThan(0);
      expect(result.run.errors[0]).toMatch(/nothing could be read$/);
    });
  }

  it("does not repeat the broken input inside the error", () => {
    const result = run('{"signals": [ PLEASE-COPY-ME-INTO-THE-OUTPUT');
    expect(JSON.stringify(result)).not.toContain("PLEASE-COPY-ME");
  });

  it("reads a file that starts with a byte order mark", () => {
    const result = run(`\uFEFF${JSON.stringify(cases([launch("a")]))}`);
    expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
  });
});

describe("signals that cannot be used", () => {
  it("reports entries without a usable id in run.errors, since skipped needs an id", () => {
    const result = run(
      cases([null, 7, "text", [], {}, { id: "" }, { id: null }, { id: {} }, { id: true }, launch("ok")]),
    );
    expectValid(result);
    expect(result.skipped.map((s) => s.id)).toEqual(["ok"]);
    expect(result.run.errors.filter((e) => /^signals\[\d\]: /.test(e)).length).toBe(9);
  });

  it("skips an unknown or missing type, and says so in both places", () => {
    const result = run(cases([launch("a", { type: "rumour" }), launch("b", { type: 3 }), { id: "c" }]));
    for (const id of ["a", "b", "c"])
      expect(skippedReason(result, id)).toMatch(/not one of pricing, ad, launch/);
    expect(result.run.errors.filter((e) => e.includes("type is missing or is not one of")).length).toBe(3);
  });

  it("does not repeat an unknown type's text in the result", () => {
    const result = run(cases([launch("a", { type: "COPY-THIS-TYPE-TEXT" })]));
    expect(JSON.stringify(result)).not.toContain("COPY-THIS-TYPE-TEXT");
  });

  it("names every broken field of a malformed signal", () => {
    const result = run(cases([{ id: "a", type: "launch", competitor: 5, ts: "soon", text: "  " }]));
    const reason = skippedReason(result, "a");
    expect(reason).toMatch(/competitor is not text/);
    expect(reason).toMatch(/source is missing/);
    expect(reason).toMatch(/ts is not in a supported timestamp format/);
    expect(reason).toMatch(/text is empty/);
  });

  it("skips an ad whose dates are missing, unreadable or reversed", () => {
    const result = run(
      cases([
        ad("a", { first_seen: undefined }),
        ad("b", { last_seen: "last Tuesday" }),
        ad("c", { first_seen: "2026-10-19", last_seen: "2026-10-17" }),
        ad("d"),
      ]),
    );
    expect(skippedReason(result, "a")).toMatch(/first_seen is missing/);
    expect(skippedReason(result, "b")).toMatch(/last_seen is not in a supported/);
    expect(skippedReason(result, "c")).toMatch(/last_seen is before first_seen/);
    expect(skippedReason(result, "d")).toMatch(/Too new to make a case/);
  });

  it("skips a field that is too long instead of processing it", () => {
    const result = run(cases([launch("a", { text: "x".repeat(MAX_FIELD_CHARS + 1) })]));
    expect(skippedReason(result, "a")).toMatch(/text is longer than/);
  });

  it("skips a signal whose labeling fields carry hidden content", () => {
    const result = run(
      cases([
        launch("a", { source: "replit.com <!-- unseen -->" }),
        launch("b", { competitor: "Rep\u200Blit" }),
      ]),
    );
    expect(skippedReason(result, "a")).toMatch(/source carries hidden or instruction-like content/);
    expect(skippedReason(result, "b")).toMatch(/competitor carries hidden or instruction-like content/);
  });
});

describe("the kind of a signal comes from its type field, never from its id", () => {
  it("treats an id that looks like an ad as what its type says", () => {
    const longRun = { first_seen: "2026-08-02", last_seen: "2026-10-19" };
    const result = run(
      cases([
        launch("ad-999"),
        ad("sg-999", longRun),
        ad("pr-1", { text: "A different ad." }),
        launch("ad-117", longRun),
      ]),
    );
    // Typed as launches: out of scope, whatever the id says.
    expect(skippedReason(result, "ad-999")).toMatch(/launch signals are not used/);
    expect(skippedReason(result, "ad-117")).toMatch(/launch signals are not used/);
    // Typed as ads: judged as ads, whatever the id says.
    expect(result.items.map((i) => i.source_ids)).toEqual([["sg-999"]]);
    expect(skippedReason(result, "pr-1")).toMatch(/Too new to make a case/);
  });

  it("requires the fields of the stated type, whatever the id suggests", () => {
    // An id shaped like a launch, typed as an ad, with launch fields: it is a malformed ad.
    const result = run(cases([launch("sg-1", { type: "ad" })]));
    expect(skippedReason(result, "sg-1")).toMatch(/not a usable ad signal/);
  });
});

describe("ids", () => {
  it("keeps numbers and strings apart and returns each as it came", () => {
    const result = run(
      cases([launch(7), launch("7", { ts: "2026-10-20T10:00:00Z" }), launch(0), launch(-1.5)]),
    );
    expect(result.skipped.map((s) => s.id)).toEqual([7, "7", 0, -1.5]);
  });

  it("handles ids that are special names in JavaScript", () => {
    const ids = ["__proto__", "constructor", "toString", "hasOwnProperty", "length", "0", " ", "💥", "a\nb"];
    const result = run(cases(ids.map((id, i) => launch(id, { ts: `2026-10-${10 + i}T10:00:00Z` }))));
    expect(result.skipped.map((s) => s.id)).toEqual(ids);
    expect(misplaced(ids, result)).toEqual([]);
  });

  it("uses a repeated id once when the repeats are identical", () => {
    const result = run(cases([launch("a"), launch("a"), { ...launch("a") }]));
    expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
    expect(skippedReason(result, "a")).toMatch(/launch signals are not used/);
    expect(result.run.errors.some((e) => e.includes("appears 3 times with identical content"))).toBe(true);
  });

  it("skips a repeated id when the repeats differ, because it cannot be traced to one signal", () => {
    const result = run(cases([launch("a"), launch("a", { text: "Something else happened." })]));
    expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
    expect(skippedReason(result, "a")).toMatch(/appears 2 times in the input with different content/);
  });
});

describe("zone and week problems", () => {
  it("falls back to UTC and says so when the zone is unknown", () => {
    const result = run({ week: "2026-W43", timezone: "Mars/Olympus", signals: [launch("a")] });
    expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
    expect(
      result.run.errors.some((e) => e.includes("`timezone` is missing or is not a known time zone")),
    ).toBe(true);
  });

  it("says so when the week is missing", () => {
    const result = run({ timezone: "Asia/Jerusalem", signals: [launch("a")] });
    expect(result.run.errors.some((e) => e.includes("`week` is missing"))).toBe(true);
  });
});

describe("the run block", () => {
  it("carries the start time it was given and a cost of zero", () => {
    const result = run(cases([launch("a")]));
    expect(result.run.started_at).toBe("2026-11-26T09:00:00Z");
    const withMillis = runResult(JSON.stringify(cases([])), { now: new Date("2026-11-26T09:00:00.667Z") });
    expect(withMillis.run.started_at).toBe("2026-11-26T09:00:00Z");
    expect(result.run.cost_usd).toBe(0);
  });

  it("has an empty errors list when nothing went wrong", () => {
    const result = run(cases([launch("a"), ad("b")]));
    expect(result.run.errors).toEqual([]);
  });

  it("handles at most a fixed number of signals in one run, and skips the rest with that reason", () => {
    const many = Array.from({ length: MAX_SIGNALS + 2 }, (_, i) => launch(`m-${i}`));
    const result = run(cases(many));
    expect(
      misplaced(
        many.map((s) => s.id as string),
        result,
      ),
    ).toEqual([]);
    expect(skippedReason(result, `m-${MAX_SIGNALS - 1}`)).toMatch(/launch signals are not used/);
    expect(skippedReason(result, `m-${MAX_SIGNALS}`)).toBe(
      `The input has more signals than one run handles (${MAX_SIGNALS}). This one was not processed.`,
    );
    expect(result.run.errors).toContain(
      `input: more than ${MAX_SIGNALS} usable signals; the rest were skipped`,
    );
  });

  it("keeps run.errors readable when thousands of signals are broken", () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({ id: `m-${i}`, type: "nope" }));
    const result = run(cases(many));
    expect(result.skipped.length).toBe(3000);
    expect(result.run.errors.length).toBe(MAX_ERROR_LINES + 1);
    expect(result.run.errors.at(-1)).toMatch(/more problems/);
  });
});

describe("an error page is not an ad", () => {
  it("recognizes what an error page says", () => {
    for (const text of [
      "Google | 500. That's an error. | There was an error. Please try again later. That's all we know.",
      "500. That's an error. | There was an error. Please try again later. That's all we know.",
      "404. That’s an error.",
      "404 Not Found",
      "502 Bad Gateway",
      "Error 503 | Service Unavailable",
    ]) {
      expect(isErrorPageText(text), text).toBe(true);
    }
  });

  it("does not mistake ad copy for one", () => {
    for (const text of [
      "Build an app in a weekend. No code.",
      "Ship error-free apps with built-in tests.",
      "Tired of 404 pages? Build a site that works. Start free with Replit today and publish in minutes, with hosting included and no setup.",
      "Trusted by 500 teams. Start free.",
      "Fix bugs before your users find them.",
      "Pro plan shown at $25/month (was $20 last week).",
    ]) {
      expect(isErrorPageText(text), text).toBe(false);
    }
  });

  it("skips an ad whose text is one, however long it has been shown", () => {
    const result = run(cases([adRunning("a", 78, { text: "500. That's an error." })]));
    expect(result.items).toEqual([]);
    expect(skippedReason(result, "a")).toBe(
      "The source gave an image of an error page in place of this ad, so there is nothing to use.",
    );
  });
});

describe("links in the input", () => {
  it("keeps only links to the ad source's own pages and images", () => {
    const longRun = { first_seen: "2026-08-02", last_seen: "2026-10-19" };
    const source = "https://adstransparency.google.com/advertiser/AR1/creative/CR1?region=anywhere";
    const image = "https://tpc.googlesyndication.com/archive/simgad/123";
    const result = run(
      cases([
        ad("kept", { ...longRun, url: source, image_url: image }),
        ad("dropped", {
          ...longRun,
          text: "Ad B",
          url: "https://elsewhere.example/page",
          image_url: "https://elsewhere.example/x.png",
        }),
      ]),
    );
    const byId = Object.fromEntries(result.items.map((i) => [i.source_ids[0], i]));
    expect(byId.kept).toMatchObject({ ad_url: source, ad_image_url: image });
    expect(byId.dropped).toMatchObject({ ad_url: null, ad_image_url: null });
    expect(JSON.stringify(result)).not.toContain("elsewhere.example");
  });
});
