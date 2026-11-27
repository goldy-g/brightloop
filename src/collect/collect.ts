// A collection run: ask the source about each competitor, turn the answers into signals in
// the cases format, have the model read and group the ads, and hand them to the same engine
// as a file run. It makes no decision of its own.

import { DateTime } from "luxon";
import { MIN_DAYS_RUNNING } from "../core/decide.ts";
import type { ResultDetails } from "../core/details.ts";
import { runEngine } from "../core/engine.ts";
import type { MemorySummary } from "../core/memory.ts";
import { toUtcIso } from "../core/time.ts";
import type { RememberedAngle, Result } from "../core/types.ts";
import type { Json } from "../core/util.ts";
import { type Enriched, enrichSignals, type ModelStats } from "../model/enrich.ts";
import { PRICES_AS_OF } from "../model/pricing.ts";
import { PROMPT_VERSION } from "../model/prompts.ts";
import type { ModelClient } from "../model/types.ts";
import { COMPETITORS, type Competitor, TIMEZONE } from "../sources.ts";
import { PAGE_SIZE, parseAnswer, SOURCE_NAME, searchRequest } from "./google.ts";
import type { Transport } from "./transport.ts";

export interface CollectionInfo {
  mode: "live" | "replay";
  source: string;
  /** When the data was collected from the source. In a replay this is in the past. */
  collected_at: string;
  /** The day the source was asked about: ads shown on this day. */
  asked_about_day: string;
  requests: number;
  answers: number;
  missing_recordings: number;
  ads_collected: number;
  /** What each question to the source returned. */
  asked: {
    competitor: string;
    landing_domain: string;
    /** Ads collected for this domain. null when the source gave no usable answer. */
    ads: number | null;
    /** How many ads match in total, as the source reports it: a lower and an upper bound. */
    source_reports_between: [number, number] | null;
    /** Of the ads collected: how many were placed by an advertiser other than the competitor's own company. */
    placed_by_other_advertisers: number;
  }[];
  note: string;
}

/** What the model did in this run, and what it cost. */
export interface ModelInfo extends ModelStats {
  mode: "live" | "replay";
  prompt_version: string;
  /** The date of the price table the cost was computed from. */
  prices_as_of: string;
  note: string;
}

/**
 * Whether the run could check everything it set out to check. When it could not, "no item"
 * does not mean "nothing new": it means the run does not know.
 */
export interface RunHealth {
  status: "ok" | "incomplete";
  /** What could not be checked, in plain words. Empty when the status is ok. */
  problems: string[];
}

/** The result of a live run or a replay: the engine's result, plus what the run did. */
export type CollectedResult = Result & {
  run: Result["run"] & {
    collection: CollectionInfo;
    model: ModelInfo;
    memory: MemorySummary;
    health: RunHealth;
  };
};

export interface CollectionRun {
  /** The collected signals, as a cases document. Feeding this to a file run gives the same items. */
  cases: Json;
  result: CollectedResult;
  /** The memory after this run. A live run stores it for the next run. */
  memory: RememberedAngle[];
  /** What the pages need to show each left-out ad to a person. A live run stores it beside the result. */
  details: ResultDetails;
}

interface CollectOptions {
  transport: Transport;
  /** Reads ad images and groups ads into angles. In a replay it answers from the recording. */
  model: ModelClient;
  mode: "live" | "replay";
  /** When this run started. */
  now: Date;
  /** When the data was collected. Equal to `now` in a live run; the recording's time in a replay. */
  collectedAt: Date;
  competitors?: Competitor[];
  /** The angles earlier runs reported. Checked by the engine before use. */
  memory?: unknown;
}

export async function collectAndRun(options: CollectOptions): Promise<CollectionRun> {
  const { mode } = options;
  const collectedAt = toUtcIso(options.collectedAt);
  const collected = DateTime.fromJSDate(options.collectedAt, { zone: TIMEZONE });

  const { signals, info, errors } = await askSource(options, collectedAt, collected);
  const enriched = await enrichSignals(signals, options.model);
  const calls = enriched.stats.read_calls + enriched.stats.group_calls;
  const model: ModelInfo = {
    mode,
    ...enriched.stats,
    prompt_version: PROMPT_VERSION,
    prices_as_of: PRICES_AS_OF,
    note:
      mode === "replay"
        ? `Replayed from model answers recorded on ${collectedAt}. No model call was made in this run. cost_usd is the recorded cost of the original run, not a cost of this replay.`
        : enriched.stats.answered + enriched.stats.failed === 0
          ? "No model call was made in this run."
          : `${calls} model call(s) were made in this run. cost_usd is their metered cost, from the token counts each answer reported.`,
  };

  const cases = {
    week: collected.toFormat("kkkk-'W'WW"),
    timezone: TIMEZONE,
    sources: [SOURCE_NAME],
    collection: info,
    model,
    signals: enriched.signals,
  };
  const { result, memory, summary, details } = runEngine(JSON.stringify(cases), {
    now: options.now,
    memory: options.memory,
  });
  return {
    cases,
    memory,
    details,
    result: {
      ...result,
      run: {
        ...result.run,
        // The engine itself spends nothing. The cost of a run is the metered cost of its model calls.
        cost_usd: enriched.stats.cost_usd,
        errors: [...errors, ...enriched.errors, ...result.run.errors],
        collection: info,
        model,
        memory: summary,
        health: healthOf(info, enriched),
      },
    },
  };
}

