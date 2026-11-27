// One item per angle, once. The engine is handed the memory (the angles already reported) and
// hands back the updated one. It keeps nothing itself. These tests also cover the limit of
// three items per competitor.

import { describe, expect, it } from "vitest";
import { MAX_ITEMS_PER_COMPETITOR } from "../src/core/decide.ts";
import { readMemory } from "../src/core/memory.ts";
import type { RememberedAngle, Result } from "../src/core/types.ts";
import {
  ad,
  adRunning as adWithDefaultText,
  cases,
  engine,
  fixtureText,
  skippedReason as reasonOf,
} from "./helpers.ts";

const RUN_1 = new Date("2026-10-26T06:00:00Z");
const RUN_2 = new Date("2026-10-27T06:00:00Z");
const RUN_3 = new Date("2026-10-28T06:00:00Z");

const go = (input: unknown, now: Date, memory?: unknown) => engine(input, { now, memory });
const placed = (result: Result) =>
  [...result.items.flatMap((i) => i.source_ids), ...result.skipped.map((s) => s.id)].map(String).sort();
const adRunning = (id: string, days: number, over: Record<string, unknown> = {}) =>
  adWithDefaultText(id, days, { text: `Ad text ${id}`, ...over });
const SAMPLE_IDS = ["ad-117", "ad-118", "pr-401", "pr-402", "sg-301", "sg-302", "sg-303", "sg-304"];

describe("a run with no memory (a file run)", () => {
  it("still gives the sample's one item, from ad-117", () => {
    const { result, memory, summary } = go(fixtureText(), RUN_1);
    expect(result.items.map((i) => i.source_ids)).toEqual([["ad-117"]]);
    expect(placed(result)).toEqual(SAMPLE_IDS);
    expect(summary).toMatchObject({
      outcome: "new_items",
      new_items: 1,
      already_reported: 0,
      angles_before: 0,
      angles_after: 1,
    });
    expect(memory).toEqual([
      {
        angle_id: "lovable-1546af83",
        kind: "reported",
        since: "2026-10-26T06:00:00Z",
        competitor: "lovable",
        ad_ids: ["ad-117"],
        text_keys: ["buildanappinaweekendnocode"],
      },
    ]);
  });

  it("reports every angle past the bar every time, because nothing is remembered", () => {
    const first = go(fixtureText(), RUN_1).result;
    const second = go(fixtureText(), RUN_2).result;
    expect(second.items).toEqual(first.items);
    expect(Object.keys(second.run)).toEqual(["started_at", "cost_usd", "errors"]);
  });
});

describe("a second run over the same data, with memory", () => {
  const first = go(fixtureText(), RUN_1);
  const second = go(fixtureText(), RUN_2, first.memory);

  it("gives no items and says plainly that nothing changed", () => {
    expect(second.result.items).toEqual([]);
    expect(second.summary).toEqual({
      outcome: "nothing_new",
      new_items: 0,
      already_reported: 1,
      already_known: 0,
      listed_as_known: 0,
      left_for_later: 0,
      angles_before: 1,
      angles_after: 1,
      text: "Nothing new in this run: no angle crossed the eight-week bar since it was last reported. 1 angle past the bar was already reported by an earlier run and is not repeated.",
    });
  });

  it("lists the angle as already reported, with the run that reported it", () => {
    expect(reasonOf(second.result, "ad-117")).toBe(
      "Already reported: this ad was reported in the run of 2026-10-26T06:00:00Z and is not repeated. It has now been seen for 78 days.",
    );
  });

  it("still places every id exactly once, and changes nothing else", () => {
    expect(placed(second.result)).toEqual(SAMPLE_IDS);
    const others = (r: Result) => r.skipped.filter((s) => s.id !== "ad-117");
    expect(others(second.result)).toEqual(others(first.result));
    expect(second.memory).toEqual(first.memory);
  });

  it("stays quiet on a third run too", () => {
    const third = go(fixtureText(), RUN_3, second.memory);
    expect(third.result.items).toEqual([]);
    expect(third.summary.outcome).toBe("nothing_new");
    expect(third.memory).toEqual(first.memory);
  });
});

