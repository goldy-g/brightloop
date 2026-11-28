// The live run through the command line: what it records, what it keeps between runs, and
// what it leaves for the pages. The source and the model are stand-ins; nothing is sent.

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../src/cli.ts";
import { MODEL_ID } from "../src/model/prompts.ts";
import type { ModelClient } from "../src/model/types.ts";
import { unavailableModel } from "../src/model/unavailable.ts";
import { readRecording } from "../src/recording.ts";
import { testIo } from "./cli-helpers.ts";
import { fakeModelForTests } from "./doubles/fake-model-for-tests.ts";
import { fakeFetch, sourceAd, sourceBody } from "./live-helpers.ts";

const root = mkdtempSync(join(tmpdir(), "run-live-"));
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const CR = (n: number) => `CR0000000000000000000${n}`;
const twoAds = sourceBody([sourceAd(1), sourceAd(2)]);
/** The test double, scripted to put the two ads into one angle. */
const grouping = async (): Promise<ModelClient> =>
  fakeModelForTests({ group: () => ({ groups: [{ label: "One angle.", members: [1, 2] }] }) });
const noModel = async () => unavailableModel(MODEL_ID, "no usable credentials were found");

/** One live run. Runs that share a `folder` share its state and its recordings. */
async function live(
  folder: string,
  out: string,
  now: string,
  options: { model?: () => Promise<ModelClient>; args?: string[]; sourceDown?: boolean } = {},
) {
  const dir = join(root, folder);
  const lines: string[] = [];
  const code = await main(
    [
      "collect",
      "--output",
      join(dir, out),
      "--recordings",
      join(dir, "recordings"),
      "--state",
      join(dir, "state"),
      ...(options.args ?? []),
    ],
    testIo(lines, {
      now: new Date(now),
      model: options.model ?? grouping,
      fetch: options.sourceDown ? fakeFetch({}) : undefined,
      lovable: twoAds,
    }),
  );
  return { code, lines, dir, result: () => read(join(dir, out)) };
}
const recordingOf = (dir: string, stamp: string) =>
  join(dir, "recordings", `google-ads-transparency-${stamp}.json`);
