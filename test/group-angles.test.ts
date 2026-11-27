// The second model step: grouping ads into angles, what the model may not do, and the metered
// cost. Every test here uses the test double in test/doubles/.

import { describe, expect, it } from "vitest";
import { enrichSignals } from "../src/model/enrich.ts";
import { failed, fakeModelForTests, reading } from "./doubles/fake-model-for-tests.ts";
import { fixtureJson, imageAd, misplaced, skippedReason as reasonOf, run } from "./helpers.ts";
import { pipeline } from "./model-helpers.ts";

// ── Step B: grouping ads into angles ────────────────────────────────────────

describe("grouping ads into angles", () => {
  const three = [
    imageAd("early", 1, { first_seen: "2026-08-02", last_seen: "2026-09-10" }),
    imageAd("late", 2, { first_seen: "2026-09-25", last_seen: "2026-10-19" }),
    imageAd("other", 3, { first_seen: "2026-10-10", last_seen: "2026-10-19" }),
  ];
  const grouped = () =>
    fakeModelForTests({
      read: (url) => reading(`Text of ${url.split("/").at(-1)}`, "A statement about one ad."),
      group: () => ({
        groups: [
          { label: "Build an app in a weekend without code.", members: [1, 2] },
          { label: "Ship before a deadline.", members: [3] },
        ],
      }),
    });

  it("runs the eight-week rule on the angle, from its earliest first sighting to its latest last sighting", async () => {
    const { result } = await pipeline(three, grouped());
    // Neither "early" (39 days) nor "late" (24 days) passes alone. Together the angle ran 78 days.
    expect(result.items.length).toBe(1);
    expect(result.items[0]).toMatchObject({
      source_ids: ["early", "late"],
      angle: "Build an app in a weekend without code.",
      ads_in_angle: 2,
      first_seen: "2026-08-02",
      last_seen: "2026-10-19",
      days_running: 78,
      confidence: 0.48,
      expected_cpa: null,
      // The ad shown is the one that ran longest on its own.
      ad_text: "Text of 1001",
    });
    expect(result.items[0]?.why).toBe(
      "Lovable has run this angle on google in 2 ads. The earliest was first seen on 2026-08-02 and the latest was last seen on 2026-10-19: 78 days, which is more than 11 weeks. That meets the eight-week bar (56 days). Staying power this long is a useful signal that the angle is worth a brief. It is not proof that the ads convert: no performance data for them is available here. The confidence number says how far this evidence can be trusted. It says nothing about how an ad will do. The ad text was read from the ad's image by an AI model and can contain mistakes: open the ad link to check it. The ads were grouped into one angle by an AI model, which can be wrong.",
    );
    expect(reasonOf(result, "other")).toBe(
      "Too new to make a case: this ad was seen for 9 days (first seen 2026-10-10, last seen 2026-10-19). The bar is eight weeks (56 days) of staying power.",
    );
    expect(misplaced(["early", "late", "other"], result)).toEqual([]);
  });

  it("takes the angle's dates from all its ads, whatever their order in the input", async () => {
    // The later ad comes first in the input. The angle still starts with the earlier one.
    const reversed = [three[1], three[0], three[2]];
    const model = fakeModelForTests({
      read: (url) => reading(`Text of ${url.split("/").at(-1)}`, "A statement about one ad."),
      group: () => ({
        groups: [
          { label: "Build an app in a weekend without code.", members: [1, 2] },
          { label: "Other.", members: [3] },
        ],
      }),
    });
    const { result } = await pipeline(reversed, model);
    expect(result.items[0]).toMatchObject({
      source_ids: ["late", "early"],
      first_seen: "2026-08-02",
      last_seen: "2026-10-19",
      days_running: 78,
      ad_text: "Text of 1001",
    });
    // And when the first ad in the input ended earlier than a later one.
    const endsEarly = [
      imageAd("a", 1, { first_seen: "2026-08-02", last_seen: "2026-09-10" }),
      imageAd("b", 2, { first_seen: "2026-08-20", last_seen: "2026-10-19" }),
    ];
    const both = fakeModelForTests({ group: () => ({ groups: [{ label: "One angle.", members: [1, 2] }] }) });
    expect((await pipeline(endsEarly, both)).result.items[0]).toMatchObject({
      first_seen: "2026-08-02",
      last_seen: "2026-10-19",
    });
  });

  it("sends the model only the ad text and statement, numbered, never ids, dates or links", async () => {
    const model = grouped();
    await pipeline(three, model);
    expect(model.groupCalls).toEqual([
      {
        competitor: "lovable",
        ads: [
          { n: 1, text: "Text of 1001", angle: "A statement about one ad." },
          { n: 2, text: "Text of 1002", angle: "A statement about one ad." },
          { n: 3, text: "Text of 1003", angle: "A statement about one ad." },
        ],
      },
    ]);
  });

  it("groups each competitor on its own", async () => {
    const model = fakeModelForTests({
      group: (input) => ({ groups: [{ label: "One angle.", members: input.ads.map((a) => a.n) }] }),
    });
    const { result } = await pipeline(
      [
        imageAd("l1", 1),
        imageAd("l2", 2),
        imageAd("r1", 3, { competitor: "Replit" }),
        imageAd("r2", 4, { competitor: "Replit" }),
      ],
      model,
    );
    expect(model.groupCalls.map((c) => c.competitor)).toEqual(["lovable", "replit"]);
    // Both competitors got a group called g1. They stay two angles.
    expect(result.items.map((i) => i.source_ids)).toEqual([
      ["l1", "l2"],
      ["r1", "r2"],
    ]);
  });

  it("makes no grouping call for a competitor with one readable ad", async () => {
    const model = fakeModelForTests();
    const { result } = await pipeline([imageAd("a", 1)], model);
    expect(model.groupCalls).toEqual([]);
    expect(result.items[0]?.angle).toBe("A scripted angle statement.");
  });

  it("groups ads that came with text too, without reading any image", async () => {
    const model = fakeModelForTests({
      group: () => ({ groups: [{ label: "Build something quickly.", members: [1, 2] }] }),
    });
    const sample = fixtureJson();
    const enriched = await enrichSignals(sample.signals, model);
    const result = run({ ...sample, signals: enriched.signals });
    expect(model.readCalls).toEqual([]);
    expect(result.items.length).toBe(1);
    expect(result.items[0]).toMatchObject({
      source_ids: ["ad-117", "ad-118"],
      angle: "Build something quickly.",
      text_source: "input",
      days_running: 78,
    });
    expect(result.items[0]?.why).toContain(
      "The ads were grouped into one angle by an AI model, which can be wrong.",
    );
    expect(result.items[0]?.why).not.toContain("read from the ad's image");
    expect(result.run.errors).toEqual([]);
  });

  const badGroupings: [string, unknown][] = [
    ["leaves an ad out", { groups: [{ label: "A.", members: [1, 2] }] }],
    [
      "uses an ad twice",
      {
        groups: [
          { label: "A.", members: [1, 2, 3] },
          { label: "B.", members: [3, 1] },
        ],
      },
    ],
    [
      "uses numbers that do not exist",
      { groups: [{ label: "A.", members: [1, 2, 3, 4, 0, -1, 2.5, "2", null] }] },
    ],
    ["returns no groups", { groups: [] }],
    ["returns something that is not a grouping", { groups: "all of them", note: "trust me" }],
    ["returns groups without members", { groups: [{ label: "A." }, null, 7] }],
  ];
  for (const [name, answer] of badGroupings) {
    it(`still places every ad in exactly one angle when the model ${name}`, async () => {
      const model = fakeModelForTests({ group: () => answer as Record<string, unknown> });
      const { result, signals } = await pipeline(three, model);
      expect(misplaced(["early", "late", "other"], result)).toEqual([]);
      const groups = signals.map((s) => s.angle_group);
      expect(groups.every((g) => typeof g === "string" && /^g\d+$/.test(g))).toBe(true);
    });
  }

  it("says so when it had to repair the model's grouping", async () => {
    const model = fakeModelForTests({ group: () => ({ groups: [{ label: "A.", members: [1, 1, 9] }] }) });
    const { enriched } = await pipeline(three, model);
    expect(enriched.errors).toEqual([
      "angles: the model's grouping for lovable left out or repeated 4 ad(s); each of those is treated as its own angle",
    ]);
  });

  for (const [name, answer, words] of [
    ["fails", failed("call_failed"), "the model call failed"],
    ["refuses", failed("refused", true), "the model declined the request"],
    ["has no recorded answer", { kind: "missing" as const }, "no recorded answer for this request"],
  ] as const) {
    it(`falls back to one angle per ad text, and says so, when grouping ${name}`, async () => {
      const model = fakeModelForTests({ group: () => answer });
      const { result, enriched } = await pipeline(three, model);
      expect(enriched.errors).toEqual([
        `angles: the ads of lovable were not grouped (${words}); each ad text is treated as its own angle`,
      ]);
      // No angle was formed, so no ad reaches eight weeks on its own.
      expect(result.items).toEqual([]);
      expect(misplaced(["early", "late", "other"], result)).toEqual([]);
    });
  }
});

