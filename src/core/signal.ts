// Reads one raw signal into a typed one, or says why it cannot be used. A signal's kind
// comes from its `type` field, never from its id.

import { cleanText } from "./hygiene.ts";
import { daysBetween, parseCalendarDate, parseTimestamp } from "./time.ts";
import { classifySource, nameKey, trustOf } from "./trust.ts";
import {
  type CleanText,
  type InputId,
  SIGNAL_TYPES,
  type Signal,
  type SignalType,
  type SkipCode,
} from "./types.ts";
import type { Json } from "./util.ts";

// The ad source's own pages and image host. Kept here so the engine imports nothing from outside src/core.
const AD_PAGE = "https://adstransparency.google.com/";
export const AD_IMAGE_URL = /^https:\/\/tpc\.googlesyndication\.com\/archive\/simgad\/\d+$/;

import { makesResultClaim, usesBanned } from "./wording.ts";

export const MAX_FIELD_CHARS = 10_000;
const MAX_ANGLE_CHARS = 300;
const ANGLE_GROUP = /^[A-Za-z0-9_.:-]{1,60}$/;
const AD_URL = /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9/._~%?&=+-]*$/i;

/**
 * Why an ad has no text, set by the step that tried to read the ad's image. Each code maps to
 * a fixed reason. The code comes from the input, so nothing else from it is repeated.
 */
export const TEXT_UNAVAILABLE = {
  no_image: "The source gives this ad with no image to read, so its words are not known.",
  not_readable: "The model found no words it could read in this ad's image.",
  model_refused: "The model declined to read this ad's image, so its words are not known.",
  model_failed: "The model could not read this ad's image this time, so its words are not known.",
  model_unavailable: "No model was available to read this ad's image, so its words are not known.",
  no_recording:
    "The recording holds no model answer for this ad's image, so its words are not known. Nothing was filled in.",
} as const;
export type TextUnavailable = keyof typeof TEXT_UNAVAILABLE;

export type ReadResult =
  | { ok: true; signal: Signal; removed: string[]; errors: string[] }
  | { ok: false; reason: string; code: SkipCode; error: string | null; removed: string[] };

/** What the readers share: the raw signal, and what was found wrong or removed so far. */
interface Draft {
  raw: Json;
  zone: string;
  problems: string[];
  removed: string[];
}

export function readSignal(id: InputId, raw: Json, zone: string, banned: RegExp[]): ReadResult {
  const draft: Draft = { raw, zone, problems: [], removed: [] };
  const type = raw.type;
  if (typeof type !== "string" || !(SIGNAL_TYPES as readonly string[]).includes(type)) {
    return reject(
      draft,
      "unknown_type",
      "Its type is missing or is not one of pricing, ad, launch.",
      "type is missing or is not one of pricing, ad, launch; skipped",
    );
  }
  const kind = type as SignalType;
  const competitor = plainField(draft, "competitor");
  const base = { id, competitor, competitorKey: nameKey(competitor) };

  if (kind === "ad") {
    const early = adWithoutUsableText(draft);
    if (early) return early;
  }

  const rawText = stringField(draft, "text");
  const cleaned = cleanText(rawText ?? "");
  draft.removed.push(...cleaned.removed);
  // The signal keeps the clean text and its flags. The removed fragments do not travel with it.
  const text: CleanText = { text: cleaned.text, flags: cleaned.flags };
  if (rawText !== null && text.text.length === 0) {
    return text.flags.includes("addressed_to_ai")
      ? reject(
          draft,
          "addressed_to_ai",
          "Its text is addressed to AI systems and does not report an event. It was treated as data and not followed.",
          "text is addressed to AI systems; treated as data, not followed; skipped",
        )
      : reject(
          draft,
          "no_readable_text",
          "Nothing readable was left in its text after hidden content was removed.",
          "no readable text after hidden content was removed; skipped",
        );
  }

  const errors: string[] = [];
  let signal: Signal | null = null;
  if (kind === "ad") {
    // The source sometimes gives an image of an error page as an ad, and a model reads it faithfully.
    if (rawText !== null && isErrorPageText(text.text)) {
      return reject(
        draft,
        "error_page",
        "The source gave an image of an error page in place of this ad, so there is nothing to use.",
        "the ad's text is an error page, not an ad; skipped",
      );
    }
    const channel = plainField(draft, "channel");
    const first = dateField(draft, "first_seen");
    const last = dateField(draft, "last_seen");
    if (first !== null && last !== null && last < first)
      draft.problems.push("last_seen is before first_seen");
    if (draft.problems.length === 0 && first !== null && last !== null) {
      signal = {
        ...base,
        type: "ad",
        text,
        trust: trustOf("ad_library"),
        channel,
        firstSeen: first,
        lastSeen: last,
        spanDays: daysBetween(first, last),
        textSource: raw.text_source === "machine_read" ? "machine_read" : "input",
        angle: readAngle(draft, banned, errors),
        angleGroup:
          typeof raw.angle_group === "string" && ANGLE_GROUP.test(raw.angle_group) ? raw.angle_group : null,
        url: readAdLink(raw.url),
        imageUrl: readImageLink(raw.image_url),
      };
    }
  } else {
    const source = plainField(draft, "source");
    const ts = Object.hasOwn(raw, "ts") ? parseTimestamp(raw.ts, zone) : null;
    if (ts === null) draft.problems.push("ts is missing");
    else if (!ts.ok) draft.problems.push(`ts ${ts.reason}`);
    if (draft.problems.length === 0 && ts?.ok) {
      signal = {
        ...base,
        type: kind,
        text,
        trust: classifySource(source, base.competitorKey),
        source,
        at: ts.value,
      };
    }
  }

  if (signal === null) {
    const detail = draft.problems.join("; ");
    return reject(
      draft,
      "malformed",
      `It is not a usable ${kind} signal: ${detail}.`,
      `malformed ${kind} signal (${detail}); skipped`,
    );
  }
  return { ok: true, signal, removed: draft.removed, errors };
}