const logOf = (dir: string) =>
  readFileSync(join(dir, "state", "run-log.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

describe("a live run and its recording", () => {
  // A made-up value in the shape of a key. If the app ever printed or stored its environment, this would show up.
  const pretendKey = ["sk", "ant", "test", "PRETEND0KEY0FOR0TESTS0ONLY"].join("-");

  it("records the run with its model answers, stores no key, and replays to the same items", async () => {
    const before = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = pretendKey;
    try {
      const run = await live("recorded", "live.json", "2026-11-26T13:00:00Z", {
        args: ["--cases", join(root, "recorded", "cases.json")],
      });
      expect(run.code).toBe(0);
      expect(run.lines[2]).toBe(
        "Model claude-haiku-5-5: 2 reading call(s), 1 grouping call(s), 0 failed, 0 recording(s) missing; metered cost $0.000300.",
      );
      const file = recordingOf(run.dir, "2026-11-26T13-00-00Z");
      expect(readRecording(readFileSync(file, "utf8"))?.model_calls.length).toBe(3);
      expect(run.result().items.map((i: { source_ids: string[] }) => i.source_ids)).toEqual([[CR(1), CR(2)]]);
      expect(run.result().run.cost_usd).toBe(0.0003);

      const written = [file, join(run.dir, "live.json"), join(run.dir, "cases.json")].map((path) =>
        readFileSync(path, "utf8"),
      );
      for (const text of [...written, run.lines.join("\n")]) expect(text.includes(pretendKey)).toBe(false);

      // Replay: the network and the live model must not be used, and the items are the same.
      const lines: string[] = [];
      const replayOut = join(run.dir, "replay.json");
      expect(await main(["replay", "--recording", file, "--output", replayOut], testIo(lines))).toBe(0);
      expect(lines[2]).toBe(
        "Model claude-haiku-5-5: 2 reading call(s), 1 grouping call(s), 0 failed, 0 recording(s) missing; recorded cost $0.000300.",
      );
      expect(read(replayOut).items).toEqual(run.result().items);
      expect(read(replayOut).run.model.mode).toBe("replay");
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = before;
    }
  });

  it("completes when no model can be used: every ad is skipped with the reason, and the run ends with 1", async () => {
    const run = await live("no-model", "result.json", "2026-11-26T13:00:00Z", { model: noModel });
    expect(run.code).toBe(1);
    expect(run.result()).toMatchObject({
      items: [],
      run: { cost_usd: 0, model: { note: "No model call was made in this run." } },
    });
    expect(run.result().skipped.length).toBe(2);
    expect(run.result().run.errors).toContain(
      "model: claude-haiku-5-5 could not be used (no usable credentials were found); ads without text were not read",
    );
  });
});

describe("the memory across two live runs", () => {
  it("reports the angle once, remembers it, and says nothing is new on the next run", async () => {
    const first = await live("twice", "live-1.json", "2026-11-26T13:00:00Z");
    expect(first.code).toBe(0);
    expect(first.lines[3]).toBe("1 new angle in this run.");
    expect(first.result().run.memory).toMatchObject({
      outcome: "new_items",
      angles_before: 0,
      angles_after: 1,
    });
    expect(read(join(first.dir, "state", "memory.json")).length).toBe(1);
    const details = read(join(first.dir, "state", "latest-details.json"));
    expect(details.started_at).toBe(first.result().run.started_at);
    expect(details.ads.map((a: { id: string }) => a.id).sort()).toEqual([CR(1), CR(2)]);
    // What was sent is kept, as it was sent, for the pages to show as reported earlier.
    const reported = () =>
      readFileSync(join(first.dir, "state", "reported-items.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
    expect(reported()).toEqual([
      {
        reported_at: first.result().run.started_at,
        collected_at: first.result().run.collection.collected_at,
        source: first.result().run.collection.source,
        item: first.result().items[0],
      },
    ]);

    const second = await live("twice", "live-2.json", "2026-11-27T13:00:00Z");
    expect(second.code).toBe(0);
    expect(second.result().items).toEqual([]);
    expect(reported().length).toBe(1);
    expect(second.result().run.memory).toMatchObject({
      outcome: "nothing_new",
      already_reported: 1,
      angles_after: 1,
    });
    expect(second.result().skipped.find((s: { id: string }) => s.id === CR(1)).reason).toBe(
      "Already reported on 26 November 2026: this angle (2 ads) is not repeated. It has now run 116 days.",
    );

    // The run log has one line per live run, with the outcome and where the result went.
    const log = logOf(second.dir);
    expect(log.map((l) => [l.started_at, l.mode, l.outcome, l.items])).toEqual([
      ["2026-11-26T13:00:00Z", "live", "new_items", 1],
      ["2026-11-27T13:00:00Z", "live", "nothing_new", 0],
    ]);
    expect(log[1]).toMatchObject({
      already_reported: 1,
      ads_collected: 2,
      source_requests: 5,
      source_answers: 5,
      result_written_to: join(second.dir, "live-2.json"),
      recording: recordingOf(second.dir, "2026-11-27T13-00-00Z"),
    });
    expect(log[1].summary).toMatch(/^Nothing new in this run/);
  });

  it("replays each run with the memory it started with, and changes no state", async () => {
    const dir = join(root, "twice");
    const stateFiles = ["memory.json", "run-log.jsonl"].map((name) => join(dir, "state", name));
    const before = stateFiles.map((path) => readFileSync(path, "utf8"));
    const replay = async (stamp: string) => {
      const out = join(dir, `replay-${stamp}.json`);
      const code = await main(
        ["replay", "--recording", recordingOf(dir, stamp), "--output", out],
        testIo([], { now: new Date("2026-12-05T09:00:00Z") }),
      );
      return { code, result: read(out) };
    };
    const one = await replay("2026-11-26T13-00-00Z");
    const two = await replay("2026-11-27T13-00-00Z");
    expect([one.code, two.code]).toEqual([0, 0]);
    // The first run started with no memory, so its replay reports the angle. The second does not.
    expect(one.result.items).toEqual(read(join(dir, "live-1.json")).items);
    expect(two.result.items).toEqual([]);
    expect(stateFiles.map((path) => readFileSync(path, "utf8"))).toEqual(before);
  });
});

describe("what a live run leaves for the pages", () => {
  // These runs share one state folder, and each test adds to the run log of the one before.
  const state = join(root, "pages", "state");
  const digest = (file: string) =>
    createHash("sha256")
      .update(readFileSync(join(state, file)))
      .digest("hex");

  it("records how the run was started, its own page, and where its result is published", async () => {
    const run = await live("pages", "r1.json", "2026-11-26T03:00:00Z", {
      args: [
        "--trigger",
        "schedule",
        "--run-url",
        "https://example.test/runs/41",
        "--available-at",
        "https://example.test/site/",
        "--code-version",
        "abc1234",
      ],
    });
    expect(run.code).toBe(0);
    expect(logOf(run.dir)[0]).toMatchObject({
      started_at: "2026-11-26T03:00:00Z",
      mode: "live",
      trigger: "schedule",
      run_url: "https://example.test/runs/41",
      available_at: "https://example.test/site/",
      code_version: "abc1234",
      outcome: "new_items",
      summary: "1 new angle in this run.",
      problems: [],
      items: 1,
    });
    expect(read(join(state, "latest-result.json")).items.length).toBe(1);
    // The recording names the code that made it, so a later replay on other code can be told apart.
    expect(read(recordingOf(run.dir, "2026-11-26T03-00-00Z")).code_version).toBe("abc1234");
  });

  it("records a run as started by hand unless it is told the word 'schedule'", async () => {
    const byHand = await live("pages", "r2.json", "2026-11-27T03:00:00Z");
    await live("pages", "r2b.json", "2026-11-27T04:00:00Z", { args: ["--trigger", "cron"] });
    expect(logOf(byHand.dir)[1]).toMatchObject({
      trigger: "manual",
      run_url: null,
      available_at: null,
      outcome: "nothing_new",
    });
    expect(logOf(byHand.dir)[2]?.trigger).toBe("manual");
  });

  it("records a run that could not reach the source as incomplete, never as nothing new", async () => {
    const run = await live("pages", "r3.json", "2026-11-28T03:00:00Z", { model: noModel, sourceDown: true });
    expect(run.code).toBe(1);
    const line = logOf(run.dir).at(-1);
    expect(line).toMatchObject({ outcome: "incomplete", items: 0 });
    expect(line.summary).toMatch(/^This run could not check everything\./);
    expect(line.problems).toEqual(["5 of 5 questions to the source got no usable answer."]);
    expect(read(join(state, "latest-result.json")).run.health.status).toBe("incomplete");
  });

  it("leaves a line in the log, and the last good result in place, when a run breaks", async () => {
    // Put a good result back first, then break the next run.
    expect((await live("pages", "r4.json", "2026-11-29T03:00:00Z")).code).toBe(0);
    const before = ["latest-result.json", "memory.json"].map(digest);
    const run = await live("pages", "r5.json", "2026-11-30T03:00:00Z", {
      args: ["--trigger", "schedule"],
      model: async () => {
        throw new RangeError("details that must not be written anywhere");
      },
    });
    expect(run.code).toBe(1);
    expect(logOf(run.dir).at(-1)).toEqual({
      started_at: "2026-11-30T03:00:00Z",
      mode: "live",
      trigger: "schedule",
      run_url: null,
      available_at: null,
      code_version: null,
      outcome: "failed",
      summary: "The run stopped before it could finish (RangeError). No result was written.",
      problems: [],
    });
    expect(["latest-result.json", "memory.json"].map(digest)).toEqual(before);
    const everything = `${run.lines.join("\n")}\n${readFileSync(join(state, "run-log.jsonl"), "utf8")}`;
    expect(everything).not.toContain("must not be written");
  });

  it("builds the pages from that state through the command, and changes nothing in the state", async () => {
    const out = join(root, "pages", "site");
    const files = ["latest-result.json", "memory.json", "run-log.jsonl"];
    const before = files.map(digest);
    const lines: string[] = [];
    const io = testIo(lines, { now: new Date("2026-11-30T04:00:00Z") });
    expect(await main(["site", "--state", state, "--out", out], io)).toBe(0);
    expect(lines[0]).toMatch(/^Wrote \d+ file\(s\) to .*: the latest result, 6 run\(s\) in the log\.$/);
    expect(files.map(digest)).toEqual(before);

    // The newest run broke, so the page says so first and then shows the last good result.
    const index = readFileSync(join(out, "index.html"), "utf8");
    expect(index).toContain("The latest run failed");
    const nothingNew = '<p class="headline">Nothing new</p>';
    expect(index).toContain(nothingNew);
    expect(index.indexOf("The latest run failed")).toBeLessThan(index.indexOf(nothingNew));
    expect(readFileSync(join(out, "log.html"), "utf8").match(/<td data-label="Started">/g)?.length).toBe(6);
    expect(readFileSync(join(out, "run-log.jsonl"), "utf8")).toBe(
      readFileSync(join(state, "run-log.jsonl"), "utf8"),
    );

    // The pages are never written into the state folder, and the command needs --out.
    expect(await main(["site", "--state", state, "--out", state], io)).toBe(2);
    expect(await main(["site", "--state", state], io)).toBe(2);
  });
});

describe("state that a live run must not damage", () => {
  const damaged = async (folder: string, memoryText: string) => {
    const state = join(root, folder, "state");
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, "memory.json"), memoryText);
    const asked: string[] = [];
    const lines: string[] = [];
    const code = await main(
      [
        "collect",
        "--output",
        join(root, folder, "out.json"),
        "--state",
        state,
        "--recordings",
        join(root, folder, "rec"),
      ],
      testIo(lines, {
        model: grouping,
        fetch: (async (url: string) => {
          asked.push(url);
          return new Response("{}");
        }) as unknown as typeof globalThis.fetch,
      }),
    );
    return { code, asked, lines, state };
  };

  for (const [name, text] of [
    ["is not JSON", "{ not json"],
    ["holds an entry that cannot be read", JSON.stringify([{ angle_id: "x" }])],
  ] as const) {
    it(`stops before collecting when the memory ${name}, and leaves the memory as it was`, async () => {
      const folder = `damaged-${name.length}`;
      const run = await damaged(folder, text);
      expect(run.code).toBe(1);
      expect(run.asked).toEqual([]);
      expect(readFileSync(join(run.state, "memory.json"), "utf8")).toBe(text);
      const line = JSON.parse(readFileSync(join(run.state, "run-log.jsonl"), "utf8").trim());
      expect(line).toMatchObject({ outcome: "failed" });
      expect(line.summary).toMatch(
        /^The memory could not be read in full .* Nothing was collected, and the memory was left as it was\.$/,
      );
    });
  }

  it("keeps only the angles it sent when it could not check everything", async () => {
    // Four Lovable ads; the grouping fails, so the run is incomplete. Each ad is its own angle.
    const four = sourceBody([1, 2, 3, 4].map((n) => sourceAd(n)));
    const lines: string[] = [];
    const dir = join(root, "incomplete");
    const code = await main(
      [
        "collect",
        "--output",
        join(dir, "out.json"),
        "--state",
        join(dir, "state"),
        "--recordings",
        join(dir, "rec"),
      ],
      testIo(lines, {
        model: async () =>
          fakeModelForTests({
            group: () => ({
              kind: "failed",
              reason: "call_failed",
              detail: "x",
              usage: null,
              cost_usd: null,
            }),
          }),
        lovable: four,
      }),
    );
    expect(code).toBe(1);
    const result = read(join(dir, "out.json"));
    expect(result.run.health.status).toBe("incomplete");
    expect(result.items.length).toBe(3);
    const memory = read(join(dir, "state", "memory.json"));
    expect(memory.map((e: { kind: string }) => e.kind)).toEqual(["reported", "reported", "reported"]);
  });
});
