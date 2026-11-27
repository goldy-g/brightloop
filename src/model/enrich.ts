// The two model steps, driven by plain code: a fixed pipeline, not an agent loop. What the
// model returns is written onto the ad signals as ordinary fields, and the engine then checks
// them like any input. A failed, refused or missing answer never stops the run or loses an ad.

import { cleanText, isTampered } from "../core/hygiene.ts";
import { MAX_FIELD_CHARS, type TextUnavailable } from "../core/signal.ts";
import { nameKey } from "../core/trust.ts";
import { errorName, isObject, type Json } from "../core/util.ts";
import { AD_IMAGE_URL } from "../sources.ts";
import { PRICES, sumCosts } from "./pricing.ts";
import type { AdReading, AngleGroups, FailureReason, ModelAnswer, ModelClient } from "./types.ts";

export interface ModelStats {
  model: string;
  read_calls: number;
  group_calls: number;
  /** Calls that returned a usable answer. */
  answered: number;
  /** Calls that failed or were refused. */
  failed: number;
  /** Replay only: calls with no recorded answer. */
  missing: number;
  ads_read: number;
  angles_found: number;
  /** The metered cost of the calls, in US dollars. */
  cost_usd: number;
}

export interface Enriched {
  signals: unknown[];
  errors: string[];
  stats: ModelStats;
  /** The model was needed and could not be used. */
  modelUnavailable: boolean;
  /** Competitors whose ads could not be grouped into angles. */
  ungrouped: number;
}

const MAX_TEXT_CHARS = 2_000;
const READ_AT_ONCE = 4;

const UNAVAILABLE_CODE: Record<FailureReason, TextUnavailable> = {
  refused: "model_refused",
  unavailable: "model_unavailable",
  bad_answer: "model_failed",
  call_failed: "model_failed",
};

const FAILURE_WORDS: Record<FailureReason, string> = {
  refused: "the model declined the request",
  unavailable: "the model could not be used",
  bad_answer: "the model's answer could not be used",
  call_failed: "the model call failed",
};

/** What one run of the two steps keeps track of. */
interface Run {
  model: ModelClient;
  stats: ModelStats;
  costs: (number | null)[];
  errors: string[];
  /** Why the model cannot be used, once that is known. */
  unavailable: string | null;
  ungrouped: number;
}

export async function enrichSignals(signals: unknown[], model: ModelClient): Promise<Enriched> {
  const run: Run = {
    model,
    stats: {
      model: model.model,
      read_calls: 0,
      group_calls: 0,
      answered: 0,
      failed: 0,
      missing: 0,
      ads_read: 0,
      angles_found: 0,
      cost_usd: 0,
    },
    costs: [],
    errors: [],
    // A model whose price is not in the table cannot be metered, so it is not used.
    unavailable: PRICES[model.model] ? null : "no price is known for this model",
    ungrouped: 0,
  };
  // Work on copies. The caller's objects are not changed.
  const out = signals.map((s) => (isAd(s) ? { ...s } : s));
  const ads = out.filter(isAd);

  // An ad placed by another advertiser is skipped by the engine, so no call is spent on it.
  const toRead = ads.filter((ad) => !hasText(ad) && ad.placed_by_other !== true);
  const readings = new Map<string, Promise<ModelAnswer<AdReading>>>();
  await inPool(toRead, READ_AT_ONCE, (ad) => readImage(run, readings, ad));
  await groupIntoAngles(run, ads);

  const modelUnavailable = run.unavailable !== null && (toRead.length > 0 || run.errors.length > 0);
  if (modelUnavailable) {
    run.errors.unshift(
      `model: ${model.model} could not be used (${run.unavailable})${toRead.length > 0 ? "; ads without text were not read" : ""}`,
    );
  }
  const total = sumCosts(run.costs);
  if (total === null) {
    run.errors.push("cost: one model answer carried no usable token count, so its cost is not in cost_usd");
  }
  run.stats.cost_usd = total ?? sumCosts(run.costs.filter((c) => c !== null)) ?? 0;
  return { signals: out, errors: run.errors, stats: run.stats, modelUnavailable, ungrouped: run.ungrouped };
}

// ── step A: read one ad image ───────────────────────────────────────────────

async function readImage(
  run: Run,
  readings: Map<string, Promise<ModelAnswer<AdReading>>>,
  ad: Json,
): Promise<void> {
  const noText = (code: TextUnavailable) => {
    ad.text_unavailable = code;
  };
  const url = ad.image_url;
  if (typeof url !== "string" || !AD_IMAGE_URL.test(url)) return noText("no_image");
  if (run.unavailable !== null) return noText("model_unavailable");
  // Two ads can share one image. It is read once.
  let pending = readings.get(url);
  if (pending === undefined) {
    pending = call(run, "read_calls", () => run.model.readAd(url));
    readings.set(url, pending);
  }
  const answer = await pending;
  if (answer.kind === "missing") return noText("no_recording");
  if (answer.kind === "failed") return noText(UNAVAILABLE_CODE[answer.reason]);

  const reading = answer.value as Partial<AdReading> | null;
  if (
    !isObject(reading) ||
    reading.readable !== true ||
    typeof reading.visible_text !== "string" ||
    typeof reading.angle !== "string" ||
    reading.visible_text.trim().length === 0
  ) {
    return noText("not_readable");
  }
  ad.text = reading.visible_text.trim().slice(0, MAX_TEXT_CHARS);
  ad.text_source = "machine_read";
  ad.ad_angle = reading.angle.trim().slice(0, MAX_TEXT_CHARS);
  // Anything but a clear "false" counts as flagged.
  if (reading.addressed_to_ai !== false) ad.flagged_addressed_to_ai = true;
  run.stats.ads_read++;
}

