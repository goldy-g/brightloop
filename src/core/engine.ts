// The engine: cases text in, result out. It is pure: it reads no file, opens no connection,
// calls no model and takes the clock as an argument. A file run, a live run and a replay all
// call `runEngine`.
//
//   scan ids -> validate and normalize -> merge into units -> decide -> build and check -> account for every id

import { enforceAccounting } from "./account.ts";
import { angleId, decide as theRule } from "./decide.ts";
import { buildDetails, type ResultDetails } from "./details.ts";
import { idKey } from "./ids.ts";
import { type MemorySummary, readMemory, remember, summarize } from "./memory.ts";
import { buildUnits, unitsById } from "./merge.ts";
import { parseSignals } from "./parse.ts";
import { buildOutput } from "./result.ts";
import { scanIds } from "./scan.ts";
import { toUtcIso } from "./time.ts";
import type {
  DecideFn,
  DecideOutput,
  RememberedAngle,
  Result,
  ResultItem,
  SkipCode,
  SkippedEntry,
  Unit,
} from "./types.ts";
import { errorName } from "./util.ts";

/** `run.errors` is for people to read. Past this many lines, the rest are counted, not listed. */
export const MAX_ERROR_LINES = 200;

export interface EngineOptions {
  /** When the run started. Passed in, so the engine never reads the clock itself. */
  now: Date;
  /** The memory: what earlier runs reported or listed as known. Untrusted: it is checked before use. */
  memory?: unknown;
  /** Replaced only by tests, to prove that the id rule and "never throws" hold against a faulty rule. */
  decide?: DecideFn;
}

export interface EngineOutput {
  result: Result;
  /** The memory after this run: what was handed in, plus what this run reported. */
  memory: RememberedAngle[];
  summary: MemorySummary;
  /** False when the text was not a cases file at all. */
  inputRead: boolean;
  /** What the pages need to show each left-out ad to a person. Not part of the result. */
  details: ResultDetails;
}

/** Runs the whole pipeline. Never throws. */
export function runEngine(inputText: string, options: EngineOptions): EngineOutput {
  const startedAt = toUtcIso(options.now);
  const memory = readMemory(options.memory);
  const scan = scanIds(typeof inputText === "string" ? inputText : "");
  const errors = [...memory.errors, ...scan.errors];
  let items: ResultItem[] = [];
  let skipped: (SkippedEntry & { code: SkipCode })[] = [];
  let units: Unit[] = [];
  let zone = "UTC";
  const datesOn = new Map<string, string>();
  let unitOf = new Map<string, Unit>();
  let decided: Omit<DecideOutput, "decisions"> = { seenAgain: [], known: [], leftForLater: 0 };

  try {
    const parsed = parseSignals(scan);
    errors.push(...parsed.errors);
    skipped = [...parsed.rejected];

    zone = parsed.zone;
    units = buildUnits(parsed.signals);
    unitOf = unitsById(units);
    const output = (options.decide ?? theRule)(units, { week: parsed.week, zone, memory: memory.entries });
    output.decisions.forEach((decision, position) => {
      const unit = units[position];
      if (decision?.kind === "skip" && decision.on !== undefined && unit)
        datesOn.set(angleId(unit), decision.on);
    });
    const built = buildOutput(output.decisions, unitOf, parsed.removedFragments, parsed.bannedWords);
    items = built.items;
    skipped.push(...built.skipped);
    errors.push(...built.errors);
    decided = output;
  } catch (error) {
    items = [];
    units = [];
    errors.push(
      `internal error (${errorName(error)}); no items were produced and unplaced signals were skipped`,
    );
  }

  const accounted = enforceAccounting(scan.ids, items, skipped);
  errors.push(...accounted.errors);
  // The gate keeps the first entry for each id, so the first code seen for an id is its code.
  const codes = new Map<string, SkipCode>();
  for (const entry of skipped) if (!codes.has(idKey(entry.id))) codes.set(idKey(entry.id), entry.code);
  const codeOf = (id: SkippedEntry["id"]): SkipCode => codes.get(idKey(id)) ?? "unaccounted";
  const after = remember(memory.entries, accounted.items, unitOf, decided, startedAt);

  return {
    result: {
      built_for: "daniel",
      items: accounted.items,
      skipped: accounted.skipped.map(({ id, reason }) => ({ id, reason })),
      // The engine makes no paid call. A caller that used a model sets the metered cost of its calls.
      run: { started_at: startedAt, cost_usd: 0, errors: capErrors(errors) },
    },
    memory: after,
    summary: summarize({
      newItems: accounted.items.length,
      alreadyReported: decided.seenAgain.filter((seen) => seen.kind === "reported").length,
      alreadyKnown: decided.seenAgain.filter((seen) => seen.kind === "known").length,
      listedAsKnown: decided.known.length,
      leftForLater: decided.leftForLater,
      before: memory.entries.length,
      after: after.length,
    }),
    inputRead: scan.root !== null,
    details: buildDetails({
      startedAt,
      scan,
      zone,
      units,
      groupOf: angleId,
      datesOn,
      items: accounted.items,
      skipped: accounted.skipped.map(({ id }) => ({ id, code: codeOf(id) })),
    }),
  };
}

/** A result with nothing in it, for a run that had nothing to read. */
export function emptyResult(now: Date, errors: string[]): Result {
  return {
    built_for: "daniel",
    items: [],
    skipped: [],
    run: { started_at: toUtcIso(now), cost_usd: 0, errors },
  };
}

/** The result as strict JSON text: no comments, no trailing commas, one final newline. */
export function serializeResult(result: Result): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

function capErrors(errors: string[]): string[] {
  if (errors.length <= MAX_ERROR_LINES) return errors;
  const rest = errors.length - MAX_ERROR_LINES;
  return [...errors.slice(0, MAX_ERROR_LINES), `${rest} more problems of the same kinds are not listed`];
}
