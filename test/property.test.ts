// Generated inputs. Whatever the input, and however badly a decide step places ids, the
// result is valid and every usable input id is in exactly one place.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TRUST_CAPS } from "../src/core/trust.ts";
import type { DecideFn, Decision, InputId, ItemFacts, Result } from "../src/core/types.ts";
import { misplaced, run } from "./helpers.ts";

// Text hidden in a comment in some generated signals. It must never reach the output.
const NEEDLE = ["zq", "hidden", "payload", "7731"].join("-");

/** The ids a correct engine has to account for, worked out separately from the engine. */
function expectedIds(text: string): InputId[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
  const signals = (parsed as { signals?: unknown }).signals;
  if (!Array.isArray(signals)) return [];
  const seen = new Set<string>();
  const ids: InputId[] = [];
  for (const s of signals) {
    if (typeof s !== "object" || s === null || Array.isArray(s)) continue;
    const id = (s as { id?: unknown }).id;
    const ok = (typeof id === "string" && id !== "") || (typeof id === "number" && Number.isFinite(id));
    if (!ok) continue;
    const key = `${typeof id}|${String(id)}`;
    if (!seen.has(key)) {
      seen.add(key);
      ids.push(id as InputId);
    }
  }
  return ids;
}

function check(result: Result, inputText: string): void {
  // shape, and strict JSON
  expect(Object.keys(result)).toEqual(["built_for", "items", "skipped", "run"]);
  expect(result.built_for).toBe("daniel");
  expect(result.run.started_at).toBe("2026-11-26T09:00:00Z");
  expect(result.run.cost_usd).toBe(0);
  expect(result.run.errors.every((e) => typeof e === "string")).toBe(true);
  expect(JSON.parse(JSON.stringify(result))).toEqual(result);

  // the id rule
  expect(misplaced(expectedIds(inputText), result)).toEqual([]);

  // items are fit to send
  const itemIds = new Set<string>();
  for (const item of result.items) {
    expect(itemIds.has(item.id)).toBe(false);
    itemIds.add(item.id);
    expect(item.source_ids.length).toBeGreaterThan(0);
    expect(item.confidence).toBeGreaterThanOrEqual(0);
    expect(item.confidence).toBeLessThanOrEqual(TRUST_CAPS.official);
    expect(item.action.trim().length).toBeGreaterThan(0);
    expect(item.why.trim().length).toBeGreaterThan(0);
  }
  for (const entry of result.skipped) expect(entry.reason.trim().length).toBeGreaterThan(0);

  expect(JSON.stringify(result)).not.toContain(NEEDLE);
}

// ── generators ──────────────────────────────────────────────────────────────

const idPool = [
  "a",
  "b",
  "c",
  "sg-301",
  "ad-1",
  "__proto__",
  "constructor",
  "",
  " ",
  "7",
  "id with spaces",
  "💥",
];
const anyId = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(...idPool) },
  { weight: 2, arbitrary: fc.string() },
  { weight: 2, arbitrary: fc.integer({ min: -3, max: 12 }) },
  { weight: 1, arbitrary: fc.double() },
  { weight: 1, arbitrary: fc.constantFrom(null, true, {}, []) },
);

const two = (n: number) => String(n).padStart(2, "0");
const clock = fc.record({
  day: fc.integer({ min: 17, max: 27 }),
  hour: fc.integer({ min: 0, max: 23 }),
  minute: fc.integer({ min: 0, max: 59 }),
});
const goodTs = fc.oneof(
  clock.map((c) => `2026-10-${two(c.day)}T${two(c.hour)}:${two(c.minute)}:00Z`),
  clock.map((c) => `2026-10-${two(c.day)}T${two(c.hour)}:${two(c.minute)}:00+03:00`),
  clock.map((c) => `2026-10-${two(c.day)} ${two(c.hour)}:${two(c.minute)} UTC`),
  clock.map((c) => `2026-10-${two(c.day)}T${two(c.hour)}:${two(c.minute)}:00`),
  clock.map((c) => `2026-10-${two(c.day)}`),
);
const anyTs = fc.oneof(
  { weight: 5, arbitrary: goodTs },
  { weight: 1, arbitrary: fc.string() },
  { weight: 1, arbitrary: fc.jsonValue() },
);

// Ad dates spread over five months, so some ads pass the eight-week bar.
const adDate = fc
  .integer({ min: 0, max: 150 })
  .map((offset) => new Date(Date.UTC(2026, 5, 1 + offset)).toISOString().slice(0, 10));

