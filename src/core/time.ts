// Timestamps, dates and the input week. All zone and calendar math goes through Luxon and
// the IANA time zone database: nothing here adds or subtracts fixed hours for a zone.

import { DateTime, IANAZone } from "luxon";
import type { NormalizedTime, WeekWindow } from "./types.ts";

type TimeResult = { ok: true; value: NormalizedTime } | { ok: false; reason: string };

const DAY_MS = 86_400_000;

export function isValidZone(zone: unknown): zone is string {
  return typeof zone === "string" && zone.length > 0 && IANAZone.isValidZone(zone);
}

// Supported shapes:
//   2026-10-23T08:00:00Z              ISO 8601, UTC
//   2026-10-24T23:30:00+03:00         ISO 8601 with an offset
//   2026-10-24 20:30 UTC              date, time, zone word
//   2026-10-24T20:30                  no offset: read in the input zone
//   2026-10-24                        a calendar day
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s?(Z|UTC|GMT|[+-]\d{2}(?::?\d{2})?)?)?$/i;

/**
 * Reads one timestamp. `zone` must be a valid IANA zone; it is used when the
 * input has no offset, and to express the result in local time.
 */
export function parseTimestamp(raw: unknown, zone: string): TimeResult {
  if (typeof raw !== "string") return fail("is not a string");
  const m = TIMESTAMP.exec(raw.trim());
  if (!m) return fail("is not in a supported timestamp format");

  const [, y, mo, d, h, mi, s, frac, designator] = m;
  const hasTime = h !== undefined;
  const parts = {
    year: Number(y),
    month: Number(mo),
    day: Number(d),
    hour: hasTime ? Number(h) : 0,
    minute: hasTime ? Number(mi) : 0,
    second: s === undefined ? 0 : Number(s),
    millisecond: frac === undefined ? 0 : Math.floor(Number(`0.${frac}`) * 1000),
  };

  // The wall-clock reading, placed on the UTC line. Luxon rejects impossible dates here.
  const wall = DateTime.fromObject(parts, { zone: "utc" });
  if (!wall.isValid) return fail("is not a real date or time");
  const wallMs = wall.toMillis();

  if (!hasTime) {
    const startOfDay = DateTime.fromObject(
      { year: parts.year, month: parts.month, day: parts.day },
      { zone },
    ).startOf("day");
    if (!startOfDay.isValid) return fail("is not a real date");
    return ok(startOfDay.toMillis(), zone, { precision: "day", ambiguous: false, zoneAssumed: true });
  }

  if (designator !== undefined) {
    const offsetMinutes = readOffset(designator);
    if (offsetMinutes === null) return fail("has an offset that does not exist");
    return ok(wallMs - offsetMinutes * 60_000, zone, {
      precision: "instant",
      ambiguous: false,
      zoneAssumed: false,
    });
  }

  // No offset given: find the instants whose local reading in `zone` is this wall time.
  // On a clock change there can be none (the hour that is skipped) or two (the hour that repeats).
  const tz = IANAZone.create(zone);
  const offsets = new Set([tz.offset(wallMs - DAY_MS), tz.offset(wallMs), tz.offset(wallMs + DAY_MS)]);
  const instants = [...offsets]
    .map((offset) => wallMs - offset * 60_000)
    .filter((t) => tz.offset(t) * 60_000 === wallMs - t)
    .sort((a, b) => a - b);

  const first = instants[0];
  if (first === undefined) return fail("is a local time that does not exist (clock change)");
  return ok(first, zone, {
    precision: "instant",
    ambiguous: instants.length > 1,
    zoneAssumed: true,
  });
}

/** Reads a calendar date. A full timestamp is accepted and reduced to its date in `zone`. */
export function parseCalendarDate(
  raw: unknown,
  zone: string,
): { ok: true; date: string } | { ok: false; reason: string } {
  const parsed = parseTimestamp(raw, zone);
  if (!parsed.ok) return parsed;
  return { ok: true, date: parsed.value.localDate };
}

