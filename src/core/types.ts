// Shared types of the engine.

/** An input id, kept exactly as the input file gave it. */
export type InputId = string | number;

export const SIGNAL_TYPES = ["pricing", "ad", "launch"] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

/** A point in time, or a calendar day when the input gave no time of day. */
export interface NormalizedTime {
  precision: "instant" | "day";
  /** Milliseconds since the epoch. For a day: the start of that day in the input zone. */
  epochMs: number;
  /** ISO 8601 in UTC. */
  utc: string;
  /** ISO 8601 in the input zone, with its offset. */
  local: string;
  /** Calendar date in the input zone, YYYY-MM-DD. */
  localDate: string;
  /** True when the input had no offset and the wall time happens twice (clock change). */
  ambiguous: boolean;
  /** True when the input had no offset, so the input zone was assumed. */
  zoneAssumed: boolean;
}

/** The input week as a half-open range in the input zone. */
export interface WeekWindow {
  startMs: number;
  endMs: number;
  startDate: string;
  /** Last calendar day inside the week, YYYY-MM-DD. */
  endDate: string;
}

export type TextFlag =
  | "html_comment"
  | "hidden_markup"
  | "invisible_text"
  | "markup"
  | "hidden_characters"
  | "addressed_to_ai";

/** Text after cleaning. The removed fragments are deliberately not part of it. */
export interface CleanText {
  text: string;
  flags: TextFlag[];
}

/** What cleaning returns. `removed` is used only by the output check, to prove nothing leaks. */
export interface CleanResult extends CleanText {
  removed: string[];
}

export type TrustTier =
  | "official"
  | "ad_library"
  | "third_party"
  | "community"
  | "unknown"
  | "paid_or_guest"
  | "anonymous";

export interface Trust {
  tier: TrustTier;
  /** The highest confidence a claim from this source may get. */
  cap: number;
}

interface SignalBase {
  id: InputId;
  competitor: string;
  /** Lower-case letters and digits of the competitor name, used for matching only. */
  competitorKey: string;
  text: CleanText;
  trust: Trust;
}

/** A pricing or launch report: something that happened at a point in time. */
export interface EventSignal extends SignalBase {
  type: "pricing" | "launch";
  source: string;
  at: NormalizedTime;
}

/** An ad seen in an ad library over a range of days. */
export interface AdSignal extends SignalBase {
  type: "ad";
  channel: string;
  firstSeen: string;
  lastSeen: string;
  /** Whole days from first_seen to last_seen. */
  spanDays: number;
  /** Where the ad text came from: the input itself, or a model that read the ad's image. */
  textSource: "input" | "machine_read";
  /** A short statement of the ad's angle, written by a model. null when absent or withheld. */
  angle: string | null;
  /** Ads of one competitor with the same value carry the same angle. An opaque label. */
  angleGroup: string | null;
  url: string | null;
  imageUrl: string | null;
}

export type Signal = EventSignal | AdSignal;

/** One thing to decide about: a single signal, several reports of one event, or the ads of one angle. */
export interface Unit {
  type: SignalType;
  competitor: string;
  competitorKey: string;
  /** Members in input order. */
  members: Signal[];
  /** The best source among the members. */
  trust: Trust;
  /** Any member carried hidden text or text addressed to an AI. */
  tampered: boolean;
}

/** The facts an item carries besides its required fields. Documented in docs/result-format.md. */
export interface ItemFacts {
  angle_id: string;
  competitor: string;
  channel: string;
  angle: string | null;
  ad_text: string;
  text_source: "input" | "machine_read";
  ads_in_angle: number;
  ad_url: string | null;
  ad_image_url: string | null;
  first_seen: string;
  last_seen: string;
  days_running: number;
  /** Every ad of the angle, named for a person: its id, its first words and its link at the source. */
  ads: { id: InputId; words: string; url: string | null }[];
  /** Never supplied: there is no cost data to base one on. */
  expected_cpa: null;
}

/**
 * What the decide step returns for an item. It has no confidence field on purpose:
 * confidence is computed from source trust, so neither a rule nor input text can set it.
 */
export interface ItemDraft {
  sourceIds: InputId[];
  /** 0 to 1. Scales the source's trust cap down. */
  strength: number;
  action: string;
  why: string;
  facts: ItemFacts;
}

/** Why a signal was left out, as a stable code. The pages read it; the result carries the sentence. */
export type SkipCode =
  | "outside_problem"
  | "unknown_type"
  | "malformed"
  | "conflicting_id"
  | "over_limit"
  | "placed_by_other"
  | "no_image"
  | "not_readable"
  | "model_refused"
  | "model_failed"
  | "model_unavailable"
  | "no_recording"
  | "addressed_to_ai"
  | "no_readable_text"
  | "error_page"
  | "hidden_text"
  | "not_running"
  | "not_started"
  | "too_new"
  | "impossible_dates"
  | "already_reported"
  | "known"
  | "left_for_later"
  | "output_check"
  | "unaccounted";

export type Decision =
  | { kind: "item"; draft: ItemDraft }
  | {
      kind: "skip";
      ids: InputId[];
      reason: string;
      code: SkipCode;
      /** For "already_reported" and "known": the date the angle was reported, or first checked. */
      on?: string;
    };

/**
 * One entry of the memory. "reported": an earlier run sent this angle as an item. "known":
 * it had already run eight weeks when its competitor was first checked, and was never sent.
 */
export interface RememberedAngle {
  angle_id: string;
  kind: "reported" | "known";
  /** When the run that added the entry started, ISO 8601 UTC. */
  since: string;
  /** The competitor's name reduced to lower-case letters and digits. */
  competitor: string;
  ad_ids: InputId[];
  /** The text of each ad, reduced to letters and digits. */
  text_keys: string[];
}

/** What an angle looks like in this run, for adding it to the memory or updating its entry. */
export interface AngleSighting {
  angle_id: string;
  competitor: string;
  ad_ids: InputId[];
  text_keys: string[];
}

export interface DecideContext {
  week: WeekWindow | null;
  /** The input's time zone. Dates in the memory are read in it. */
  zone: string;
  /** The day the run started, in the input's zone. No ad can have been seen after it. */
  today: string;
  /**
   * True when a memory was handed in (a live run, a replay, a file run with --memory). Without
   * one, every angle that has run eight weeks is an item: the first-check rule and the limit
   * per competitor are for a run that remembers.
   */
  remembering: boolean;
  memory: RememberedAngle[];
}

export interface DecideOutput {
  /** One decision per unit, in the order of the units. */
  decisions: Decision[];
  /** Remembered angles that this run saw again, each with the entry's kind. */
  seenAgain: (AngleSighting & { kind: RememberedAngle["kind"] })[];
  /** Angles of a competitor seen for the first time that are listed as known, not sent. */
  known: AngleSighting[];
  /** Angles that reached eight weeks but that the per-competitor limit left for a later run. */
  leftForLater: number;
}

export type DecideFn = (units: Unit[], ctx: DecideContext) => DecideOutput;

export interface ResultItem extends ItemFacts {
  id: string;
  source_ids: InputId[];
  confidence: number;
  action: string;
  why: string;
}

export interface SkippedEntry {
  id: InputId;
  reason: string;
}

export interface Result {
  built_for: "daniel";
  items: ResultItem[];
  skipped: SkippedEntry[];
  run: { started_at: string; cost_usd: number; errors: string[] };
}