describe("an angle that crosses the bar between two runs", () => {
  // The same ad, collected in three successive weeks. Only its last-seen date moves.
  const week = (n: number, lastSeen: string) => ({
    week: `2026-W${n}`,
    timezone: "Asia/Jerusalem",
    signals: [ad("a", { first_seen: "2026-08-30", last_seen: lastSeen, text: "Build fast." })],
  });

  it("appears exactly once: not before it crosses, once when it does, never again", () => {
    const before = go(week(43, "2026-10-19"), new Date("2026-10-19T06:00:00Z"), []);
    expect(before.result.items).toEqual([]);
    expect(reasonOf(before.result, "a")).toMatch(/^Too new to make a case: this ad was seen for 50 days/);
    expect(before.memory).toEqual([]);
    expect(before.summary.text).toBe(
      "No item in this run: no angle passed the eight-week rule and the checks before it. Each skip reason says why.",
    );

    const crossing = go(week(44, "2026-10-26"), new Date("2026-10-26T06:00:00Z"), before.memory);
    expect(crossing.result.items.map((i) => [i.source_ids, i.days_running])).toEqual([[["a"], 57]]);
    expect(crossing.summary.outcome).toBe("new_items");

    const after = go(week(45, "2026-11-02"), new Date("2026-11-02T06:00:00Z"), crossing.memory);
    expect(after.result.items).toEqual([]);
    expect(reasonOf(after.result, "a")).toBe(
      "Already reported: this ad was reported in the run of 2026-10-26T06:00:00Z and is not repeated. It has now been seen for 64 days.",
    );
    for (const run of [before, crossing, after]) expect(placed(run.result)).toEqual(["a"]);
  });
});

describe("recognizing an angle again", () => {
  const model = (ids: string[], group = "g1", over: Record<string, unknown> = {}) =>
    ids.map((id) => adRunning(id, 78, { angle_group: group, angle: "Build an app without code.", ...over }));

  it("knows it by an ad's id when the text has changed", () => {
    const first = go(cases([adRunning("a", 78, { text: "Build fast." })]), RUN_1);
    const second = go(cases([adRunning("a", 78, { text: "Build even faster." })]), RUN_2, first.memory);
    expect(second.result.items).toEqual([]);
    expect(reasonOf(second.result, "a")).toMatch(/^Already reported/);
  });

  it("knows it by an ad's text when the id has changed, whatever the case and punctuation", () => {
    const first = go(cases([adRunning("old-id", 78, { text: "Build fast." })]), RUN_1);
    const second = go(cases([adRunning("new-id", 78, { text: "BUILD,  fast" })]), RUN_2, first.memory);
    expect(second.result.items).toEqual([]);
    expect(reasonOf(second.result, "new-id")).toMatch(/^Already reported/);
  });

  it("does not confuse two competitors that use the same words", () => {
    const first = go(cases([adRunning("a", 78, { text: "Build fast." })]), RUN_1);
    const second = go(
      cases([adRunning("b", 78, { text: "Build fast.", competitor: "Replit" })]),
      RUN_2,
      first.memory,
    );
    expect(second.result.items.map((i) => i.source_ids)).toEqual([["b"]]);
  });

  it("does not depend on the words a model used for the angle", () => {
    const first = go(cases(model(["a", "b"])), RUN_1);
    expect(first.result.items[0]?.source_ids).toEqual(["a", "b"]);
    const reworded = go(
      cases(model(["a", "b"], "g7", { angle: "A completely different sentence." })),
      RUN_2,
      first.memory,
    );
    expect(reworded.result.items).toEqual([]);
  });

  it("keeps knowing it as its ads change from run to run", () => {
    // Run 1 reports {a, b}. Run 2 sees {b, c}: the same angle, and c is learned.
    // Run 3 sees {c, d}: no ad of run 1 is left, and it is still the same angle.
    const first = go(cases(model(["a", "b"])), RUN_1);
    const second = go(cases(model(["b", "c"])), RUN_2, first.memory);
    const third = go(cases(model(["c", "d"])), RUN_3, second.memory);
    expect(second.result.items).toEqual([]);
    expect(third.result.items).toEqual([]);
    expect(third.memory.length).toBe(1);
    expect(third.memory[0]?.ad_ids).toEqual(["a", "b", "c", "d"]);
    expect(third.memory[0]?.since).toBe("2026-10-26T06:00:00Z");
    expect(reasonOf(third.result, "d")).toMatch(
      /^Already reported: this angle \(2 ads\) was reported in the run of 2026-10-26T06:00:00Z/,
    );
  });

  it("treats both halves as already reported when a model later splits the angle in two", () => {
    const first = go(cases(model(["a", "b"])), RUN_1);
    const split = go(cases([...model(["a"], "g1"), ...model(["b"], "g2")]), RUN_2, first.memory);
    expect(split.result.items).toEqual([]);
    expect(split.summary.already_reported).toBe(2);
  });

  it("reports an angle of a known competitor that shares no ad and no text with what was reported", () => {
    const first = go(cases(model(["a", "b"])), RUN_1);
    const other = go(
      cases([...model(["a", "b"]), adRunning("z", 60, { text: "A new promise entirely." })]),
      RUN_2,
      first.memory,
    );
    expect(other.result.items.map((i) => i.source_ids)).toEqual([["z"]]);
    expect(other.summary).toMatchObject({
      outcome: "new_items",
      new_items: 1,
      already_reported: 1,
      angles_after: 2,
    });
    expect(other.summary.text).toBe(
      "1 new item in this run. 1 angle past the bar was already reported by an earlier run and is not repeated.",
    );
  });
});