/** Whole days from one calendar date to another. Dates have no zone, so no clock change applies. */
export function daysBetween(fromDate: string, toDate: string): number {
  const from = DateTime.fromISO(fromDate, { zone: "utc" });
  const to = DateTime.fromISO(toDate, { zone: "utc" });
  return Math.round(to.diff(from, "days").days);
}

/** Reads an ISO week such as 2026-W43 as Monday 00:00 to the next Monday 00:00 in `zone`. */
export function parseWeek(raw: unknown, zone: string): WeekWindow | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{4})-W(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const start = DateTime.fromObject(
    { weekYear: Number(m[1]), weekNumber: Number(m[2]), weekday: 1 },
    { zone },
  );
  if (!start.isValid) return null;
  // Calendar math, not 7 x 24 hours: a week with a clock change is 167 or 169 hours long.
  const end = start.plus({ weeks: 1 });
  return {
    startMs: start.toMillis(),
    endMs: end.toMillis(),
    startDate: start.toISODate() ?? "",
    endDate: end.minus({ days: 1 }).toISODate() ?? "",
  };
}

export function isInWeek(time: NormalizedTime, week: WeekWindow): boolean {
  if (time.precision === "day") {
    return time.localDate >= week.startDate && time.localDate <= week.endDate;
  }
  return time.epochMs >= week.startMs && time.epochMs < week.endMs;
}

export function dateRangeTouchesWeek(firstDate: string, lastDate: string, week: WeekWindow): boolean {
  return firstDate <= week.endDate && lastDate >= week.startDate;
}

/** A Date as ISO 8601 in UTC, to the second. */
export function toUtcIso(date: Date): string {
  return `${date.toISOString().slice(0, 19)}Z`;
}

function readOffset(designator: string): number | null {
  if (/^(z|utc|gmt)$/i.test(designator)) return 0;
  const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(designator);
  if (!m) return null;
  const hours = Number(m[2]);
  const minutes = m[3] === undefined ? 0 : Number(m[3]);
  if (minutes > 59 || hours * 60 + minutes > 14 * 60) return null;
  return (m[1] === "-" ? -1 : 1) * (hours * 60 + minutes);
}

function ok(
  epochMs: number,
  zone: string,
  meta: Pick<NormalizedTime, "precision" | "ambiguous" | "zoneAssumed">,
): TimeResult {
  const local = DateTime.fromMillis(epochMs, { zone });
  const utc = DateTime.fromMillis(epochMs, { zone: "utc" });
  const localIso = local.toISO({ suppressMilliseconds: true });
  const utcIso = utc.toISO({ suppressMilliseconds: true });
  const localDate = local.toISODate();
  if (!localIso || !utcIso || !localDate) return fail("is outside the supported range");
  return { ok: true, value: { ...meta, epochMs, utc: utcIso, local: localIso, localDate } };
}

function fail(reason: string): TimeResult {
  return { ok: false, reason };
}

/** The calendar date of an ISO 8601 instant, in `zone`. */
export function dateInZone(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone: "utc" }).setZone(zone).toISODate() ?? iso.slice(0, 10);
}

/** A calendar date `days` after another. */
export function addDays(date: string, days: number): string {
  return DateTime.fromISO(date, { zone: "utc" }).plus({ days }).toISODate() ?? date;
}

// The locale is fixed, so the words do not depend on the machine the run is on.
const plain = (date: string) => DateTime.fromISO(date, { zone: "utc" }).setLocale("en-GB");

/** A calendar date as a person writes it: "2 August 2026". */
export function plainDate(date: string): string {
  const d = plain(date);
  return d.isValid ? d.toFormat("d LLLL yyyy") : date;
}

/** Two calendar dates as a person writes them: "17 to 19 October 2026", "2 August to 19 October 2026". */
export function plainRange(from: string, to: string): string {
  const a = plain(from);
  const b = plain(to);
  if (!a.isValid || !b.isValid) return `${from} to ${to}`;
  if (from === to) return plainDate(from);
  if (a.year !== b.year) return `${plainDate(from)} to ${plainDate(to)}`;
  if (a.month !== b.month) return `${a.toFormat("d LLLL")} to ${plainDate(to)}`;
  return `${a.toFormat("d")} to ${plainDate(to)}`;
}