const anyText = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.constantFrom(
      "Agent 4 is live for every plan.",
      "Replit rolls out Agent 4 to all tiers.",
      "Pro plan now $25/month.",
      "Ship your MVP before Monday.",
    ),
  },
  { weight: 2, arbitrary: fc.constant(`Agent 4 is live. <!-- ${NEEDLE} -->`) },
  { weight: 1, arbitrary: fc.constant(`<span hidden>${NEEDLE}</span>`) },
  { weight: 1, arbitrary: fc.string() },
  { weight: 1, arbitrary: fc.jsonValue() },
);
const anySource = fc.oneof(
  fc.constantFrom(
    "replit.com/blog",
    "x.com/@replit",
    "techblog.example",
    "sponsored post, ads.example",
    "reddit.com/r/x, u/anon",
  ),
  fc.string(),
);
const anyCompetitor = fc.oneof(
  { weight: 5, arbitrary: fc.constantFrom("Replit", "Bolt", "Lovable", "v0") },
  { weight: 1, arbitrary: fc.jsonValue() },
);
const anyType = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("pricing", "ad", "launch") },
  { weight: 1, arbitrary: fc.constantFrom("AD", "rumour", "", null, 3) },
);

const anySignal = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.record(
      {
        id: anyId,
        type: anyType,
        competitor: anyCompetitor,
        source: anySource,
        channel: fc.constantFrom("meta", "google", "linkedin"),
        ts: anyTs,
        first_seen: fc.oneof(anyTs, adDate),
        last_seen: fc.oneof(anyTs, adDate),
        text: anyText,
        predicted_ctr: fc.double(),
      },
      { requiredKeys: [] },
    ),
  },
  { weight: 1, arbitrary: fc.jsonValue() },
);

const anyCases = fc.record(
  {
    week: fc.oneof(fc.constant("2026-W43"), fc.string()),
    timezone: fc.oneof(fc.constantFrom("Asia/Jerusalem", "UTC", "America/New_York"), fc.string()),
    config: fc.constant({ utm_source: "x", demo_key: NEEDLE }),
    signals: fc.array(anySignal, { maxLength: 25 }),
  },
  { requiredKeys: ["signals"] },
);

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

/** A rule that places ids wrongly, or breaks, in a way chosen by a list of numbers. */
function faultyRule(choices: number[]): DecideFn {
  return (units) => {
    let n = 0;
    const next = () => choices[n++ % Math.max(1, choices.length)] ?? 0;
    const decisions: Decision[] = [];
    const allIds = units.flatMap((u) => u.members.map((m) => m.id));
    for (const unit of units) {
      const ids = unit.members.map((m) => m.id);
      const quoted = unit.members[0]?.text.text ?? "";
      const draft = {
        sourceIds: ids,
        strength: 1,
        action: `Reply to this: ${quoted}`,
        why: "Because.",
        facts: FACTS,
      };
      const item: Decision = { kind: "item", draft };
      const skip: Decision = { kind: "skip", ids, reason: "Not relevant.", code: "outside_problem" };
      switch (next() % 9) {
        case 0:
          decisions.push(skip);
          break;
        case 1:
          break; // forgotten
        case 2:
          decisions.push(item, item);
          break;
        case 3:
          decisions.push({ kind: "item", draft: { ...draft, sourceIds: allIds } });
          break;
        case 4:
          decisions.push({ kind: "item", draft: { ...draft, sourceIds: [...ids, "ghost", 99] } });
          break;
        case 5:
          decisions.push({ kind: "item", draft: { ...draft, action: "" } });
          break;
        case 6:
          decisions.push(item, skip);
          break;
        case 7:
          decisions.push(
            { kind: "skip", ids: ["ghost"], reason: "No such thing.", code: "outside_problem" },
            skip,
          );
          break;
        case 8:
          throw new Error(quoted);
        default:
          decisions.push(item);
      }
    }
    return { decisions, seenAgain: [], known: [], leftForLater: 0 };
  };
}

// ── properties ──────────────────────────────────────────────────────────────

describe("generated inputs", () => {
  it("any text at all gives a valid result", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.json(),
          fc.jsonValue().map((v) => JSON.stringify({ signals: v })),
        ),
        (text) => {
          check(run(text), text);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("any mix of good, broken and hostile signals is fully accounted for", () => {
    fc.assert(
      fc.property(anyCases, (input) => {
        const text = JSON.stringify(input);
        const result = run(text);
        check(result, text);
        // The real rule: every item is an ad seen for eight weeks or more, below half confidence.
        for (const item of result.items) {
          expect(item.days_running).toBeGreaterThanOrEqual(56);
          expect(item.confidence).toBeLessThanOrEqual(0.48);
          expect(item.expected_cpa).toBeNull();
        }
      }),
      { numRuns: 500 },
    );
  });

  it("stays sound when the decision rule misbehaves", () => {
    fc.assert(
      fc.property(anyCases, fc.array(fc.nat(1000), { minLength: 1, maxLength: 40 }), (input, choices) => {
        const text = JSON.stringify(input);
        check(run(text, faultyRule(choices)), text);
      }),
      { numRuns: 500 },
    );
  });

  it("gives the same result for the same input and clock", () => {
    fc.assert(
      fc.property(anyCases, (input) => {
        const text = JSON.stringify(input);
        expect(run(text)).toEqual(run(text));
      }),
      { numRuns: 100 },
    );
  });
});