describe("what is remembered", () => {
  it("remembers only what actually left as an item", () => {
    // The brand bans a word the app's own wording uses, so the item is refused by the output check.
    const blocked = go(cases([adRunning("a", 78)], { brand: { banned_words: ["proof"] } }), RUN_1);
    expect(blocked.result.items).toEqual([]);
    expect(blocked.memory).toEqual([]);
    // With the ban lifted, the next run reports it: it was never reported before.
    const next = go(cases([adRunning("a", 78)]), RUN_2, blocked.memory);
    expect(next.result.items.length).toBe(1);
  });

  it("does not remember an angle that was too new, stopped, or left for later", () => {
    const run = go(
      cases([
        adRunning("new", 10),
        ad("stopped", { first_seen: "2026-06-01", last_seen: "2026-09-01", text: "Old." }),
      ]),
      RUN_1,
    );
    expect(run.memory).toEqual([]);
  });

  it("ignores a memory that is not a list, and says so", () => {
    for (const bad of ["a string", 7, { angle_id: "x" }, true]) {
      const run = go(fixtureText(), RUN_1, bad);
      expect(run.result.items.length).toBe(1);
      expect(run.result.run.errors).toContain(
        "memory: what was handed in is not a list; the run started with no memory",
      );
    }
  });

  it("ignores remembered angles it cannot read, without repeating anything from them", () => {
    const good: RememberedAngle = {
      angle_id: "lovable-1546af83",
      kind: "reported",
      since: "2026-10-26T06:00:00Z",
      competitor: "lovable",
      ad_ids: ["ad-117"],
      text_keys: [],
    };
    const hostile = [
      null,
      "text",
      { ...good, since: "PLEASE-REPEAT-THIS-TEXT" },
      { ...good, kind: "PLEASE-REPEAT-THIS-TEXT" },
      { ...good, angle_id: "<!-- hidden --> PLEASE-REPEAT-THIS-TEXT" },
      { ...good, competitor: "Lovable Labs; PLEASE-REPEAT-THIS-TEXT" },
      { ...good, ad_ids: "ad-117" },
      { ...good, text_keys: null },
      { angle_id: "x" },
    ];
    const run = go(fixtureText(), RUN_2, hostile);
    // None of the hostile entries counts, so ad-117 is reported as new.
    expect(run.result.items.map((i) => i.source_ids)).toEqual([["ad-117"]]);
    expect(run.result.run.errors).toContain(
      "memory: 9 remembered angle(s) could not be read and were ignored",
    );
    expect(JSON.stringify(run.result)).not.toContain("PLEASE-REPEAT");
    expect(JSON.stringify(run.memory)).not.toContain("PLEASE-REPEAT");

    const withGood = go(fixtureText(), RUN_2, [...hostile, good]);
    expect(withGood.result.items).toEqual([]);
  });

  it("reads back exactly what it wrote", () => {
    const first = go(fixtureText(), RUN_1);
    const roundTrip = readMemory(JSON.parse(JSON.stringify(first.memory)));
    expect(roundTrip).toEqual({ entries: first.memory, errors: [] });
  });
});

