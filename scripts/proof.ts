// The second half of `npm run proof`, after the checks. It runs the real commands as separate
// processes, with every key variable removed from their environment, and checks what they
// wrote. It uses no network. Everything it writes goes to out/proof/.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** Where the proof writes, relative to the repository folder. The commands are given relative paths. */
const REL = join("out", "proof");
const OUT = join(ROOT, REL);
const SAMPLE = join("test", "fixtures", "brightloop-cases-v4.page.json");
/** A recorded live run: real answers from the source and from the model. */
const RECORDING = join("recordings", "google-ads-transparency-2026-11-27T09-17-13Z.json");

// The commands run without any credential, whatever this shell has.
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/^ANTHROPIC_|^CLAUDE_|API_KEY$|TOKEN$/i.test(name)) delete env[name];
}

const lines: string[] = [];
function fail(message: string): never {
  console.error(`\nPROOF FAILED: ${message}`);
  process.exit(1);
}
function run(args: string[], expectExit: number): string {
  const done = spawnSync(process.execPath, [join(ROOT, "bin", "run.cjs"), ...args], {
    cwd: ROOT,
    env,
    encoding: "utf8",
  });
  if (done.status !== expectExit) {
    fail(
      `"run ${args.join(" ")}" ended with exit code ${done.status}, expected ${expectExit}.\n${done.stderr}`,
    );
  }
  return `${done.stdout}${done.stderr}`;
}
/** The parts of a result file this proof looks at. */
interface ResultFile {
  built_for: string;
  items: { source_ids: unknown[] }[];
  skipped: { id: unknown }[];
  run: {
    cost_usd: number;
    errors: string[];
    memory: { outcome: string };
    collection: { mode: string; collected_at: string; ads_collected: number; missing_recordings: number };
    model: { mode: string; missing: number };
  };
}
const read = (name: string): ResultFile => JSON.parse(readFileSync(join(OUT, name), "utf8"));
const idsOf = (r: ResultFile): unknown[] => [
  ...r.items.flatMap((i) => i.source_ids),
  ...r.skipped.map((s) => s.id),
];
const once = (ids: unknown[]) => new Set(ids).size === ids.length;

mkdirSync(OUT, { recursive: true });

// 1. The file run on the sample: a meaningful, correct result.
run(["--input", SAMPLE, "--output", join(REL, "result.json")], 0);
const sample = read("result.json");
const sampleInput = JSON.parse(readFileSync(join(ROOT, SAMPLE), "utf8"));
if (sample.built_for !== "daniel") fail("the sample result is not built for daniel");
if (sample.items.length !== 1 || sample.items[0]?.source_ids.join() !== "ad-117")
  fail("the sample did not give one item from ad-117");
if (idsOf(sample).length !== sampleInput.signals.length || !once(idsOf(sample)))
  fail("an input id of the sample is missing or appears twice");
if (sample.run.errors.length !== 0 || sample.run.cost_usd !== 0)
  fail("the sample run reported errors or a cost");
const secret = String(sampleInput.config.demo_key);
if (JSON.stringify(sample).includes(secret)) fail("the config value of the sample reached the result");
lines.push(
  `1. File run on the sample: 1 item (from ad-117), ${sample.skipped.length} skipped, every id once, no errors.`,
);

// 2. No relevant change: the same input again, with memory, reports nothing new.
writeFileSync(join(OUT, "memory.json"), "[]\n");
run(["--input", SAMPLE, "--output", join(REL, "first.json"), "--memory", join(REL, "memory.json")], 0);
const said = run(
  ["--input", SAMPLE, "--output", join(REL, "second.json"), "--memory", join(REL, "memory.json")],
  0,
);
const second = read("second.json");
if (second.items.length !== 0 || second.run.memory.outcome !== "nothing_new")
  fail("the second run reported the same angle again");
if (!said.includes("Nothing new in this run")) fail('the second run did not say "Nothing new in this run"');
if (!once(idsOf(second)) || idsOf(second).length !== sampleInput.signals.length)
  fail("an id went missing in the second run");
lines.push(
  '2. Same input again, with memory: 0 items, "Nothing new in this run", every id once. (A controlled input.)',
);

// 3. Real recorded data, replayed: the source's answers and the model's answers.
const replayed = run(["replay", "--recording", RECORDING, "--output", join(REL, "replay-result.json")], 0);
const replay = read("replay-result.json");
if (!replayed.startsWith("REPLAY of answers recorded on"))
  fail("the replay did not label itself as a replay");
if (replay.run.collection.mode !== "replay" || replay.run.model.mode !== "replay")
  fail("the replay result is not labeled as a replay");
if (replay.run.collection.missing_recordings !== 0 || replay.run.model.missing !== 0)
  fail("the replay has missing recordings");
if (replay.items.length === 0) fail("the replay gave no items");
if (!once(idsOf(replay)) || idsOf(replay).length !== replay.run.collection.ads_collected)
  fail("an ad of the replay is missing or appears twice");
lines.push(
  `3. Replay of the real run of ${replay.run.collection.collected_at}: ${replay.run.collection.ads_collected} real ads, ${replay.items.length} items, no recording missing, labeled as a replay, recorded cost $${replay.run.cost_usd}.`,
);

// 4. Unavailable evidence: a recording that does not exist is reported, and nothing is made up.
run(["replay", "--recording", join(REL, "no-such-recording.json"), "--output", join(REL, "missing.json")], 1);
const missing = read("missing.json");
if (missing.items.length !== 0 || missing.skipped.length !== 0 || missing.run.errors.length !== 1)
  fail("a missing recording was not reported plainly");
lines.push(
  `4. A recording that does not exist: exit code 1, no items, and the result says "${missing.run.errors[0]}".`,
);

// 5. The pages build from the state the live runs left.
const built = run(["site", "--out", join(REL, "site")], 0);
if (!readFileSync(join(OUT, "site", "index.html"), "utf8").includes("<title>"))
  fail("the result page was not built");
lines.push(`5. Pages: ${built.trim()}`);

console.log("\nPROOF PASSED. No key was given, and no command that uses the network was run.");
for (const line of lines) console.log(`  ${line}`);
console.log(
  `  Everything was written to ${join("out", "proof")}. Open out/proof/site/index.html to see the pages.`,
);
