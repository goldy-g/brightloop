// The command line: three ways to run the same engine, and the page build. This file moves
// bytes and picks the source of the signals. It makes no decision, and the engine never sees
// a file name.

import { resolve } from "node:path";
import { liveRun, replayRun, summaryLine } from "./cli-collect.ts";
import { SOURCE_NAME } from "./collect/google.ts";
import { emptyResult, runEngine, serializeResult } from "./core/engine.ts";
import { errorName } from "./core/util.ts";
import { readText, writeJson, writeText } from "./files.ts";
import type { ModelClient } from "./model/types.ts";
import { loadMemory } from "./state.ts";

const USAGE = `Usage:
  run --input <cases.json> --output <result.json> [--memory <file>]
      File run. Reads a cases file and writes a result file. No network use, no key, no model.
      With --memory, the angles already reported are read from that file and the new ones are
      added to it, so a second run on the same input reports nothing new.

  run replay --recording <recording.json> --output <result.json> [--cases <cases.json>]
      Replay. Runs on answers recorded from an earlier live run: the source's answers, the
      model's answers, and the memory as it was. No network use, no keys. It changes no state.

  run collect --output <result.json> [--recordings <folder>] [--state <folder>] [--cases <cases.json>]
      Live run. Collects public ad data from ${SOURCE_NAME} (no login, no key),
      has a model read each ad image and group the ads into angles (needs ANTHROPIC_API_KEY,
      from the environment or a local .env file), records every answer (default folder:
      recordings), and keeps the memory, the latest result and the run log (default folder: state).

      --trigger schedule|manual says how the run was started (default: manual). --run-url and
      --available-at record the run's own page and where its result is published.
      --code-version names the code that ran (the workflow passes the commit). All four are
      written to the run log as given; the code version also goes into the recording.

  run site --out <folder> [--state <folder>]
      Builds the pages from the latest result and the run log in the state folder: the result
      page, the run log, the page that runs your own file, and the controlled examples.
      It reads the state and changes nothing in it. No network use and no key.

  --cases writes the collected signals as a cases file. A file run on it gives the same items.

Exit codes:
  0  the result was written
  1  the result was written, but the input, the recording or the source could not be used (see run.errors)
  2  wrong arguments, or the result could not be written`;

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
  now: () => Date;
  fetch: typeof globalThis.fetch;
  sleep: (ms: number) => Promise<void>;
  /** The model used by a live run. Tests pass a test double here. */
  liveModel: () => Promise<ModelClient>;
}

const defaultIo: Io = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  now: () => new Date(),
  fetch: (...args) => globalThis.fetch(...args),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  // Loaded only by a live run, so a file run and a replay never load the SDK.
  liveModel: async () => (await import("./model/anthropic.ts")).liveModel(),
};

const OPTIONS = [
  "--input",
  "--output",
  "--recording",
  "--recordings",
  "--cases",
  "--memory",
  "--state",
  "--out",
  "--trigger",
  "--run-url",
  "--available-at",
  "--code-version",
] as const;
type Option = (typeof OPTIONS)[number];

export interface Args {
  command: "file" | "collect" | "replay" | "site";
  values: Partial<Record<Option, string>>;
  help: boolean;
  problem?: string;
}

export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  const args = readArgs(argv);
  if (args.help) {
    io.out(USAGE);
    return 0;
  }
  const problem = args.problem ?? missingArgument(args);
  if (problem) {
    io.err(problem);
    io.err(USAGE);
    return 2;
  }
  const { command } = args;
  if (command === "site") return siteBuild(args, io);
  if (command === "file") return fileRun(args, io);
  if (command === "replay") return replayRun(args, io);
  return liveRun(args, io);
}

function missingArgument({ command, values }: Args): string | null {
  if (command === "site") return values["--out"] ? null : "site needs --out <folder>.";
  if (!values["--output"]) return "--output is required.";
  if (command === "file" && !values["--input"]) return "Both --input and --output are required.";
  if (command === "replay" && !values["--recording"]) return "replay needs --recording <file>.";
  return null;
}

function fileRun(args: Args, io: Io): number {
  const input = args.values["--input"] as string;
  const output = args.values["--output"] as string;
  const memoryPath = args.values["--memory"];
  if (resolve(input) === resolve(output) || (memoryPath && resolve(memoryPath) === resolve(input))) {
    io.err("--input must not be the same file as --output or --memory. Nothing was written.");
    return 2;
  }
  const startedAt = io.now();
  const read = readText(input, "input: the file");
  if (read.problem) {
    // A file that cannot be opened is reported as that, and nothing else. The memory is left alone.
    if (!writeText(output, serializeResult(emptyResult(startedAt, [read.problem])), io.err)) return 2;
    io.err(read.problem);
    return 1;
  }
  // Without --memory nothing is handed to the engine, so every angle that has run eight weeks is an item.
  const before = memoryPath ? loadMemory(memoryPath) : { memory: undefined, problem: null };
  const { result, memory, summary, inputRead } = runEngine(read.text, {
    now: startedAt,
    memory: before.memory,
  });
  if (before.problem) result.run.errors.unshift(before.problem);

  // With --memory the result also says what the memory did in this run.
  const written = memoryPath ? { ...result, run: { ...result.run, memory: summary } } : result;
  if (memoryPath && !writeJson(memoryPath, memory, io.err)) return 2;
  if (!writeText(output, serializeResult(written), io.err)) return 2;

  // Counts only. No signal text and nothing else from the input is printed.
  if (memoryPath) io.out(summary.text);
  io.out(summaryLine(output, result.items.length, result.skipped.length, result.run.errors.length));
  return inputRead ? 0 : 1;
}

async function siteBuild(args: Args, io: Io): Promise<number> {
  const outDir = args.values["--out"] as string;
  const stateDir = args.values["--state"] ?? "state";
  if (resolve(outDir) === resolve(stateDir)) {
    io.err("--out must not be the state folder. Nothing was written.");
    return 2;
  }
  try {
    const { buildSite } = await import("./site/build.ts");
    const built = await buildSite({ stateDir, outDir, now: io.now() });
    for (const error of built.errors) io.err(`site: ${error}`);
    io.out(
      `Wrote ${built.files.length} file(s) to ${outDir}: ${built.hasResult ? "the latest result" : "no result yet"}, ${built.runs} run(s) in the log.`,
    );
    return 0;
  } catch (error) {
    io.err(`Could not build the pages (${errorName(error)}).`);
    return 2;
  }
}

function readArgs(argv: string[]): Args {
  const out: Args = { command: "file", values: {}, help: false };
  let rest = argv;
  if (argv[0] === "collect" || argv[0] === "replay" || argv[0] === "site") {
    out.command = argv[0];
    rest = argv.slice(1);
  }
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (arg === "--help" || arg === "-h") {
      out.help = true;
      continue;
    }
    const cut = arg.indexOf("=");
    const name = cut === -1 ? arg : arg.slice(0, cut);
    if (!(OPTIONS as readonly string[]).includes(name)) {
      out.problem = `Unknown argument: ${name}`;
      return out;
    }
    const value = cut === -1 ? rest[++i] : arg.slice(cut + 1);
    if (value === undefined || value.length === 0) {
      out.problem = `${name} needs a value.`;
      return out;
    }
    out.values[name as Option] = value;
  }
  return out;
}
