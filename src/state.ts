// What a live run keeps between runs, in the state folder: the memory, the latest result
// for the pages, and one line per run in the run log. Only a live run writes here.

import { existsSync } from "node:fs";
import type { CollectedResult } from "./collect/collect.ts";
import { toUtcIso } from "./core/time.ts";
import { readText } from "./files.ts";

export const MEMORY_FILE = "memory.json";
export const RUN_LOG_FILE = "run-log.jsonl";
export const LATEST_RESULT_FILE = "latest-result.json";
/** Beside the latest result: what the pages need to name each left-out ad. See docs/live-run.md. */
export const LATEST_DETAILS_FILE = "latest-details.json";
/** Every item a live run sent, one line each, so the pages can show what was reported earlier. */
export const REPORTED_ITEMS_FILE = "reported-items.jsonl";

/** How a run was started and where its result goes, as the caller stated it. */
export interface RunFacts {
  trigger: "schedule" | "manual";
  run_url: string | null;
  available_at: string | null;
  /** The code that ran, as the caller named it: a commit, or null when not given. */
  code_version: string | null;
}

/** Reads a memory file. A file that does not exist yet is an empty memory, not a problem. */
export function loadMemory(path: string): { memory: unknown; problem: string | null } {
  if (!existsSync(path)) return { memory: [], problem: null };
  const read = readText(path, "memory: the file");
  if (read.problem) return { memory: [], problem: `${read.problem}; the run started with no memory` };
  try {
    return { memory: JSON.parse(read.text), problem: null };
  } catch {
    return { memory: [], problem: "memory: the file is not valid JSON; the run started with no memory" };
  }
}

/** The lines a run adds to the reported items: each item it sent, as it sent it, with when. */
export function reportedLines(result: CollectedResult): string {
  const { started_at } = result.run;
  const { collected_at, source } = result.run.collection;
  return result.items
    .map((item) => `${JSON.stringify({ reported_at: started_at, collected_at, source, item })}\n`)
    .join("");
}

/** The run log line of a run that finished. */
export function logLine(result: CollectedResult, facts: RunFacts, recording: string, output: string): string {
  const { collection, model, memory, health } = result.run;
  const incomplete = health.status === "incomplete";
  return `${JSON.stringify({
    started_at: result.run.started_at,
    mode: "live",
    ...facts,
    // A run that could not check everything and found nothing is not "nothing new". It does not know.
    outcome: result.items.length > 0 ? "new_items" : incomplete ? "incomplete" : "nothing_new",
    summary: incomplete ? `This run could not check everything. ${memory.text}` : memory.text,
    problems: health.problems,
    items: result.items.length,
    skipped: result.skipped.length,
    already_reported: memory.already_reported,
    listed_as_known: memory.listed_as_known,
    left_for_later: memory.left_for_later,
    ads_collected: collection.ads_collected,
    source_requests: collection.requests,
    source_answers: collection.answers,
    model_calls: model.read_calls + model.group_calls,
    cost_usd: result.run.cost_usd,
    error_lines: result.run.errors.length,
    recording,
    result_written_to: output,
  })}\n`;
}

/** The run log line of a run that broke. It must still be visible, so it leaves this line and no result. */
export function failedLogLine(startedAt: Date, facts: RunFacts, kind: string, problem?: string): string {
  return `${JSON.stringify({
    started_at: toUtcIso(startedAt),
    mode: "live",
    ...facts,
    outcome: "failed",
    summary: problem ?? `The run stopped before it could finish (${kind}). No result was written.`,
    problems: problem === undefined ? [] : [problem],
  })}\n`;
}