// ── step B: group each competitor's ads into angles ─────────────────────────

async function groupIntoAngles(run: Run, ads: Json[]): Promise<void> {
  const byCompetitor = new Map<string, Json[]>();
  for (const ad of ads) {
    if (!groupable(ad)) continue;
    const key = nameKey(String(ad.competitor));
    if (key.length === 0) continue;
    const list = byCompetitor.get(key);
    if (list) list.push(ad);
    else byCompetitor.set(key, [ad]);
  }
  for (const [competitor, list] of byCompetitor) {
    const notGrouped = (why: string) => {
      run.ungrouped++;
      run.errors.push(
        `angles: the ads of ${competitor} were not grouped (${why}); each ad text is treated as its own angle`,
      );
    };
    if (list.length < 2) {
      for (const ad of list) useOwnAngle(ad);
      run.stats.angles_found += list.length;
      continue;
    }
    if (run.unavailable !== null) {
      notGrouped(FAILURE_WORDS.unavailable);
      continue;
    }
    const input = {
      competitor,
      ads: list.map((ad, i) => ({
        n: i + 1,
        text: cleanText(String(ad.text)).text.slice(0, 500),
        angle: typeof ad.ad_angle === "string" ? cleanText(ad.ad_angle).text.slice(0, 200) : "",
      })),
    };
    const answer = await call(run, "group_calls", () => run.model.groupAngles(input));
    if (answer.kind !== "ok") {
      notGrouped(
        answer.kind === "missing" ? "no recorded answer for this request" : FAILURE_WORDS[answer.reason],
      );
      continue;
    }
    const applied = applyGroups(list, answer.value);
    run.stats.angles_found += applied.groups;
    if (applied.repaired > 0) {
      run.errors.push(
        `angles: the model's grouping for ${competitor} left out or repeated ${applied.repaired} ad(s); each of those is treated as its own angle`,
      );
    }
  }
}

/**
 * Writes the model's groups onto the ads. Code, not the model, makes sure every ad ends in
 * exactly one group: a number that is unknown or used twice is ignored, and an ad the model
 * left out becomes a group of its own.
 */
function applyGroups(list: Json[], value: unknown): { groups: number; repaired: number } {
  const groups = (value as Partial<AngleGroups> | null)?.groups;
  const placed = new Set<number>();
  let made = 0;
  let repaired = 0;
  for (const group of Array.isArray(groups) ? groups : []) {
    if (!isObject(group) || !Array.isArray(group.members)) continue;
    const members: number[] = [];
    for (const n of group.members) {
      if (!Number.isInteger(n) || n < 1 || n > list.length || placed.has(n)) {
        repaired++;
        continue;
      }
      placed.add(n);
      members.push(n);
    }
    if (members.length === 0) continue;
    made++;
    // Not shortened to fit: the engine withholds a statement that is too long, it does not cut it.
    const label = typeof group.label === "string" ? group.label.trim().slice(0, MAX_TEXT_CHARS) : "";
    for (const n of members) {
      const ad = list[n - 1] as Json;
      ad.angle_group = `g${made}`;
      if (label.length > 0) ad.angle = label;
    }
  }
  const leftOut = list.filter((_, i) => !placed.has(i + 1));
  for (const ad of leftOut) {
    made++;
    ad.angle_group = `g${made}`;
    useOwnAngle(ad);
  }
  return { groups: made, repaired: repaired + leftOut.length };
}

function useOwnAngle(ad: Json): void {
  if (typeof ad.ad_angle === "string" && ad.ad_angle.length > 0) ad.angle = ad.ad_angle;
}

// ── helpers ─────────────────────────────────────────────────────────────────

/** One model call, counted and metered. A model client must never throw, but if one does, the run carries on. */
async function call<T>(
  run: Run,
  counter: "read_calls" | "group_calls",
  send: () => Promise<ModelAnswer<T>>,
): Promise<ModelAnswer<T>> {
  let answer: ModelAnswer<T>;
  try {
    answer = await send();
  } catch (error) {
    const detail = `unexpected error (${errorName(error)})`;
    answer = { kind: "failed", reason: "call_failed", detail, usage: null, cost_usd: null };
  }
  if (answer.kind === "failed" && answer.reason === "unavailable") {
    // No call reached the model, so it is not counted as one.
    run.unavailable = answer.detail;
    return answer;
  }
  run.stats[counter]++;
  if (answer.kind === "missing") {
    run.stats.missing++;
    return answer;
  }
  if (answer.kind === "ok") run.stats.answered++;
  else run.stats.failed++;
  run.costs.push(answer.cost_usd ?? (answer.kind === "failed" ? 0 : null));
  return answer;
}

function isAd(value: unknown): value is Json {
  return isObject(value) && value.type === "ad";
}

function hasText(ad: Json): boolean {
  return typeof ad.text === "string" && ad.text.trim().length > 0;
}

/** Only clean, usable ad text is sent on to the grouping step. */
function groupable(ad: Json): boolean {
  if (!hasText(ad) || ad.flagged_addressed_to_ai === true || typeof ad.competitor !== "string") return false;
  if (ad.placed_by_other === true) return false;
  const clean = cleanText(String(ad.text).slice(0, MAX_FIELD_CHARS));
  return clean.text.length > 0 && !isTampered(clean);
}

async function inPool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++] as T);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}
