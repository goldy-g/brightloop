// The two commands that run on collected data. The live run collects from the source, has the
// model read and group the ads, records every answer and keeps the state. The replay runs on
// a recording, sends nothing and changes no state.

import { join } from "node:path";
import type { Args, Io } from "./cli.ts";
import { type CollectionRun, collectAndRun } from "./collect/collect.ts";
import { SOURCE_NAME } from "./collect/google.ts";
import { CLIENT_NAME, liveTransport, replayTransport } from "./collect/transport.ts";
import { emptyResult, serializeResult } from "./core/engine.ts";
import { readMemory } from "./core/memory.ts";
import type { RememberedAngle } from "./core/types.ts";
import { errorName } from "./core/util.ts";
import { readText, writeJson, writeText } from "./files.ts";
import { MODEL_ID } from "./model/prompts.ts";
import { recordingModel, replayModel } from "./model/recorded.ts";
import {
  type RecordedModelCall,
  type RecordedRequest,
  type RecordingFile,
  readRecording,
} from "./recording.ts";
import {
  failedLogLine,
  LATEST_DETAILS_FILE,
  LATEST_RESULT_FILE,
  loadMemory,
  logLine,
  MEMORY_FILE,
  REPORTED_ITEMS_FILE,
  RUN_LOG_FILE,
  type RunFacts,
  reportedLines,
} from "./state.ts";

/** Pause between two live requests. Slow on purpose. */
const LIVE_DELAY_MS = 5_000;
const LIVE_TIMEOUT_MS = 30_000;

export async function liveRun(args: Args, io: Io): Promise<number> {
  const startedAt = io.now();
  const output = args.values["--output"] as string;
  const state = args.values["--state"] ?? "state";
  const facts: RunFacts = {
    // "schedule" only when the caller says so. The run's own page, when given, lets anyone check it.
    trigger: args.values["--trigger"] === "schedule" ? "schedule" : "manual",
    run_url: args.values["--run-url"] ?? null,
    available_at: args.values["--available-at"] ?? null,
    code_version: args.values["--code-version"] ?? null,
  };
  const save = (path: string, text: string, how?: "append") => writeText(path, text, io.err, how);

  try {
    const before = loadMemory(join(state, MEMORY_FILE));
    // A memory that cannot be read in full would make this run a first check, and send again
    // what was sent before. So the run stops before collecting, and the memory is left as it is.
    const damaged = before.problem ?? readMemory(before.memory).errors[0];
    if (damaged !== undefined) {
      const problem = `The memory could not be read in full (${damaged}), so this run could not tell new angles from old ones. Nothing was collected, and the memory was left as it was.`;
      save(join(state, RUN_LOG_FILE), failedLogLine(startedAt, facts, "memory", problem), "append");
      io.err(problem);
      return 1;
    }
    const entries: RecordedRequest[] = [];
    const modelCalls: RecordedModelCall[] = [];
    const run = await collectAndRun({
      model: recordingModel(await io.liveModel(), modelCalls, io.now),
      transport: liveTransport({
        entries,
        delayMs: LIVE_DELAY_MS,
        timeoutMs: LIVE_TIMEOUT_MS,
        fetch: io.fetch,
        sleep: io.sleep,
        now: io.now,
      }),
      mode: "live",
      now: startedAt,
      collectedAt: startedAt,
      memory: before.memory,
    });

    const collectedAt = run.result.run.collection.collected_at;
    const recording: RecordingFile = {
      format: 1,
      source: SOURCE_NAME,
      collected_at: collectedAt,
      client: CLIENT_NAME,
      code_version: facts.code_version,
      note: "Answers from a live run of this app, stored exactly as received: the source's answers in `entries`, the model's answers in `model_calls`, and the memory the run started with in `memory_before`. Requests to the source carried no login, no key and no cookie. No credential is stored in this file.",
      entries,
      model_calls: modelCalls,
      memory_before: Array.isArray(before.memory) ? before.memory : [],
    };
    const folder = args.values["--recordings"] ?? "recordings";
    const file = join(folder, `google-ads-transparency-${collectedAt.replaceAll(":", "-")}.json`);
    // A run that could not check everything keeps only the angles it actually sent: what it would
    // list as known rests on a check that was not complete. The memory is written last, so a
    // failed write before it never leaves angles remembered that nothing showed.
    const remembered =
      run.result.run.health.status === "ok" ? run.memory : keepSentOnly(run.memory, before.memory);
    // The latest result is for the pages. A run that breaks never gets here, so they keep the last good one.
    const saved =
      writeJson(file, recording, io.err) &&
      save(join(state, LATEST_RESULT_FILE), serializeResult(run.result)) &&
      writeJson(join(state, LATEST_DETAILS_FILE), run.details, io.err) &&
      save(join(state, RUN_LOG_FILE), logLine(run.result, facts, file, output), "append") &&
      (run.result.items.length === 0 ||
        save(join(state, REPORTED_ITEMS_FILE), reportedLines(run.result), "append")) &&
      writeJson(join(state, MEMORY_FILE), remembered, io.err);
    if (!saved) return 2;

    return finishCollection(
      run,
      args,
      io,
      `LIVE run. ${entries.length} request(s) sent. Answers recorded in ${file}`,
    );
  } catch (error) {
    const kind = errorName(error);
    save(join(state, RUN_LOG_FILE), failedLogLine(startedAt, facts, kind), "append");
    io.err(`The run failed (${kind}). A line was added to the run log. No result was written.`);
    return 1;
  }
}