/** The cases in which an ad is rejected before its text is looked at. */
function adWithoutUsableText(draft: Draft): ReadResult | null {
  const { raw } = draft;
  // Set by the collector when the ad's advertiser is not on the competitor's own list.
  if (raw.placed_by_other === true) {
    return reject(
      draft,
      "placed_by_other",
      "Placed by another company, not the competitor's own, so it does not show what the competitor runs.",
      "ad was placed by another advertiser, not by the competitor's own company; skipped",
    );
  }
  const hasText = typeof raw.text === "string" && raw.text.trim().length > 0;
  const code = raw.text_unavailable;
  if (!hasText && typeof code === "string" && Object.hasOwn(TEXT_UNAVAILABLE, code)) {
    return reject(draft, code as TextUnavailable, TEXT_UNAVAILABLE[code as TextUnavailable], null);
  }
  // A model that read the ad's image said the image speaks to an AI. None of its text is used.
  if (raw.flagged_addressed_to_ai === true) {
    if (hasText) draft.removed.push(String(raw.text).slice(0, MAX_FIELD_CHARS).replace(/\s+/g, " ").trim());
    return reject(
      draft,
      "addressed_to_ai",
      "The model that read this ad's image found text addressed to AI systems in it. It was treated as data and not followed.",
      "ad image carries text addressed to AI systems; treated as data, not followed; skipped",
    );
  }
  return null;
}

function reject(draft: Draft, code: SkipCode, reason: string, error: string | null): ReadResult {
  return { ok: false, reason, code, error, removed: draft.removed };
}

// An error page is short, and it names an error code together with an error word, or uses
// the page's own stock phrases.
const ERROR_PAGE_PHRASE =
  /that[’']s an error|that[’']s all we know|there was an error\.?\s*\|?\s*please try again later/i;
const ERROR_CODE = /\b(?:400|403|404|500|502|503|504)\b/;
const ERROR_WORD = /\b(?:error|not found|bad gateway|service unavailable|forbidden)\b/i;

/** True when a text is what an error page says, not what an ad says. */
export function isErrorPageText(text: string): boolean {
  if (text.length > 300) return false;
  return (
    ERROR_PAGE_PHRASE.test(text) || (ERROR_CODE.test(text) && ERROR_WORD.test(text) && text.length < 120)
  );
}

/**
 * A link to the ad at its source, or nothing. Only the ad source's own pages are kept: an
 * item's link is evidence a person opens, so a link to anywhere else is dropped, not shown.
 */
export function readAdLink(value: unknown): string | null {
  const link = readLink(value);
  return link?.startsWith(AD_PAGE) ? link : null;
}

/** An image of the ad, from the ad source's image host only. */
export function readImageLink(value: unknown): string | null {
  return typeof value === "string" && AD_IMAGE_URL.test(value) ? value : null;
}

/** A plain https link, or nothing. Anything else in the field is dropped, not repaired. */
function readLink(value: unknown): string | null {
  return typeof value === "string" && value.length <= 500 && AD_URL.test(value) ? value : null;
}

// The angle statement is written by a model and reaches the marketer, so it is checked like
// any text that could carry something it should not. A statement that fails is withheld, with
// a line in the errors. The ad itself is still used.
function readAngle(draft: Draft, banned: RegExp[], errors: string[]): string | null {
  const value = draft.raw.angle;
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const withheld = (why: string) => {
    errors.push(`its angle statement ${why} and was withheld`);
    return null;
  };
  if (value.length > MAX_ANGLE_CHARS) return withheld("was too long");
  const clean = cleanText(value);
  draft.removed.push(...clean.removed);
  if (clean.flags.length > 0 || clean.text.length === 0) {
    return withheld("carried hidden or instruction-like content");
  }
  if (usesBanned(clean.text, banned)) return withheld("used a word the brand bans");
  if (makesResultClaim(clean.text)) return withheld("made a claim about results or cost");
  return clean.text;
}

function stringField(draft: Draft, name: string): string | null {
  const value = draft.raw[name];
  const problem = !Object.hasOwn(draft.raw, name)
    ? "is missing"
    : typeof value !== "string"
      ? "is not text"
      : value.trim().length === 0
        ? "is empty"
        : value.length > MAX_FIELD_CHARS
          ? `is longer than ${MAX_FIELD_CHARS} characters`
          : null;
  if (problem === null) return value as string;
  draft.problems.push(`${name} ${problem}`);
  return null;
}

// Short labeling fields must be plain text. Anything hidden or steering in them is a defect.
function plainField(draft: Draft, name: string): string {
  const value = stringField(draft, name);
  if (value === null) return "";
  const clean = cleanText(value);
  draft.removed.push(...clean.removed);
  if (clean.flags.length > 0 || clean.text.length === 0) {
    draft.problems.push(`${name} carries hidden or instruction-like content`);
    return "";
  }
  return clean.text;
}

function dateField(draft: Draft, name: string): string | null {
  if (!Object.hasOwn(draft.raw, name)) {
    draft.problems.push(`${name} is missing`);
    return null;
  }
  const parsed = parseCalendarDate(draft.raw[name], draft.zone);
  if (!parsed.ok) {
    draft.problems.push(`${name} ${parsed.reason}`);
    return null;
  }
  return parsed.date;
}
