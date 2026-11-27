// The memory: the angles earlier runs reported, and the angles they listed as known. The
// engine keeps none of its own. The list is handed in, checked, and handed back updated.

import { angleId, MAX_ITEMS_PER_COMPETITOR, textKeys } from "./decide.ts";
import { idKey, isUsableId } from "./ids.ts";
import type { DecideOutput, InputId, RememberedAngle, ResultItem, Unit } from "./types.ts";
import { isObject, plural } from "./util.ts";

/** What this run means for the person who gets it, in counts and in one plain sentence. */
export interface MemorySummary {
  outcome: "new_items" | "nothing_new";
  new_items: number;
  /** Angles past the bar that an earlier run already reported, and that were not repeated. */
  already_reported: number;
  /** Angles that an earlier run listed as known, seen again. */
  already_known: number;
  /** Angles listed as known by this run: already past the bar when their competitor was first collected. */
  listed_as_known: number;
  /** Angles past the bar that were left for a later run by the per-competitor limit. */
  left_for_later: number;
  /** How many angles the memory held before this run, and after it. */
  angles_before: number;
  angles_after: number;
  text: string;
}

const ANGLE_ID = /^[A-Za-z0-9._-]{1,80}$/;
const RUN_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** Reads the memory that was handed in. It comes from a file, so nothing in it is trusted. */
export function readMemory(raw: unknown): { entries: RememberedAngle[]; errors: string[] } {
  if (raw === undefined || raw === null) return { entries: [], errors: [] };
  if (!Array.isArray(raw)) {
    return {
      entries: [],
      errors: ["memory: what was handed in is not a list; the run started with no memory"],
    };
  }
  const entries = raw.map(readEntry).filter((entry) => entry !== null);
  const unreadable = raw.length - entries.length;
  return {
    entries,
    errors:
      unreadable > 0 ? [`memory: ${unreadable} remembered angle(s) could not be read and were ignored`] : [],
  };
}

function readEntry(value: unknown): RememberedAngle | null {
  if (!isObject(value)) return null;
  const { angle_id, kind, since, competitor, ad_ids, text_keys } = value;
  if (typeof angle_id !== "string" || !ANGLE_ID.test(angle_id)) return null;
  if (kind !== "reported" && kind !== "known") return null;
  if (typeof since !== "string" || !RUN_TIME.test(since)) return null;
  if (typeof competitor !== "string" || !/^[a-z0-9]{0,80}$/.test(competitor)) return null;
  if (!Array.isArray(ad_ids) || !Array.isArray(text_keys)) return null;
  return {
    angle_id,
    kind,
    since,
    competitor,
    ad_ids: ad_ids.filter(isUsableId),
    text_keys: text_keys.filter((key): key is string => typeof key === "string" && key.length > 0),
  };
}

/**
 * The memory after a run. An angle seen again keeps its entry and learns its new ads, so it is
 * still recognized when its ads change over time. Each new item gets a "reported" entry, and
 * only what actually left as an item does. Each angle listed as known gets a "known" entry.
 */
export function remember(
  before: RememberedAngle[],
  items: ResultItem[],
  unitOf: Map<string, Unit>,
  decided: Pick<DecideOutput, "seenAgain" | "known">,
  startedAt: string,
): RememberedAngle[] {
  const after = before.map((e) => ({ ...e, ad_ids: [...e.ad_ids], text_keys: [...e.text_keys] }));
  const byId = new Map(after.map((e) => [e.angle_id, e]));
  const learn = (entry: RememberedAngle, adIds: InputId[], keys: string[]) => {
    const known = new Set(entry.ad_ids.map(idKey));
    entry.ad_ids.push(...adIds.filter((id) => !known.has(idKey(id))));
    entry.text_keys.push(...keys.filter((key) => !entry.text_keys.includes(key)));
  };
  const add = (kind: RememberedAngle["kind"], id: string, competitor: string) => {
    const entry: RememberedAngle = {
      angle_id: id,
      kind,
      since: startedAt,
      competitor,
      ad_ids: [],
      text_keys: [],
    };
    byId.set(id, entry);
    after.push(entry);
    return entry;
  };

  for (const seen of decided.seenAgain) {
    const entry = byId.get(seen.angle_id);
    if (entry) learn(entry, seen.ad_ids, seen.text_keys);
  }
  for (const item of items) {
    const unit = unitOf.get(idKey(item.source_ids[0] as InputId));
    if (!unit) continue;
    const id = angleId(unit);
    learn(byId.get(id) ?? add("reported", id, unit.competitorKey), item.source_ids, textKeys(unit.members));
  }
  for (const angle of decided.known) {
    learn(
      byId.get(angle.angle_id) ?? add("known", angle.angle_id, angle.competitor),
      angle.ad_ids,
      angle.text_keys,
    );
  }
  return after;
}

export function summarize(counts: {
  newItems: number;
  alreadyReported: number;
  alreadyKnown: number;
  listedAsKnown: number;
  leftForLater: number;
  before: number;
  after: number;
}): MemorySummary {
  const { newItems, alreadyReported, alreadyKnown, listedAsKnown, leftForLater } = counts;
  const angles = (n: number, were: string) =>
    `${plural(n, "angle")} past the bar ${n === 1 ? "was" : "were"} ${were}`;
  const parts: string[] = [];
  if (newItems > 0) {
    parts.push(`${plural(newItems, "new item")} in this run.`);
  } else if (alreadyReported + alreadyKnown > 0) {
    parts.push("Nothing new in this run: no angle crossed the eight-week bar since it was last reported.");
  } else {
    parts.push(
      "No item in this run: no angle passed the eight-week rule and the checks before it. Each skip reason says why.",
    );
  }
  if (alreadyReported > 0) {
    parts.push(
      alreadyReported === 1
        ? "1 angle past the bar was already reported by an earlier run and is not repeated."
        : `${alreadyReported} angles past the bar were already reported by an earlier run and are not repeated.`,
    );
  }
  if (alreadyKnown > 0) {
    parts.push(
      `${angles(alreadyKnown, "listed as known by an earlier run")} and ${alreadyKnown === 1 ? "is" : "are"} not reported as new.`,
    );
  }
  if (listedAsKnown > 0) {
    parts.push(
      `${angles(listedAsKnown, "already there when the competitor was first collected")}: listed as known, not reported as new (a first run reports the ${MAX_ITEMS_PER_COMPETITOR} longest-running per competitor).`,
    );
  }
  if (leftForLater > 0) {
    parts.push(
      `${angles(leftForLater, "left for a later run")} (at most ${MAX_ITEMS_PER_COMPETITOR} per competitor in one run).`,
    );
  }
  return {
    outcome: newItems > 0 ? "new_items" : "nothing_new",
    new_items: newItems,
    already_reported: alreadyReported,
    already_known: alreadyKnown,
    listed_as_known: listedAsKnown,
    left_for_later: leftForLater,
    angles_before: counts.before,
    angles_after: counts.after,
    text: parts.join(" "),
  };
}
