// Groups signals into units to decide about: two reports of one event become one unit, and
// the ads of one angle become one unit.

import { isTampered } from "./hygiene.ts";
import { idKey } from "./ids.ts";
import { daysBetween } from "./time.ts";
import { TAMPERED_CAP } from "./trust.ts";
import type { Signal, Trust, Unit } from "./types.ts";

/** Two reports further apart than this are treated as separate events. */
const SAME_EVENT_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Reports must share at least this many content words... */
const MIN_SHARED_WORDS = 2;
/** ...or overlap at least this much (shared words / all words). */
const MIN_WORD_OVERLAP = 0.5;

const STOPWORDS = new Set(
  "a an and are as at be by for from has have in is it its of on or out that the this to was were will with now new all every any".split(
    " ",
  ),
);

export function buildUnits(signals: Signal[]): Unit[] {
  // Union-find over positions in `signals`. The root of a group is its lowest position.
  const parent = signals.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root] as number;
    return root;
  };
  const join = (a: number, b: number) => {
    const [low, high] = [find(a), find(b)].sort((x, y) => x - y) as [number, number];
    parent[high] = low;
  };

  joinSameEvents(signals, join);
  joinSameAngles(signals, join);
  joinRepeatedAds(signals, join);

  const groups = new Map<number, Signal[]>();
  signals.forEach((signal, i) => {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(signal);
    else groups.set(root, [signal]);
  });
  // Units come out in input order of their first member.
  return [...groups.entries()].sort((x, y) => x[0] - y[0]).map(([, members]) => toUnit(members));
}

/** Every member id of every unit, mapped to its unit. */
export function unitsById(units: Unit[]): Map<string, Unit> {
  const byId = new Map<string, Unit>();
  for (const unit of units) for (const member of unit.members) byId.set(idKey(member.id), unit);
  return byId;
}

type Join = (a: number, b: number) => void;

// Reports of the same type about the same competitor, close in time and in wording, are one
// event. Candidates are bucketed first and compared in time order, which keeps large inputs fast.
function joinSameEvents(signals: Signal[], join: Join): void {
  const buckets = new Map<string, { i: number; ms: number; words: Set<string> }[]>();
  signals.forEach((s, i) => {
    if (s.type === "ad" || s.at.precision !== "instant" || s.competitorKey.length === 0) return;
    const row = { i, ms: s.at.epochMs, words: contentWords(s.text.text, s.competitorKey) };
    push(buckets, `${s.type}|${s.competitorKey}`, row);
  });
  for (const bucket of buckets.values()) {
    bucket.sort((x, y) => x.ms - y.ms || x.i - y.i);
    bucket.forEach((a, at) => {
      for (const b of bucket.slice(at + 1)) {
        if (b.ms - a.ms > SAME_EVENT_WINDOW_MS) break;
        if (sameWording(a.words, b.words)) join(a.i, b.i);
      }
    });
  }
}

// Ads that a model placed in the same angle, for the same competitor, are one unit.
function joinSameAngles(signals: Signal[], join: Join): void {
  const firstInAngle = new Map<string, number>();
  signals.forEach((s, i) => {
    if (s.type !== "ad" || s.angleGroup === null || s.competitorKey.length === 0) return;
    const key = `${s.competitorKey}|${s.angleGroup}`;
    const first = firstInAngle.get(key);
    if (first === undefined) firstInAngle.set(key, i);
    else join(first, i);
  });
}

// The same ad listed twice: same competitor, same channel, same text, and date ranges that
// overlap or follow each other without a gap. A relaunch after a gap is a separate run:
// joining the two would manufacture staying power that was never observed.
function joinRepeatedAds(signals: Signal[], join: Join): void {
  const sameAd = new Map<string, { i: number; first: string; last: string }[]>();
  signals.forEach((s, i) => {
    if (s.type !== "ad" || s.angleGroup !== null) return;
    const text = textKey(s.text.text);
    if (text.length === 0 || s.competitorKey.length === 0) return;
    const key = `${s.competitorKey}|${s.channel.trim().toLowerCase()}|${text}`;
    push(sameAd, key, { i, first: s.firstSeen, last: s.lastSeen });
  });
  for (const rows of sameAd.values()) {
    rows.sort((x, y) => (x.first < y.first ? -1 : x.first > y.first ? 1 : x.i - y.i));
    let chain = rows[0];
    if (chain === undefined) continue;
    let reach = chain.last;
    for (const row of rows.slice(1)) {
      if (daysBetween(reach, row.first) <= 1) {
        join(chain.i, row.i);
        if (row.last > reach) reach = row.last;
      } else {
        chain = row;
        reach = row.last;
      }
    }
  }
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function sameWording(wordsA: Set<string>, wordsB: Set<string>): boolean {
  let shared = 0;
  for (const word of wordsA) if (wordsB.has(word)) shared++;
  const all = wordsA.size + wordsB.size - shared;
  return shared >= MIN_SHARED_WORDS || (all > 0 && shared / all >= MIN_WORD_OVERLAP);
}

/** Lower-case words without filler words and without the competitor's own name. */
function contentWords(text: string, competitorKey: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length === 0 || STOPWORDS.has(raw) || raw === competitorKey) continue;
    // "plans" and "plan" are the same word for this purpose.
    out.add(raw.length > 3 && raw.endsWith("s") ? raw.slice(0, -1) : raw);
  }
  return out;
}

// The best source among the members decides. A member that carried hidden or instruction-like
// text counts with a low cap, whatever its source.
function toUnit(members: Signal[]): Unit {
  const first = members[0] as Signal;
  let trust: Trust = { tier: "anonymous", cap: 0 };
  for (const member of members) {
    const cap = isTampered(member.text) ? Math.min(member.trust.cap, TAMPERED_CAP) : member.trust.cap;
    if (cap > trust.cap) trust = { tier: member.trust.tier, cap };
  }
  return {
    type: first.type,
    competitor: first.competitor,
    competitorKey: first.competitorKey,
    members,
    trust,
    tampered: members.some((m) => isTampered(m.text)),
  };
}

/** Letters and digits of a text in lower case, so spacing, case and punctuation do not matter. */
export function textKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}
