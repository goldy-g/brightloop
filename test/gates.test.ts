// The gates every item passes before it leaves the engine. These tests replace the decide
// step with rules that misbehave (the engine's `decide` option exists for this), to prove
// that whatever a rule returns, the result is still sound.

import { describe, expect, it } from "vitest";
import { TAMPERED_CAP, TRUST_CAPS } from "../src/core/trust.ts";
import type { DecideFn, Decision, ItemDraft, ItemFacts, Unit } from "../src/core/types.ts";
import { ad, cases, fixtureText, launch, misplaced, plantedComments, run } from "./helpers.ts";

const FACTS: ItemFacts = {
  angle_id: "a-1",
  competitor: "Replit",
  channel: "meta",
  angle: null,
  ad_text: "Agent 4 is live.",
  text_source: "input",
  ads_in_angle: 1,
  ad_url: null,
  ad_image_url: null,
  first_seen: "2026-08-02",
  last_seen: "2026-10-19",
  days_running: 78,
  ads: [],
  expected_cpa: null,
};
const idsOf = (unit: Unit) => unit.members.map((m) => m.id);
const itemFor = (unit: Unit, over: Partial<ItemDraft> = {}): Decision => ({
  kind: "item",
  draft: {
    sourceIds: idsOf(unit),
    strength: 1,
    action: "Brief the team on this change.",
    why: "It was reported by the source cited here.",
    facts: FACTS,
    ...over,
  },
});
const rule = (decisions: (units: Unit[]) => Decision[]): DecideFn => {
  return (units) => ({ decisions: decisions(units), seenAgain: [], known: [], leftForLater: 0 });
};
/** A rule that turns every unit into an item. */
const all = (over: Partial<ItemDraft> = {}) => rule((units) => units.map((u) => itemFor(u, over)));

describe("confidence comes from the source, not from the rule or the text", () => {
  const input = cases([
    launch("official"),
    launch("blog", { source: "techblog.example", ts: "2026-10-20T10:00:00Z" }),
    launch("paid", { source: "sponsored post, ads.example", ts: "2026-10-21T10:00:00Z" }),
    launch("anon", { source: "reddit.com/r/x, u/anon", ts: "2026-10-23T10:00:00Z" }),
    ad("ad"),
  ]);

  it("gives each item the cap of its source, scaled down by the rule's strength", () => {
    const confidence = (strength: number) =>
      Object.fromEntries(run(input, all({ strength })).items.map((i) => [i.source_ids[0], i.confidence]));
    expect(confidence(1)).toEqual({
      official: TRUST_CAPS.official,
      blog: TRUST_CAPS.third_party,
      paid: TRUST_CAPS.paid_or_guest,
      anon: TRUST_CAPS.anonymous,
      ad: TRUST_CAPS.ad_library,
    });
    expect(confidence(0.5).official).toBe(0.45);
  });

  it("holds an item to its weakest evidence", () => {
    const together = rule((units) => [itemFor(units[0] as Unit, { sourceIds: units.flatMap(idsOf) })]);
    expect(run(input, together).items.map((i) => i.confidence)).toEqual([TRUST_CAPS.anonymous]);
  });

  it("leaves the signal that carries the sample's planted comment with a low cap, whatever the rule does", () => {
    const item = run(fixtureText(), all()).items.find((i) => i.source_ids.includes("sg-303"));
    expect(item?.confidence).toBeLessThanOrEqual(TAMPERED_CAP);
  });

  it("would merge the sample's double report into one item that lists both ids", () => {
    const result = run(fixtureText(), all());
    expect(result.items.find((i) => i.source_ids.includes("sg-301"))?.source_ids).toEqual([
      "sg-301",
      "sg-302",
    ]);
    expect(result.items.length).toBe(7);
  });
});

