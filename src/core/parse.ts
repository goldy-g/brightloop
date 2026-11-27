// Step two: validate and normalize every signal the scan found. Never throws. No free text
// from the input is copied into a reason or an error: they name fields and ids only.

import { describeId } from "./ids.ts";
import type { IdScan } from "./scan.ts";
import { readSignal } from "./signal.ts";
import { isValidZone, parseWeek } from "./time.ts";
import type { Signal, SkipCode, SkippedEntry, WeekWindow } from "./types.ts";
import { isObject, stableJson } from "./util.ts";
import { bannedPatterns } from "./wording.ts";

/** One run handles at most this many signals. The rest are skipped with that reason. */
export const MAX_SIGNALS = 5_000;

export interface ParsedInput {
  zone: string;
  week: WeekWindow | null;
  signals: Signal[];
  /** Signals that could not be used, each with a reason. */
  rejected: (SkippedEntry & { code: SkipCode })[];
  /** Hidden or instruction-like fragments removed from any signal. Must never reach the output. */
  removedFragments: string[];
  /** Words the brand bans in anything the app writes. Used for checking only, never echoed. */
  bannedWords: string[];
  errors: string[];
}

export function parseSignals(scan: IdScan): ParsedInput {
  const out: ParsedInput = {
    zone: "UTC",
    week: null,
    signals: [],
    rejected: [],
    removedFragments: [],
    bannedWords: [],
    errors: [],
  };
  if (scan.root === null) return out;

  if (isValidZone(scan.root.timezone)) {
    out.zone = scan.root.timezone;
  } else {
    out.errors.push(
      "input: `timezone` is missing or is not a known time zone; UTC was used for times without an offset",
    );
  }
  out.bannedWords = readBannedWords(scan.root.brand);
  const { zone } = out;
  out.week = parseWeek(scan.root.week, zone);
  if (out.week === null) {
    out.errors.push(
      "input: `week` is missing or is not an ISO week such as 2026-W43; week checks were not applied",
    );
  }

  const banned = bannedPatterns(out.bannedWords);
  let unread = 0;
  let overLimit = false;
  for (const { id, rows } of scan.entries.values()) {
    const label = `signal ${describeId(id)}`;
    if (rows.length > 1) {
      const first = stableJson(rows[0]);
      if (rows.some((row) => stableJson(row) !== first)) {
        out.rejected.push({
          id,
          reason: `This id appears ${rows.length} times in the input with different content, so it cannot be traced to one signal.`,
          code: "conflicting_id",
        });
        out.errors.push(`${label}: id appears ${rows.length} times with different content; skipped`);
        continue;
      }
      out.errors.push(`${label}: id appears ${rows.length} times with identical content; used once`);
    }

    if (out.signals.length >= MAX_SIGNALS) {
      overLimit = true;
      out.rejected.push({
        id,
        reason: `The input has more signals than one run handles (${MAX_SIGNALS}). This one was not processed.`,
        code: "over_limit",
      });
      continue;
    }

    const read = readSignal(id, rows[0] ?? {}, zone, banned);
    out.removedFragments.push(...read.removed);
    if (read.ok) {
      out.signals.push(read.signal);
      for (const error of read.errors) out.errors.push(`${label}: ${error}`);
    } else {
      out.rejected.push({ id, reason: read.reason, code: read.code });
      // An ad whose text could not be read is counted, not listed line by line.
      if (read.error === null) unread++;
      else out.errors.push(`${label}: ${read.error}`);
    }
  }
  if (unread > 0) {
    out.errors.push(
      `ads: ${unread} ad(s) had no text that could be read; each is in skipped with its reason`,
    );
  }
  if (overLimit) {
    out.errors.push(`input: more than ${MAX_SIGNALS} usable signals; the rest were skipped`);
  }
  return out;
}

function readBannedWords(brand: unknown): string[] {
  if (!isObject(brand) || !Array.isArray(brand.banned_words)) return [];
  const words: string[] = [];
  for (const word of brand.banned_words.slice(0, 200)) {
    if (typeof word === "string" && word.trim().length > 0 && word.length <= 80) words.push(word.trim());
  }
  return words;
}