/** The memory after an incomplete run: what it held before, updated, plus the angles this run sent. */
function keepSentOnly(after: RememberedAngle[], before: unknown): RememberedAngle[] {
  const held = new Set(readMemory(before).entries.map((entry) => entry.angle_id));
  return after.filter((entry) => held.has(entry.angle_id) || entry.kind === "reported");
}

export async function replayRun(args: Args, io: Io): Promise<number> {
  const path = args.values["--recording"] as string;
  const output = args.values["--output"] as string;
  const startedAt = io.now();
  const read = readText(path, "replay: the recording");
  const recording = read.problem === null ? readRecording(read.text) : null;
  if (recording === null) {
    // No recording, no data. The result says so; nothing is made up in its place.
    const problem =
      read.problem ?? "replay: the file is not a recording made by this app; nothing could be replayed";
    if (!writeText(output, serializeResult(emptyResult(startedAt, [problem])), io.err)) return 2;
    io.err(problem);
    return 1;
  }
  const run = await collectAndRun({
    transport: replayTransport(recording.entries),
    model: replayModel(MODEL_ID, recording.model_calls),
    mode: "replay",
    now: startedAt,
    collectedAt: new Date(recording.collected_at),
    // The memory as it was when the run was recorded, so the replay decides the same way.
    memory: recording.memory_before,
  });
  return finishCollection(
    run,
    args,
    io,
    `REPLAY of answers recorded on ${recording.collected_at}. No request was sent.`,
  );
}

function finishCollection(run: CollectionRun, args: Args, io: Io, headline: string): number {
  const output = args.values["--output"] as string;
  const casesPath = args.values["--cases"];
  if (casesPath && !writeJson(casesPath, run.cases, io.err)) return 2;
  if (!writeText(output, serializeResult(run.result), io.err)) return 2;
  const { collection, model, memory, health, errors } = run.result.run;
  io.out(headline);
  io.out(
    `Collected ${collection.ads_collected} ad(s) from ${collection.answers} of ${collection.requests} request(s); ${collection.missing_recordings} recording(s) missing.`,
  );
  const spent = model.mode === "replay" ? "recorded cost" : "metered cost";
  io.out(
    `Model ${model.model}: ${model.read_calls} reading call(s), ${model.group_calls} grouping call(s), ${model.failed} failed, ${model.missing} recording(s) missing; ${spent} $${model.cost_usd.toFixed(6)}.`,
  );
  io.out(memory.text);
  io.out(summaryLine(output, run.result.items.length, run.result.skipped.length, errors.length));
  // Anything the run could not check makes the command end with 1, so a scheduled run shows as not clean.
  return health.status === "ok" ? 0 : 1;
}

export function summaryLine(output: string, items: number, skipped: number, errors: number): string {
  return `Wrote ${output}: ${items} item(s), ${skipped} skipped, ${errors} line(s) in run.errors.`;
}