/** Asks the source about every landing domain of every competitor. One request per domain. */
async function askSource(
  options: CollectOptions,
  collectedAt: string,
  collected: DateTime,
): Promise<{ signals: Json[]; info: CollectionInfo; errors: string[] }> {
  const competitors = options.competitors ?? COMPETITORS;
  // The rule needs eight weeks of staying power, so ask for the ads that were already
  // being shown eight weeks before the collection day. The engine applies the exact rule.
  const day = collected.minus({ days: MIN_DAYS_RUNNING }).toISODate() ?? "";
  const errors: string[] = [];
  const signals: Json[] = [];
  const seen = new Set<string>();
  const info: CollectionInfo = {
    mode: options.mode,
    source: SOURCE_NAME,
    collected_at: collectedAt,
    asked_about_day: day,
    requests: 0,
    answers: 0,
    missing_recordings: 0,
    ads_collected: 0,
    asked: [],
    note:
      options.mode === "replay"
        ? `Replayed from answers recorded on ${collectedAt}. No request was sent in this run.`
        : "Collected live in this run.",
  };

  for (const competitor of competitors) {
    const own = new Set((competitor.advertisers ?? []).map(plainName));
    for (const domain of competitor.domains) {
      const label = `collect: ${SOURCE_NAME}, ${competitor.name} (${domain})`;
      const nothing = (why: string) => errors.push(`${label}: ${why}; nothing was collected for it`);
      const count: CollectionInfo["asked"][number] = {
        competitor: competitor.name,
        landing_domain: domain,
        ads: null,
        source_reports_between: null,
        placed_by_other_advertisers: 0,
      };
      info.asked.push(count);
      info.requests++;
      const answer = await options.transport(searchRequest(domain, day));
      if (answer.kind === "missing") {
        info.missing_recordings++;
        nothing("no recorded answer for this request");
        continue;
      }
      const { response } = answer;
      if (response.status !== 200) {
        nothing(
          response.status === 0
            ? `the source could not be reached (${response.failure ?? "error"})`
            : `the source answered with status ${response.status}`,
        );
        continue;
      }
      const parsed = parseAnswer(response.body);
      if (parsed.problem) {
        nothing(parsed.problem);
        continue;
      }
      info.answers++;
      count.ads = parsed.ads.length;
      count.source_reports_between = parsed.totalBetween;
      if (parsed.unusable > 0) {
        errors.push(`${label}: ${parsed.unusable} entries in the answer could not be read and were left out`);
      }
      if (parsed.hasMore) {
        const total = parsed.totalBetween
          ? `between ${parsed.totalBetween[0]} and ${parsed.totalBetween[1]}`
          : "more";
        errors.push(
          `${label}: the source reports ${total} matching ads; only the first ${PAGE_SIZE}, in the source's order, were collected`,
        );
      }
      for (const ad of parsed.ads) {
        if (seen.has(ad.ref)) continue;
        seen.add(ad.ref);
        // An ad that points to the competitor's domain can still be someone else's ad.
        const placedByOther = own.size > 0 && !own.has(plainName(ad.advertiser));
        if (placedByOther) count.placed_by_other_advertisers++;
        signals.push({
          id: ad.ref,
          type: "ad",
          competitor: competitor.name,
          channel: "google",
          first_seen: ad.firstShown,
          last_seen: ad.lastShown,
          source: SOURCE_NAME,
          url: ad.url,
          image_url: ad.imageUrl,
          format: ad.format,
          advertiser: ad.advertiser,
          placed_by_other: placedByOther,
          landing_domain: ad.landingDomain,
          collected_at: response.fetched_at,
          replayed: answer.replayed,
        });
      }
    }
  }
  info.ads_collected = signals.length;

  // Coverage, stated plainly: a competitor the source has no ads for is not covered by this run.
  for (const competitor of competitors) {
    const counts = info.asked.filter((c) => c.competitor === competitor.name);
    if (counts.length > 0 && counts.every((c) => c.ads === 0)) {
      errors.push(
        `collect: ${SOURCE_NAME}, ${competitor.name}: no ads were found under its own landing domains (${competitor.domains.join(", ")}), so this run does not cover it`,
      );
    }
  }
  return { signals, info, errors };
}

function healthOf(info: CollectionInfo, enriched: Enriched): RunHealth {
  const { stats } = enriched;
  const problems: string[] = [];
  const unanswered = info.requests - info.answers;
  if (unanswered > 0) {
    problems.push(
      info.mode === "replay"
        ? `${unanswered} of ${info.requests} questions to the source have no usable recorded answer.`
        : `${unanswered} of ${info.requests} questions to the source got no usable answer.`,
    );
  }
  if (enriched.modelUnavailable) problems.push("The model could not be used, so ad images were not read.");
  if (stats.failed > 0) problems.push(`${stats.failed} model call(s) failed or were refused.`);
  if (stats.missing > 0) problems.push(`${stats.missing} model answer(s) are missing from the recording.`);
  if (enriched.ungrouped > 0) {
    problems.push("The ads of at least one competitor could not be grouped into angles.");
  }
  return { status: problems.length === 0 ? "ok" : "incomplete", problems };
}

/** A company name without case, spacing or punctuation, so "Replit, Inc" and "Replit Inc." match. */
function plainName(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}
