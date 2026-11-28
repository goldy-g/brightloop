// What the pages need to show a left-out ad to a person: its first words, its link, its
// competitor and its dates, why it was left out as a stable code, and which angle it belongs
// to in this run. It sits beside the result; the result keeps the shape the brief asks for.

import { cleanText } from "./hygiene.ts";
import { idKey } from "./ids.ts";
import type { IdScan } from "./scan.ts";
import { readAdLink, readImageLink } from "./signal.ts";
import { daysBetween, parseCalendarDate } from "./time.ts";
import type { AdSignal, InputId, ResultItem, SkipCode, Unit } from "./types.ts";
import { firstWords } from "./util.ts";

export interface ResultDetails {
  format: 1;
  /** The run these details belong to: the same as the result's `run.started_at`. */
  started_at: string;
  /** Every ad in the input, used or not. */
  ads: {
    id: InputId;
    competitor: string | null;
    /** The first words of the ad, as read. null when the ad has no usable text. */
    words: string | null;
    url: string | null;
    image_url: string | null;
    first_seen: string | null;
    last_seen: string | null;
    /** The angle this ad belongs to in this run, or null. */
    group: string | null;
  }[];
  /** One entry per angle (or event) of this run: what happened to it as a whole. */
  groups: {
    group: string;
    competitor: string;
    /** The angle's line, written by a model and checked. null when there is none. */
    angle: string | null;
    ids: InputId[];
    first_seen: string | null;
    last_seen: string | null;
    days: number | null;
    /** "item", or why the angle was left out. */
    outcome: "item" | SkipCode;
    /** For "already_reported": the day it was reported. For "known": the day its competitor was first checked. */
    on: string | null;
  }[];
  /** One entry per id in `skipped`, in the same order. */
  skipped: { id: InputId; code: SkipCode; group: string | null }[];
}

export function buildDetails(input: {
  startedAt: string;
  scan: IdScan;
  zone: string;
  units: Unit[];
  groupOf: (unit: Unit) => string;
  datesOn: Map<string, string>;
  items: ResultItem[];
  skipped: { id: InputId; code: SkipCode }[];
}): ResultDetails {
  const { units, groupOf, zone } = input;
  const unitGroup = new Map<string, string>();
  for (const unit of units) for (const member of unit.members) unitGroup.set(idKey(member.id), groupOf(unit));
  const codeOf = new Map(input.skipped.map((entry) => [idKey(entry.id), entry.code]));
  const used = new Set(input.items.flatMap((item) => item.source_ids.map(idKey)));
  const accepted = new Map<string, AdSignal>();
  for (const unit of units) {
    for (const member of unit.members) if (member.type === "ad") accepted.set(idKey(member.id), member);
  }

  const ads: ResultDetails["ads"] = [];
  for (const { id, rows } of input.scan.entries.values()) {
    const raw = rows[0];
    if (raw?.type !== "ad") continue;
    const ad = accepted.get(idKey(id));
    ads.push({
      id,
      competitor: ad ? ad.competitor : plainLabel(raw.competitor),
      // Only an ad that was read and kept is named by its words. A rejected ad is not quoted.
      words: ad && ad.text.text.length > 0 ? firstWords(ad.text.text) : null,
      url: ad ? ad.url : readAdLink(raw.url),
      image_url: ad ? ad.imageUrl : readImageLink(raw.image_url),
      first_seen: ad ? ad.firstSeen : dateOf(raw.first_seen, zone),
      last_seen: ad ? ad.lastSeen : dateOf(raw.last_seen, zone),
      group: unitGroup.get(idKey(id)) ?? null,
    });
  }

  const groups: ResultDetails["groups"] = units.map((unit) => {
    const members = unit.members.filter((m): m is AdSignal => m.type === "ad");
    const first = members.map((m) => m.firstSeen).sort()[0] ?? null;
    const last =
      members
        .map((m) => m.lastSeen)
        .sort()
        .at(-1) ?? null;
    const key = idKey(unit.members[0]?.id ?? "");
    const group = groupOf(unit);
    return {
      group,
      competitor: unit.competitor,
      angle: members.find((m) => m.angle !== null)?.angle ?? null,
      ids: unit.members.map((m) => m.id),
      first_seen: first,
      last_seen: last,
      days: first !== null && last !== null ? daysBetween(first, last) : null,
      outcome: used.has(key) ? "item" : (codeOf.get(key) ?? "unaccounted"),
      on: input.datesOn.get(group) ?? null,
    };
  });

  return {
    format: 1,
    started_at: input.startedAt,
    ads,
    groups,
    skipped: input.skipped.map(({ id, code }) => ({ id, code, group: unitGroup.get(idKey(id)) ?? null })),
  };
}

function plainLabel(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const clean = cleanText(value);
  return clean.flags.length === 0 && clean.text.length > 0 ? clean.text : null;
}

function dateOf(value: unknown, zone: string): string | null {
  const parsed = parseCalendarDate(value, zone);
  return parsed.ok ? parsed.date : null;
}