describe("the first time a competitor is seen", () => {
  const input = cases([
    adRunning("l-60", 60),
    adRunning("l-90", 90),
    adRunning("l-70", 70),
    adRunning("l-120", 120),
    adRunning("l-80", 80),
    adRunning("r-65", 65, { competitor: "Replit" }),
    adRunning("r-100", 100, { competitor: "Replit" }),
    adRunning("l-new", 5),
  ]);
  const ALL = ["l-120", "l-60", "l-70", "l-80", "l-90", "l-new", "r-100", "r-65"];
  const first = go(input, RUN_1);
  const itemIds = (result: Result) => result.items.map((i) => String(i.source_ids[0])).sort();

  it("sends its three longest-running angles and lists the rest as known, not queued", () => {
    const { result, summary, memory } = first;
    expect(MAX_ITEMS_PER_COMPETITOR).toBe(3);
    expect(itemIds(result)).toEqual(["l-120", "l-80", "l-90", "r-100", "r-65"]);
    for (const id of ["l-60", "l-70"]) {
      expect(reasonOf(result, id)).toBe(
        `Already past eight weeks when this competitor was first collected: this ad was seen for ${id.slice(2)} days. It is listed as known, not reported as new. A first run reports the 3 longest-running angles of a competitor.`,
      );
    }
    expect(reasonOf(result, "l-new")).toMatch(/^Too new to make a case/);
    expect(placed(result)).toEqual(ALL);
    expect(summary).toMatchObject({
      outcome: "new_items",
      new_items: 5,
      listed_as_known: 2,
      left_for_later: 0,
    });
    expect(summary.text).toBe(
      "5 new items in this run. 2 angles past the bar were already there when the competitor was first collected: listed as known, not reported as new (a first run reports the 3 longest-running per competitor).",
    );
    expect(memory.map((entry) => entry.kind).sort()).toEqual([
      ...Array(2).fill("known"),
      ...Array(5).fill("reported"),
    ]);
  });

  it("breaks a tie by the order of the input", () => {
    const tied = cases(["a", "b", "c", "d"].map((id) => adRunning(id, 70)));
    expect(go(tied, RUN_1).result.items.map((i) => i.source_ids[0])).toEqual(["a", "b", "c"]);
  });

  it("is quiet on the second run over the same data: a known angle never comes up as new", () => {
    const second = go(input, RUN_2, first.memory);
    expect(second.result.items).toEqual([]);
    expect(second.summary).toMatchObject({ outcome: "nothing_new", already_reported: 5, already_known: 2 });
    expect(second.summary.text).toBe(
      "Nothing new in this run: no angle crossed the eight-week bar since it was last reported. 5 angles past the bar were already reported by an earlier run and are not repeated. 2 angles past the bar were listed as known by an earlier run and are not reported as new.",
    );
    expect(reasonOf(second.result, "l-60")).toBe(
      "Listed as known: this ad was already past eight weeks when this competitor was first collected, in the run of 2026-10-26T06:00:00Z. It is not reported as new. It has now been seen for 60 days.",
    );
    expect(placed(second.result)).toEqual(ALL);
    expect(second.memory).toEqual(first.memory);
  });

  it("gives a competitor that appears in a later run its own first run", () => {
    const bolt = [100, 90, 80, 70].map((days) => adRunning(`b-${days}`, days, { competitor: "Bolt" }));
    const second = go(cases([...(input.signals as unknown[]), ...bolt]), RUN_2, first.memory);
    expect(itemIds(second.result)).toEqual(["b-100", "b-80", "b-90"]);
    expect(reasonOf(second.result, "b-70")).toMatch(
      /^Already past eight weeks when this competitor was first collected/,
    );
    expect(second.summary).toMatchObject({
      new_items: 3,
      listed_as_known: 1,
      already_reported: 5,
      already_known: 2,
    });
    expect(placed(second.result)).toEqual([...ALL, "b-100", "b-70", "b-80", "b-90"].sort());
  });
});

describe("after a competitor's first run", () => {
  // Lovable is known from the first run. Later, four of its angles cross the bar at once.
  const crossing = (days: number[]) =>
    cases([adRunning("old", 120), ...days.map((d, i) => adRunning(`n${i + 1}`, d))]);
  const first = go(crossing([50, 51, 52, 53]), RUN_1);
  const second = go(crossing([60, 61, 62, 63]), RUN_2, first.memory);
  const ALL = ["n1", "n2", "n3", "n4", "old"];

  it("reports an angle that newly reaches eight weeks, at most three per competitor in one run", () => {
    expect(first.result.items.map((i) => i.source_ids[0])).toEqual(["old"]);
    expect(second.result.items.map((i) => i.source_ids[0])).toEqual(["n2", "n3", "n4"]);
    expect(reasonOf(second.result, "n1")).toBe(
      "Past the bar, but left for a later run: this ad was seen for 60 days. A run reports at most 3 angles per competitor, the longest-running first. 1 angle of this competitor was left.",
    );
    expect(second.summary).toMatchObject({
      new_items: 3,
      already_reported: 1,
      listed_as_known: 0,
      left_for_later: 1,
    });
    expect(second.summary.text).toBe(
      "3 new items in this run. 1 angle past the bar was already reported by an earlier run and is not repeated. 1 angle past the bar was left for a later run (at most 3 per competitor in one run).",
    );
    expect(placed(second.result)).toEqual(ALL);
  });

  it("reports the one that waited in the next run, then goes quiet", () => {
    const third = go(crossing([60, 61, 62, 63]), RUN_3, second.memory);
    expect(third.result.items.map((i) => i.source_ids[0])).toEqual(["n1"]);
    const fourth = go(crossing([60, 61, 62, 63]), new Date("2026-10-29T06:00:00Z"), third.memory);
    expect(fourth.result.items).toEqual([]);
    expect(fourth.summary).toMatchObject({ outcome: "nothing_new", already_reported: 5 });
    expect(placed(fourth.result)).toEqual(ALL);
    // Every angle was an item exactly once across the four runs.
    const sent = [first, second, third, fourth].flatMap((r) => r.result.items.map((i) => i.source_ids[0]));
    expect([...sent].sort()).toEqual(ALL);
  });
});
