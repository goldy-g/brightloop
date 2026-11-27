import { describe, expect, it } from "vitest";
import {
  daysBetween,
  isInWeek,
  isValidZone,
  parseCalendarDate,
  parseTimestamp,
  parseWeek,
} from "../src/core/time.ts";

const ZONE = "Asia/Jerusalem";

function instant(raw: string, zone = ZONE) {
  const parsed = parseTimestamp(raw, zone);
  if (!parsed.ok) throw new Error(`expected ${raw} to parse: ${parsed.reason}`);
  return parsed.value;
}

describe("timestamp formats", () => {
  it("reads the three formats of the sample as the same kind of instant", () => {
    expect(instant("2026-10-23T08:00:00Z").utc).toBe("2026-10-23T08:00:00Z");
    expect(instant("2026-10-24T23:30:00+03:00").utc).toBe("2026-10-24T20:30:00Z");
    expect(instant("2026-10-24 20:30 UTC").utc).toBe("2026-10-24T20:30:00Z");
  });

  it("sees that an offset time and a UTC time are the same minute", () => {
    expect(instant("2026-10-24T23:30:00+03:00").epochMs).toBe(instant("2026-10-24 20:30 UTC").epochMs);
  });

  it("gives local time with the offset that was in force on that day", () => {
    // Israel leaves summer time on Sunday 25 October 2026 at 02:00.
    expect(instant("2026-10-24T20:30:00Z").local).toBe("2026-10-24T23:30:00+03:00");
    expect(instant("2026-10-25T09:10:00+02:00").local).toBe("2026-10-25T09:10:00+02:00");
    expect(instant("2026-10-25T07:10:00Z").local).toBe("2026-10-25T09:10:00+02:00");
  });

  it("accepts small variations: no seconds, fractions, GMT, compact offsets", () => {
    expect(instant("2026-10-23T08:00Z").utc).toBe("2026-10-23T08:00:00Z");
    expect(instant("2026-10-23T08:00:00.250Z").epochMs % 1000).toBe(250);
    expect(instant("2026-10-23 08:00:00 GMT").utc).toBe("2026-10-23T08:00:00Z");
    expect(instant("2026-10-23T11:00:00+0300").utc).toBe("2026-10-23T08:00:00Z");
    expect(instant("2026-10-23T03:30:00-04:30").utc).toBe("2026-10-23T08:00:00Z");
  });

  it("rejects what it cannot read, with a reason, instead of guessing", () => {
    for (const bad of [
      "",
      "yesterday",
      "10/24/2026",
      "24.10.2026 20:30",
      "2026-02-30T10:00:00Z",
      "2026-13-01",
      "2026-10-24T25:00:00Z",
      "2026-10-24T10:00:00+99:00",
      "2026-10-24T10:00:00 PST",
      "1761337800",
    ]) {
      const parsed = parseTimestamp(bad, ZONE);
      expect(parsed.ok, bad).toBe(false);
    }
    expect(parseTimestamp(1761337800, ZONE).ok).toBe(false);
    expect(parseTimestamp(null, ZONE).ok).toBe(false);
  });
});

describe("times without an offset, around a clock change", () => {
  it("reads them in the input zone", () => {
    const t = instant("2026-10-22T12:00:00");
    expect(t.utc).toBe("2026-10-22T09:00:00Z");
    expect(t.zoneAssumed).toBe(true);
    expect(t.ambiguous).toBe(false);
  });

  it("flags the hour that happens twice when the clocks go back", () => {
    // 01:30 on 25 October 2026 happens at +03:00 and again at +02:00.
    const t = instant("2026-10-25T01:30:00");
    expect(t.ambiguous).toBe(true);
    expect(t.utc).toBe("2026-10-24T22:30:00Z"); // the earlier of the two
  });

  it("rejects the hour that does not exist when the clocks go forward", () => {
    // Israel moves to summer time on Friday 27 March 2026: 02:00 becomes 03:00.
    const parsed = parseTimestamp("2026-03-27T02:30:00", ZONE);
    expect(parsed.ok).toBe(false);
    expect(instant("2026-03-27T03:30:00").utc).toBe("2026-03-27T00:30:00Z");
    expect(instant("2026-03-27T01:30:00").utc).toBe("2026-03-26T23:30:00Z");
  });
});

describe("calendar dates", () => {
  it("keeps a date as a date", () => {
    const d = instant("2026-10-25");
    expect(d.precision).toBe("day");
    expect(d.localDate).toBe("2026-10-25");
  });

  it("reduces a timestamp to its date in the input zone, not in UTC", () => {
    // 22:30 UTC on Saturday is already Sunday in Israel.
    expect(parseCalendarDate("2026-10-24T22:30:00Z", ZONE)).toEqual({ ok: true, date: "2026-10-25" });
  });

  it("counts days between dates without being moved by a clock change", () => {
    expect(daysBetween("2026-08-02", "2026-10-19")).toBe(78);
    expect(daysBetween("2026-10-17", "2026-10-19")).toBe(2);
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2); // across the clock change
    expect(daysBetween("2026-10-19", "2026-10-19")).toBe(0);
  });
});

describe("the input week", () => {
  const week = parseWeek("2026-W43", ZONE);
  if (!week) throw new Error("week did not parse");

  it("runs Monday to Sunday in the input zone", () => {
    expect(week.startDate).toBe("2026-10-19");
    expect(week.endDate).toBe("2026-10-25");
  });

  it("is 169 hours long, because the clocks go back inside it", () => {
    expect((week.endMs - week.startMs) / 3_600_000).toBe(169);
  });

  it("places times near the edges by local time, not UTC", () => {
    // Monday 00:00 local is still Sunday in UTC (+03:00).
    expect(isInWeek(instant("2026-10-18T21:00:00Z"), week)).toBe(true);
    expect(isInWeek(instant("2026-10-18T20:59:00Z"), week)).toBe(false);
    // Sunday 23:59 local is +02:00 after the change.
    expect(isInWeek(instant("2026-10-25T21:59:00Z"), week)).toBe(true);
    expect(isInWeek(instant("2026-10-25T22:00:00Z"), week)).toBe(false);
  });

  it("does not accept a week that is not a week", () => {
    expect(parseWeek("2026-W54", ZONE)).toBeNull();
    expect(parseWeek("2026-43", ZONE)).toBeNull();
    expect(parseWeek(43, ZONE)).toBeNull();
  });
});

describe("zones", () => {
  it("accepts IANA zones only", () => {
    expect(isValidZone("Asia/Jerusalem")).toBe(true);
    expect(isValidZone("Mars/Olympus")).toBe(false);
    expect(isValidZone("")).toBe(false);
    expect(isValidZone(3)).toBe(false);
  });
});
