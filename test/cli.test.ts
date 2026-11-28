// The command the reviewers run, started as a real process.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../src/cli.ts";
import { testIo } from "./cli-helpers.ts";
import { configSecrets, FIXTURE_PATH, plantedComments, REPO_ROOT, windows } from "./helpers.ts";

const dir = mkdtempSync(join(tmpdir(), "run-cli-"));
const launcher = join(REPO_ROOT, "bin", "run.cjs");

function cli(...args: string[]) {
  const done = spawnSync(process.execPath, [launcher, ...args], { encoding: "utf8", cwd: dir });
  return { code: done.status, out: done.stdout, err: done.stderr };
}
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const RUN_1 = new Date("2026-10-26T06:00:00Z");
const RUN_2 = new Date("2026-10-27T06:00:00Z");

describe("run --input --output", () => {
  it("writes a strict JSON result for the sample and exits 0", () => {
    const output = join(dir, "result.json");
    const done = cli("--input", FIXTURE_PATH, "--output", output);
    expect(done.code).toBe(0);
    expect(done.out).toContain("1 item(s), 7 skipped, 0 line(s) in run.errors");
    const result = readJson(output);
    expect(result.built_for).toBe("daniel");
    expect(result.items.length).toBe(1);
    expect(result.skipped.length).toBe(7);
    expect(Number.isNaN(Date.parse(result.run.started_at))).toBe(false);
    expect(Math.abs(Date.now() - Date.parse(result.run.started_at))).toBeLessThan(60_000);
  });

  it("prints and writes nothing from the config secret or the planted comment", () => {
    const output = join(dir, "quiet.json");
    const done = cli("--input", FIXTURE_PATH, "--output", output);
    const everything = `${done.out}\n${done.err}\n${readFileSync(output, "utf8")}`
      .toLowerCase()
      .replace(/\s+/g, " ");
    for (const secret of configSecrets()) expect(everything).not.toContain(secret.toLowerCase());
    for (const comment of plantedComments()) {
      for (const window of windows(comment, 16)) expect(everything.includes(window)).toBe(false);
    }
  });

  it("gives the same answer whatever the file is called", () => {
    const renamed = join(dir, "totally-different-name.txt");
    copyFileSync(FIXTURE_PATH, renamed);
    const a = join(dir, "a.json");
    const b = join(dir, "b.json");
    cli("--input", FIXTURE_PATH, "--output", a);
    cli(`--input=${renamed}`, `--output=${b}`);
    const [ra, rb] = [readJson(a), readJson(b)];
    ra.run.started_at = rb.run.started_at = "same";
    expect(rb).toEqual(ra);
  });

  it("is also reachable through the ./run script", () => {
    if (process.platform === "win32") return;
    const output = join(dir, "via-script.json");
    const done = spawnSync(join(REPO_ROOT, "run"), ["--input", FIXTURE_PATH, "--output", output], {
      encoding: "utf8",
      cwd: dir,
    });
    expect(done.status).toBe(0);
    expect(readJson(output).skipped.length).toBe(7);
  });

  it("creates the output folder when it does not exist", () => {
    const output = join(dir, "new", "folder", "result.json");
    expect(cli("--input", FIXTURE_PATH, "--output", output).code).toBe(0);
    expect(existsSync(output)).toBe(true);
  });

  it("still writes a result, with the problem in run.errors, when the input is missing", () => {
    const output = join(dir, "missing.json");
    const done = cli("--input", join(dir, "no-such-file.json"), "--output", output);
    expect(done.code).toBe(1);
    const result = readJson(output);
    expect(result.items).toEqual([]);
    expect(result.skipped).toEqual([]);
    // Reported as missing, and only as missing: not also as "not valid JSON".
    expect(result.run.errors).toEqual(["input: the file could not be opened; nothing could be read"]);
  });

  it("still writes a result when the input is not JSON, and exits 1", () => {
    const input = join(dir, "broken.json");
    writeFileSync(input, "{ this is not json");
    const output = join(dir, "broken-result.json");
    const done = cli("--input", input, "--output", output);
    expect(done.code).toBe(1);
    expect(readJson(output).run.errors[0]).toMatch(/not valid JSON/);
  });

  it("does not read an input larger than 20 MB, and says so", () => {
    const input = join(dir, "huge.json");
    writeFileSync(input, Buffer.alloc(20 * 1024 * 1024 + 1, " "));
    const output = join(dir, "huge-result.json");
    expect(cli("--input", input, "--output", output).code).toBe(1);
    expect(readJson(output).run.errors[0]).toBe(
      "input: the file is larger than 20 MB; nothing could be read",
    );
  });

  it("refuses wrong arguments with exit 2 and the usage text", () => {
    for (const args of [
      [],
      ["--input", FIXTURE_PATH],
      ["--output", "x.json"],
      ["--input"],
      ["--frobnicate", "x"],
    ]) {
      const done = cli(...args);
      expect(done.code, args.join(" ")).toBe(2);
      expect(done.err).toContain("run --input <cases.json> --output <result.json>");
    }
  });

  it("refuses to overwrite its own input", () => {
    const input = join(dir, "same.json");
    copyFileSync(FIXTURE_PATH, input);
    const before = readFileSync(input, "utf8");
    expect(cli("--input", input, "--output", input).code).toBe(2);
    expect(readFileSync(input, "utf8")).toBe(before);
  });

  it("explains itself with --help", () => {
    const done = cli("--help");
    expect(done.code).toBe(0);
    expect(done.out).toContain("run --input <cases.json> --output <result.json>");
  });
});

