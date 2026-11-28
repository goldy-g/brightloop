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
      text: "Nothing new in this run: no angle reached eight weeks since the last check. 1 angle was reported before and is not repeated.",
    });
  });

  it("lists the angle as already reported, with the run that reported it", () => {
    expect(reasonOf(second.result, "ad-117")).toBe(
      "Already reported on 26 October 2026: this ad is not repeated. It has now run 78 days.",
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
    expect(reasonOf(before.result, "a")).toMatch(/^Too new to make a case: this ad has run 50 days/);
    expect(before.memory).toEqual([]);
    expect(before.summary.text).toBe("No angle in this run has run eight weeks. Each left-out ad says why.");

    const crossing = go(week(44, "2026-10-26"), new Date("2026-10-26T06:00:00Z"), before.memory);
    expect(crossing.result.items.map((i) => [i.source_ids, i.days_running])).toEqual([[["a"], 57]]);
    expect(crossing.summary.outcome).toBe("new_items");

    const after = go(week(45, "2026-11-02"), new Date("2026-11-02T06:00:00Z"), crossing.memory);
    expect(after.result.items).toEqual([]);
    expect(reasonOf(after.result, "a")).toBe(
      "Already reported on 26 October 2026: this ad is not repeated. It has now run 64 days.",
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
      /^Already reported on 26 October 2026: this angle \(2 ads\) is not repeated\./,
    );
  });

  it("treats both halves as already reported when a model later splits the angle in two", () => {
    const first = go(cases(model(["a", "b"])), RUN_1);
    const split = go(cases([...model(["a"], "g1"), ...model(["b"], "g2")]), RUN_2, first.memory);
    expect(split.result.items).toEqual([]);
    // Both halves match one remembered angle, which is counted once.
    expect(split.summary.already_reported).toBe(1);
  });

  it("lists an angle it never saw before as known, when it had already run eight weeks at the first check", () => {
    // The source gives a different slice of a competitor's ads each time. z was running on the
    // day of the first check; that check just did not get it.
    const first = go(cases(model(["a", "b"])), RUN_1);
    const other = go(
      cases([...model(["a", "b"]), adRunning("z", 60, { text: "A new promise entirely." })]),
      RUN_2,
      first.memory,
    );
    expect(other.result.items).toEqual([]);
    expect(reasonOf(other.result, "z")).toBe(
      "Not new: this ad had already run eight weeks when its competitor was first checked, on 26 October 2026. That check did not see it. It has now run 60 days.",
    );
    expect(other.summary).toMatchObject({ outcome: "nothing_new", already_reported: 1, listed_as_known: 1 });
    expect(other.memory.find((e) => e.ad_ids.includes("z"))?.kind).toBe("known");
  });

  it("reports an angle of a known competitor that reaches eight weeks after the first check", () => {
    const first = go(cases(model(["a", "b"])), RUN_1);
    const other = go(
      cases([
        ...model(["a", "b"]),
        ad("z", { first_seen: "2026-09-01", last_seen: "2026-10-27", text: "A new promise." }),
      ]),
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
      "1 new angle in this run. 1 angle was reported before and is not repeated.",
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

describe("a run with no memory at all (a file run without --memory)", () => {
  it("makes every angle that has run eight weeks an item, with no limit per competitor", () => {
    const five = cases([60, 70, 80, 90, 120].map((days) => adRunning(`l-${days}`, days)));
    const { result, summary } = go(five, RUN_1);
    expect(result.items.map((i) => i.source_ids[0]).sort()).toEqual([
      "l-120",
      "l-60",
      "l-70",
      "l-80",
      "l-90",
    ]);
    expect(summary).toMatchObject({ new_items: 5, listed_as_known: 0, left_for_later: 0 });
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
  // An empty memory handed in: this is a competitor's first check.
  const first = go(input, RUN_1, []);
  const itemIds = (result: Result) => result.items.map((i) => String(i.source_ids[0])).sort();

  it("sends its three longest-running angles and lists the rest as known, not queued", () => {
    const { result, summary, memory } = first;
    expect(MAX_ITEMS_PER_COMPETITOR).toBe(3);
    expect(itemIds(result)).toEqual(["l-120", "l-80", "l-90", "r-100", "r-65"]);
    for (const id of ["l-60", "l-70"]) {
      expect(reasonOf(result, id)).toBe(
        `Not new: this ad had already run eight weeks when its competitor was first checked, in this run. A first check shows only a competitor's 3 longest-running angles. It has run ${id.slice(2)} days.`,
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
      "5 new angles in this run. 2 angles had already run eight weeks when their competitor was first checked, so they are listed as known, not new.",
    );
    expect(memory.map((entry) => entry.kind).sort()).toEqual([
      ...Array(2).fill("known"),
      ...Array(5).fill("reported"),
    ]);
  });

  it("breaks a tie by the order of the input", () => {
    const tied = cases(["a", "b", "c", "d"].map((id) => adRunning(id, 70)));
    expect(go(tied, RUN_1, []).result.items.map((i) => i.source_ids[0])).toEqual(["a", "b", "c"]);
  });

  it("is quiet on the second run over the same data: a known angle never comes up as new", () => {
    const second = go(input, RUN_2, first.memory);
    expect(second.result.items).toEqual([]);
    expect(second.summary).toMatchObject({ outcome: "nothing_new", already_reported: 5, already_known: 2 });
    expect(second.summary.text).toBe(
      "Nothing new in this run: no angle reached eight weeks since the last check. 5 angles were reported before and are not repeated. 2 angles were already known and are not new.",
    );
    expect(reasonOf(second.result, "l-60")).toBe(
      "Not new: this ad had already run eight weeks when its competitor was first checked, on 26 October 2026. It has now run 60 days.",
    );
    expect(placed(second.result)).toEqual(ALL);
    expect(second.memory).toEqual(first.memory);
  });

  it("gives a competitor that appears in a later run its own first run", () => {
    const bolt = [100, 90, 80, 70].map((days) => adRunning(`b-${days}`, days, { competitor: "Bolt" }));
    const second = go(cases([...(input.signals as unknown[]), ...bolt]), RUN_2, first.memory);
    expect(itemIds(second.result)).toEqual(["b-100", "b-80", "b-90"]);
    expect(reasonOf(second.result, "b-70")).toMatch(
      /^Not new: this ad had already run eight weeks when its competitor was first checked, in this run\./,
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
  // Lovable is first checked on 26 October. Four of its angles started in early September, so
  // they reach eight weeks just after that check: on 27 to 30 October.
  const lov = (id: string, first: string, last: string) =>
    ad(id, { first_seen: first, last_seen: last, text: `Ad ${id}` });
  const starts = ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"];
  const atFirstCheck = cases([
    lov("old", "2026-06-21", "2026-10-19"),
    ...starts.map((d, i) => lov(`n${i + 1}`, d, "2026-10-19")),
  ]);
  const aWeekLater = cases(
    [lov("old", "2026-06-21", "2026-11-02"), ...starts.map((d, i) => lov(`n${i + 1}`, d, "2026-11-02"))],
    { week: "2026-W45" },
  );
  const first = go(atFirstCheck, RUN_1);
  const second = go(aWeekLater, new Date("2026-11-02T06:00:00Z"), first.memory);
  const ALL = ["n1", "n2", "n3", "n4", "old"];

  it("reports an angle that newly reaches eight weeks, at most three per competitor in one run", () => {
    expect(first.result.items.map((i) => i.source_ids[0])).toEqual(["old"]);
    expect(second.result.items.map((i) => i.source_ids[0])).toEqual(["n1", "n2", "n3"]);
    expect(reasonOf(second.result, "n4")).toBe(
      "Shown next run: this ad reached eight weeks since the last check, but its competitor already has 3 new angles in this run. It has run 59 days.",
    );
    expect(second.summary).toMatchObject({
      new_items: 3,
      already_reported: 1,
      listed_as_known: 0,
      left_for_later: 1,
    });
    expect(second.summary.text).toBe(
      "3 new angles in this run. 1 angle was reported before and is not repeated. 1 angle will be shown next run (at most 3 new angles per competitor in one run).",
    );
    expect(placed(second.result)).toEqual(ALL);
  });

  it("reports the one that waited in the next run, then goes quiet", () => {
    const third = go(aWeekLater, new Date("2026-11-03T06:00:00Z"), second.memory);
    expect(third.result.items.map((i) => i.source_ids[0])).toEqual(["n4"]);
    const fourth = go(aWeekLater, new Date("2026-11-04T06:00:00Z"), third.memory);
    expect(fourth.result.items).toEqual([]);
    expect(fourth.summary).toMatchObject({ outcome: "nothing_new", already_reported: 5 });
    expect(placed(fourth.result)).toEqual(ALL);
    // Every angle was sent exactly once across the four runs.
    const sent = [first, second, third, fourth].flatMap((r) => r.result.items.map((i) => i.source_ids[0]));
    expect([...sent].sort()).toEqual(ALL);
  });
});

describe("the source gives a different slice of a competitor's ads each run", () => {
  // Today's two live runs, in miniature. The first check sees a1 to a4. The second gets another
  // slice: a1 again, b1 that was running all along, and b2 that reaches eight weeks after the first check.
  const b2 = (last: string) => ad("b2", { first_seen: "2026-09-01", last_seen: last, text: "Ad text b2" });
  const first = go(
    cases([adRunning("a1", 120), adRunning("a2", 100), adRunning("a3", 90), adRunning("a4", 80)]),
    RUN_1,
    [],
  );
  const second = go(
    cases([adRunning("a1", 120), adRunning("b1", 110), b2("2026-10-27")]),
    RUN_2,
    first.memory,
  );

  it("does not call an old angle new because an earlier slice missed it", () => {
    expect(first.result.items.map((i) => i.source_ids[0])).toEqual(["a1", "a2", "a3"]);
    expect(reasonOf(second.result, "b1")).toBe(
      "Not new: this ad had already run eight weeks when its competitor was first checked, on 26 October 2026. That check did not see it. It has now run 110 days.",
    );
  });

  it("still reports, once, an angle that reaches eight weeks after the first check", () => {
    expect(second.result.items.map((i) => i.source_ids[0])).toEqual(["b2"]);
    const third = go(
      cases([adRunning("a1", 120), adRunning("b1", 110), b2("2026-10-28")]),
      RUN_3,
      second.memory,
    );
    expect(third.result.items).toEqual([]);
    expect(third.summary).toMatchObject({ outcome: "nothing_new", already_reported: 2, already_known: 1 });
    expect(placed(third.result)).toEqual(["a1", "b1", "b2"]);
  });
});
