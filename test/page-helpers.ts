// Shared by the tests of the pages.

import type { PageItem, PageLogLine, PageResult } from "../src/site/view.ts";

/** The words a person reads on a page: tags removed, entities decoded, spaces collapsed. */
export const textOf = (html: string) =>
  html
    .replace(/<script[^>]*><\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ");

export const ROOT = { root: "" };
type Collection = NonNullable<PageResult["run"]["collection"]>;

/** A result as a live run leaves it, with the parts a test cares about set by name. */
export function result(
  over: {
    items?: PageItem[];
    skipped?: PageResult["skipped"];
    errors?: string[];
    summary?: string;
    health?: PageResult["run"]["health"];
    asked?: Collection["asked"];
    mode?: Collection["mode"];
    started_at?: string;
    collection_note?: string;
    model_note?: string;
  } = {},
): PageResult {
  const at = over.started_at ?? "2026-11-26T12:34:08Z";
  return {
    items: over.items ?? [],
    skipped: over.skipped ?? [],
    run: {
      started_at: at,
      errors: over.errors ?? [],
      memory: over.summary === undefined ? undefined : { text: over.summary },
      health: over.health ?? { status: "ok", problems: [] },
      collection: {
        mode: over.mode ?? "live",
        collected_at: at,
        note: over.collection_note ?? "",
        asked: over.asked ?? [],
      },
      model: over.model_note === undefined ? undefined : { note: over.model_note },
    },
  };
}
export const item = (over: Partial<PageItem> = {}): PageItem => ({
  source_ids: ["CR1", "CR2"],
  confidence: 0.48,
  action: "Write the brief for this angle.",
  why: "Lovable has run this angle for 78 days.",
  competitor: "Lovable",
  channel: "google",
  angle: "Build an app without code.",
  ad_text: "Build an app in a weekend",
  text_source: "machine_read",
  ads_in_angle: 2,
  ad_url: "https://adstransparency.google.com/advertiser/AR1/creative/CR1?region=anywhere",
  ad_image_url: "https://tpc.googlesyndication.com/archive/simgad/123",
  first_seen: "2026-08-02",
  last_seen: "2026-10-19",
  days_running: 78,
  ...over,
});
export const logLine = (over: Partial<PageLogLine> = {}): PageLogLine => ({
  started_at: "2026-11-26T12:34:08Z",
  trigger: "schedule",
  outcome: "new_items",
  summary: "1 new angle in this run.",
  items: 1,
  cost_usd: 0.0211,
  problems: [],
  available_at: "https://example.test/site/",
  run_url: "https://example.test/runs/1",
  recording: "recordings/x.json",
  ...over,
});
