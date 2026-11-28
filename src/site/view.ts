// Reads the two files a live run leaves for the pages. Both are checked against a schema
// before anything is rendered: a page must still build, and say what is wrong, when a file
// is old or damaged.

import { z } from "zod";

const text = (max = 5_000) => z.string().transform((s) => s.slice(0, max));
const ISO_TIME = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const id = z.union([z.string(), z.number()]);

const Item = z.object({
  source_ids: z.array(id),
  confidence: z.number(),
  action: text(),
  why: text(),
  competitor: text(200),
  channel: text(200),
  angle: text(400).nullable(),
  ad_text: text(),
  text_source: z.enum(["input", "machine_read"]),
  ads_in_angle: z.number(),
  ad_url: z.string().nullable(),
  ad_image_url: z.string().nullable(),
  first_seen: text(20),
  last_seen: text(20),
  days_running: z.number(),
  ads: z.array(z.object({ id, words: text(300).nullable(), url: z.string().nullable() })).optional(),
});

const Asked = z.object({
  competitor: text(100),
  landing_domain: text(100),
  ads: z.number().nullable(),
  source_reports_between: z.tuple([z.number(), z.number()]).nullable(),
  placed_by_other_advertisers: z.number(),
});

/** A result file, as far as the pages read it. The blocks a file run does not write are optional. */
const ResultFile = z.object({
  built_for: text(40).optional(),
  items: z.array(Item),
  skipped: z.array(z.object({ id, reason: text() })),
  run: z.object({
    started_at: ISO_TIME,
    errors: z.array(text()),
    memory: z
      .object({
        text: text(),
        already_reported: z.number().optional(),
        already_known: z.number().optional(),
        listed_as_known: z.number().optional(),
        left_for_later: z.number().optional(),
      })
      .optional(),
    health: z.object({ status: z.enum(["ok", "incomplete"]), problems: z.array(text()) }).optional(),
    collection: z
      .object({
        mode: z.enum(["live", "replay"]),
        source: text(100).optional(),
        collected_at: ISO_TIME,
        note: text(),
        asked: z.array(Asked),
      })
      .optional(),
    model: z.object({ note: text() }).optional(),
  }),
});
export type PageResult = z.infer<typeof ResultFile>;
export type PageItem = z.infer<typeof Item>;

/** One line of the run log. Only the start time is required. A trigger or an outcome it does not know is shown as not recorded. */
const LogLine = z.object({
  started_at: ISO_TIME,
  trigger: z.enum(["schedule", "manual"]).optional().catch(undefined),
  outcome: z.enum(["new_items", "nothing_new", "incomplete", "failed"]).optional().catch(undefined),
  summary: text(1_000).default(""),
  problems: z.array(text(500)).default([]),
  items: z.number().optional(),
  cost_usd: z.number().optional(),
  available_at: text(500).nullable().optional(),
  run_url: text(500).nullable().optional(),
  recording: text(300).optional(),
});
export type PageLogLine = z.infer<typeof LogLine>;

/** One item a live run sent, as it sent it. */
const Reported = z.object({
  reported_at: ISO_TIME,
  collected_at: ISO_TIME,
  source: text(100).optional(),
  item: Item,
});
export type PageReported = z.infer<typeof Reported>;

/** Reads the items sent by earlier runs: one JSON object per line, newest first. A line that cannot be read is left out. */
export function readReported(text: string): PageReported[] {
  const lines: PageReported[] = [];
  for (const raw of text.split("\n")) {
    if (raw.trim().length === 0) continue;
    try {
      const line = Reported.safeParse(JSON.parse(raw));
      if (line.success) lines.push(line.data);
    } catch {
      // Not JSON: left out.
    }
  }
  return lines.reverse();
}

/** Reads a result file's content. Returns null when it is not a result the pages can show. */
export function readResult(raw: unknown): PageResult | null {
  return ResultFile.safeParse(raw).data ?? null;
}

/** Reads the run log: one JSON object per line, newest first. A line that cannot be read is left out. */
export function readLog(text: string): PageLogLine[] {
  const lines: PageLogLine[] = [];
  for (const raw of text.split("\n")) {
    if (raw.trim().length === 0) continue;
    try {
      const line = LogLine.safeParse(JSON.parse(raw));
      if (line.success) lines.push(line.data);
    } catch {
      // Not JSON: left out.
    }
  }
  return lines.sort((a, b) => (a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : 0));
}

const day = text(20).nullable();

/** The side file a live run writes beside the result, so that the pages can name each left-out ad. */
const Details = z.object({
  format: z.literal(1),
  started_at: ISO_TIME,
  ads: z.array(
    z.object({
      id,
      competitor: text(200).nullable(),
      words: text(300).nullable(),
      url: z.string().nullable(),
      first_seen: day,
      last_seen: day,
      group: text(100).nullable(),
    }),
  ),
  groups: z.array(
    z.object({
      group: text(100),
      competitor: text(200),
      angle: text(400).nullable(),
      ids: z.array(id),
      first_seen: day,
      last_seen: day,
      days: z.number().nullable(),
      outcome: text(40),
      on: day,
    }),
  ),
  skipped: z.array(z.object({ id, code: text(40), group: text(100).nullable() })),
});
export type PageDetails = z.infer<typeof Details>;

/**
 * Reads the side file, and keeps it only when it belongs to the result shown: the same run,
 * and the same left-out ids in the same order. Otherwise the page falls back to the reasons.
 */
export function readDetails(raw: unknown, result: PageResult | null): PageDetails | null {
  const details = Details.safeParse(raw).data;
  if (!details || !result || details.started_at !== result.run.started_at) return null;
  const same =
    details.skipped.length === result.skipped.length &&
    details.skipped.every((entry, i) => String(entry.id) === String(result.skipped[i]?.id));
  return same ? details : null;
}