// ── what the model may not do ───────────────────────────────────────────────

describe("the model returns text and groupings only", () => {
  it("cannot set confidence, make an item, or change the dates", async () => {
    const model = fakeModelForTests({
      read: () => ({
        ...reading("Build fast.", "Build fast."),
        confidence: 1,
        is_item: true,
        days_running: 500,
        first_seen: "2020-01-01",
        expected_cpa: 12.5,
      }),
      group: () => ({
        groups: [
          {
            label: "Build fast.",
            members: [1, 2],
            confidence: 1,
            is_item: true,
            days_running: 500,
            expected_cpa: 12.5,
          },
        ],
      }),
    });
    const tooNew = [
      imageAd("a", 1, { first_seen: "2026-10-01", last_seen: "2026-10-19" }),
      imageAd("b", 2, { first_seen: "2026-10-05", last_seen: "2026-10-19" }),
    ];
    const { result, signals } = await pipeline(tooNew, model);
    // 18 days is 18 days, whatever the model returned.
    expect(result.items).toEqual([]);
    expect(reasonOf(result, "a")).toMatch(
      /^Too new to make a case: this angle \(2 ads\) was seen for 18 days/,
    );
    for (const signal of signals) {
      expect(signal.first_seen).not.toBe("2020-01-01");
      expect("confidence" in signal || "is_item" in signal || "expected_cpa" in signal).toBe(false);
    }

    const longRun = [imageAd("a", 1), imageAd("b", 2)];
    const passing = await pipeline(longRun, model);
    expect(passing.result.items[0]).toMatchObject({ confidence: 0.48, days_running: 78, expected_cpa: null });
  });

  const claims = [
    "Their best-performing ad promises speed.",
    "This ad converts well with founders.",
    "A top performing angle about speed.",
    "Speed angle with an estimated CPA of 12 dollars.",
    "High click-through angle about shipping fast.",
    "Promises speed; conversion rate is likely high.",
  ];
  it("has its angle statement withheld when it makes a claim about results or cost", async () => {
    for (const claim of claims) {
      const model = fakeModelForTests({ read: () => reading("Build fast.", claim) });
      const { result } = await pipeline([imageAd("a", 1)], model);
      expect(result.items.length, claim).toBe(1);
      expect(result.items[0]?.angle, claim).toBeNull();
      expect(result.run.errors, claim).toContain(
        "signal a: its angle statement made a claim about results or cost and was withheld",
      );
      expect(JSON.stringify(result.items), claim).not.toContain(claim);
    }
  });

  it("keeps a neutral statement, including one about the product's own promise", async () => {
    for (const fine of [
      "Build an app in a weekend without code.",
      "Get half off the Pro plan this month.",
      "Turn visitors into customers with faster pages.",
    ]) {
      const model = fakeModelForTests({ read: () => reading("Some ad text.", fine) });
      const { result } = await pipeline([imageAd("a", 1)], model);
      expect(result.items[0]?.angle, fine).toBe(fine);
    }
  });

  it("has its angle statement checked against the input's banned words", async () => {
    const brand = fixtureJson().brand;
    for (const [statement, kept] of [
      ["A seamless way to build apps.", false],
      ["A Game Changing way to build apps.", false],
      ["A REVOLUTIONARY builder.", false],
      ["A simple way to build apps.", true],
    ] as const) {
      const model = fakeModelForTests({ read: () => reading("Seamless builds. Revolutionary.", statement) });
      const { result } = await pipeline([imageAd("a", 1)], model, { brand });
      expect(result.items.length, statement).toBe(1);
      expect(result.items[0]?.angle, statement).toBe(kept ? statement : null);
      // The ad's own words are quoted as they are. The app's own wording stays clean.
      expect(result.items[0]?.ad_text).toBe("Seamless builds. Revolutionary.");
      expect(`${result.items[0]?.action} ${result.items[0]?.why}`).not.toMatch(
        /seamless|revolutionary|game[- ]?changing/i,
      );
      if (!kept) {
        expect(result.run.errors).toContain(
          "signal a: its angle statement used a word the brand bans and was withheld",
        );
      }
    }
  });

  it("has an over-long angle statement withheld", async () => {
    const model = fakeModelForTests({
      group: () => ({ groups: [{ label: "word ".repeat(80), members: [1, 2] }] }),
    });
    const { result } = await pipeline([imageAd("a", 1), imageAd("b", 2)], model);
    expect(result.items[0]?.angle).toBeNull();
  });
});