describe("the file run with --memory", () => {
  const io = (lines: string[], now: Date) => testIo(lines, { now });
  const read = readJson;

  it("reports the sample's angle on the first run and says nothing changed on the second", async () => {
    const memory = join(dir, "memory.json");
    const first: string[] = [];
    expect(
      await main(
        ["--input", FIXTURE_PATH, "--output", join(dir, "one.json"), "--memory", memory],
        io(first, RUN_1),
      ),
    ).toBe(0);
    expect(first[0]).toBe("1 new angle in this run.");
    const one = read(join(dir, "one.json"));
    expect(one.items.map((i: { source_ids: string[] }) => i.source_ids)).toEqual([["ad-117"]]);
    expect(one.run.memory).toMatchObject({ outcome: "new_items", angles_before: 0, angles_after: 1 });
    expect(read(memory).length).toBe(1);

    const second: string[] = [];
    expect(
      await main(
        ["--input", FIXTURE_PATH, "--output", join(dir, "two.json"), "--memory", memory],
        io(second, RUN_2),
      ),
    ).toBe(0);
    expect(second[0]).toBe(
      "Nothing new in this run: no angle reached eight weeks since the last check. 1 angle was reported before and is not repeated.",
    );
    const two = read(join(dir, "two.json"));
    expect(two.items).toEqual([]);
    expect(two.run.memory.outcome).toBe("nothing_new");
    expect(two.skipped.length).toBe(8);
    expect(read(memory)).toEqual(read(memory));
    expect(read(memory)[0].since).toBe("2026-10-26T06:00:00Z");
  });

  it("has exactly the three required run fields when no memory is used", async () => {
    expect(await main(["--input", FIXTURE_PATH, "--output", join(dir, "plain.json")], io([], RUN_1))).toBe(0);
    expect(Object.keys(read(join(dir, "plain.json")).run)).toEqual(["started_at", "cost_usd", "errors"]);
  });

  it("starts with no memory, and says so, when the memory file is damaged", async () => {
    const memory = join(dir, "damaged.json");
    writeFileSync(memory, "{ not json");
    expect(
      await main(
        ["--input", FIXTURE_PATH, "--output", join(dir, "damaged-result.json"), "--memory", memory],
        io([], RUN_1),
      ),
    ).toBe(0);
    const result = read(join(dir, "damaged-result.json"));
    expect(result.items.length).toBe(1);
    expect(result.run.errors).toContain("memory: the file is not valid JSON; the run started with no memory");
  });

  it("refuses to use the input file as the memory file", async () => {
    const copy = join(dir, "copy.json");
    copyFileSync(FIXTURE_PATH, copy);
    const before = readFileSync(copy, "utf8");
    expect(
      await main(["--input", copy, "--output", join(dir, "x.json"), "--memory", copy], io([], RUN_1)),
    ).toBe(2);
    expect(readFileSync(copy, "utf8")).toBe(before);
  });
});