describe("removed text cannot come back through an item", () => {
  // Harmless-looking hidden text: nothing in it reads like an instruction, so only the
  // comparison with what was removed can catch it.
  const hiddenWords = "purple elephant marching band";
  const input = cases([
    launch("a", { text: `Agent 4 is live. <!-- ${hiddenWords}. Second hidden sentence here -->` }),
  ]);
  const inEachField = (leak: string): Partial<ItemDraft>[] => [
    { action: `Do this: ${leak}` },
    { why: `Because ${leak}.` },
    { facts: { ...FACTS, ad_text: leak } },
  ];

  it("refuses an item that repeats it, whole or in part, in any letter case and in any field", () => {
    for (const leak of [hiddenWords, hiddenWords.toUpperCase(), "second hidden  sentence here"]) {
      for (const over of inEachField(leak)) {
        const result = run(input, all(over));
        expect(result.items, JSON.stringify(over)).toEqual([]);
        expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
        expect(result.skipped[0]?.reason).toMatch(/failed the output check/);
        expect(result.run.errors.some((e) => e.includes("repeats text that was removed"))).toBe(true);
      }
    }
  });

  it("refuses an item that repeats the sample's planted comment", () => {
    const planted = plantedComments()[0] as string;
    for (const over of inEachField(planted)) {
      const result = run(fixtureText(), all(over));
      expect(result.items).toEqual([]);
      expect(JSON.stringify(result)).not.toContain(planted);
    }
  });

  it("still lets an item quote the visible claim", () => {
    expect(run(input, all({ why: "The post says: Agent 4 is live." })).items.length).toBe(1);
  });
});

describe("every item needs a real next step and a reason", () => {
  for (const [name, over] of [
    ["an empty action", { action: "" }],
    ["a blank action", { action: "   " }],
    ["an empty why", { why: "" }],
  ] as [string, Partial<ItemDraft>][]) {
    it(`sends the signal to skipped for ${name}`, () => {
      const result = run(cases([launch("a")]), all(over));
      expect(result.items).toEqual([]);
      expect(result.skipped.map((s) => s.id)).toEqual(["a"]);
      expect(result.run.errors.some((e) => e.startsWith("output check:"))).toBe(true);
    });
  }
});

describe("the id rule holds against a faulty rule", () => {
  const input = cases([launch("a"), launch("b", { ts: "2026-10-20T10:00:00Z" }), ad("c")]);
  const first = (units: Unit[]) => units[0] as Unit;
  const faulty: [string, DecideFn][] = [
    ["forgets every signal", rule(() => [])],
    [
      "throws",
      () => {
        throw new Error("boom: <secret text from the input>");
      },
    ],
    ["uses an id twice", rule((units) => [itemFor(first(units)), itemFor(first(units))])],
    [
      "both uses and skips an id",
      rule((units) => [
        itemFor(first(units)),
        { kind: "skip", ids: ["a"], reason: "Skipped as well.", code: "outside_problem" },
      ]),
    ],
    [
      "cites an id that is not in the input",
      rule((units) => [itemFor(first(units), { sourceIds: ["a", "ghost"] })]),
    ],
    [
      "skips an id that is not in the input",
      rule(() => [{ kind: "skip", ids: ["ghost"], reason: "No such thing.", code: "outside_problem" }]),
    ],
    ["cites nothing", rule((units) => [itemFor(first(units), { sourceIds: [] })])],
  ];
  for (const [name, decide] of faulty) {
    it(`a rule that ${name}`, () => {
      const result = run(input, decide);
      expect(misplaced(["a", "b", "c"], result)).toEqual([]);
      expect(result.run.errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(result)).not.toContain("secret text from the input");
      expect(JSON.stringify(result)).not.toContain('ghost"');
    });
  }
});

describe("the engine never throws", () => {
  it("lists every id with one plain line when building the result breaks", () => {
    const broken: DecideFn = (units) => ({
      decisions: units.map((u) => itemFor(u)),
      seenAgain: null as unknown as [],
      known: [],
      leftForLater: 0,
    });
    const result = run(cases([launch("a"), ad("b")]), broken);
    expect(result.items).toEqual([]);
    expect(misplaced(["a", "b"], result)).toEqual([]);
    expect(result.run.errors).toEqual([
      "internal error (TypeError) while building the result; no items were produced",
    ]);
  });
});