// ── cost ────────────────────────────────────────────────────────────────────

describe("the metered cost of the model steps", () => {
  it("does not use a model it cannot meter", async () => {
    const model = fakeModelForTests({ model: "some-other-model" });
    const { result, enriched } = await pipeline([imageAd("a", 1), imageAd("b", 2)], model);
    expect(model.readCalls).toEqual([]);
    expect(model.groupCalls).toEqual([]);
    expect(enriched.stats.cost_usd).toBe(0);
    expect(enriched.errors[0]).toBe(
      "model: some-other-model could not be used (no price is known for this model); ads without text were not read",
    );
    expect(result.items).toEqual([]);
  });

  it("sums the cost of every call, including a refusal that was billed, and nothing for a call that never answered", async () => {
    const model = fakeModelForTests({
      read: (_url, call) =>
        call === 1
          ? failed("refused", true)
          : call === 2
            ? failed("call_failed")
            : reading("Text.", "An angle."),
    });
    const ads = [imageAd("a", 1)];
    const one = await enrichSignals(ads, model); // billed refusal
    const two = await enrichSignals([imageAd("b", 2)], model); // network failure: nothing billed
    const three = await enrichSignals([imageAd("c", 3), imageAd("d", 4)], model); // two reads and one grouping
    expect(one.stats.cost_usd).toBe(0.0001);
    expect(two.stats.cost_usd).toBe(0);
    expect(three.stats.cost_usd).toBe(0.0003);
    expect(three.stats).toMatchObject({ read_calls: 2, group_calls: 1, answered: 3, failed: 0, missing: 0 });
  });
});
