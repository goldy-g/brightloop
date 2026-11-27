// Record and replay, for the source's answers and for the model's. No network is used.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../src/cli.ts";
import { searchRequest } from "../src/collect/google.ts";
import { replayTransport, requestKey } from "../src/collect/transport.ts";
import { enrichSignals } from "../src/model/enrich.ts";
import { MODEL_ID, PROMPT_VERSION } from "../src/model/prompts.ts";
import { recordingModel, replayModel } from "../src/model/recorded.ts";
import { type RecordedModelCall, type RecordedRequest, readRecording } from "../src/recording.ts";
import { testIo } from "./cli-helpers.ts";
import { FAKE_USAGE, failed, fakeModelForTests, reading } from "./doubles/fake-model-for-tests.ts";
import {
  cases,
  adImage as image,
  imageAd,
  misplaced,
  REPO_ROOT,
  skippedReason as reasonOf,
  runResult,
} from "./helpers.ts";
import {
  sourceBody as answerBody,
  collect,
  fakeSource as live,
  LIVE_NOW as NOW,
  TEST_CO as ONE,
  sourceAd,
} from "./live-helpers.ts";

const testAd = (n: number) => sourceAd(n, { "12": "Test Advertiser Inc.", "14": "example-builder.test" });
const RECORDED_AT = "2026-11-26T13:00:00Z";

describe("record and replay", () => {
  const body = answerBody([testAd(1)]);
  async function record(): Promise<RecordedRequest[]> {
    const { transport, entries } = live({ "example-builder.test": { body } });
    await collect(transport);
    return entries;
  }

  it("records each answer exactly as received", async () => {
    const entries = await record();
    expect(entries.map((e) => e.response)).toEqual([{ status: 200, fetched_at: RECORDED_AT, body }]);
  });

  it("replays to the same items and signals, labeled as replay, days later", async () => {
    const { transport, entries } = live({ "example-builder.test": { body } });
    const liveRun = await collect(transport);
    const replay = await collect(replayTransport(entries), {
      mode: "replay",
      now: new Date("2026-12-05T08:00:00Z"),
    });
    expect(replay.result.items).toEqual(liveRun.result.items);
    expect(replay.result.skipped).toEqual(liveRun.result.skipped);
    // The run happened later. The data did not: it keeps its real collection time.
    expect(replay.result.run.started_at).toBe("2026-12-05T08:00:00Z");
    expect(replay.result.run.collection).toMatchObject({
      mode: "replay",
      collected_at: "2026-11-26T13:00:00Z",
      note: "Replayed from answers recorded on 2026-11-26T13:00:00Z. No request was sent in this run.",
    });
    expect((replay.cases.signals as Record<string, unknown>[])[0]).toMatchObject({
      replayed: true,
      collected_at: "2026-11-26T13:00:00Z",
    });
    expect(replay.cases.week).toBe("2026-W48");
  });

  it("reports a missing recording as missing and invents nothing", async () => {
    const replay = await collect(replayTransport(await record()), {
      mode: "replay",
      competitors: [...ONE, { name: "Other", domains: ["not-recorded.test"] }],
    });
    expect(replay.result.run.collection).toMatchObject({
      requests: 2,
      answers: 1,
      missing_recordings: 1,
      ads_collected: 1,
    });
    expect(replay.result.run.errors).toContain(
      "collect: Google Ads Transparency Center, Other (not-recorded.test): no recorded answer for this request; nothing was collected for it",
    );
    expect((replay.cases.signals as { competitor: string }[]).every((s) => s.competitor === "TestCo")).toBe(
      true,
    );
  });

  it("does not match a recording made for another day", async () => {
    const replay = await collect(replayTransport(await record()), {
      mode: "replay",
      collectedAt: new Date("2026-11-27T13:00:00Z"),
    });
    expect(replay.result.run.collection.missing_recordings).toBe(1);
    expect(replay.cases.signals).toEqual([]);
  });

  it("tells requests apart by address and by every form field", () => {
    const a = searchRequest("a.test", "2026-10-01");
    expect(requestKey(a)).toBe(requestKey(searchRequest("a.test", "2026-10-01")));
    expect(requestKey(a)).not.toBe(requestKey(searchRequest("b.test", "2026-10-01")));
    expect(requestKey(a)).not.toBe(requestKey(searchRequest("a.test", "2026-10-02")));
  });

  it("rejects a file that is not a recording, or that lacks the model answers or the memory", () => {
    const whole = { format: 1, collected_at: RECORDED_AT, entries: [], model_calls: [], memory_before: [] };
    expect(readRecording(JSON.stringify(whole))).toEqual({ ...whole, format: undefined });
    for (const broken of [
      "",
      "not json",
      "[]",
      "{}",
      JSON.stringify({ ...whole, format: 2 }),
      JSON.stringify({ ...whole, collected_at: "soon" }),
      JSON.stringify({ ...whole, model_calls: undefined }),
      JSON.stringify({ ...whole, memory_before: undefined }),
    ]) {
      expect(readRecording(broken), broken).toBeNull();
    }
  });
});

describe("recording and replaying model answers", () => {
  const transport = async () => ({
    kind: "response" as const,
    response: { status: 200, fetched_at: RECORDED_AT, body: answerBody([1, 2, 3].map(testAd)) },
    replayed: false,
  });
  const script = () =>
    fakeModelForTests({
      read: (url) => reading(`Ad text ${url.split("/").at(-1)}`, "An angle."),
      group: () => ({
        groups: [
          { label: "One shared angle.", members: [1, 2] },
          { label: "Another angle.", members: [3] },
        ],
      }),
    });

  async function liveThenReplay(edit: (calls: RecordedModelCall[]) => RecordedModelCall[] = (c) => c) {
    const calls: RecordedModelCall[] = [];
    const live = await collect(transport, { model: recordingModel(script(), calls, () => NOW) });
    const replay = await collect(transport, {
      model: replayModel(MODEL_ID, edit(JSON.parse(JSON.stringify(calls)))),
      mode: "replay",
      now: new Date("2026-12-05T08:00:00Z"),
    });
    return { calls, live, replay };
  }

  it("records every model answer with the model, the prompt version and what was asked", async () => {
    const { calls } = await liveThenReplay();
    expect(calls.map((c) => c.step)).toEqual(["read_ad", "read_ad", "read_ad", "group_angles"]);
    for (const call of calls) {
      expect(call).toMatchObject({
        model: "claude-haiku-5-5",
        prompt_version: PROMPT_VERSION,
        answered_at: "2026-11-26T13:00:00Z",
      });
    }
    expect(calls[0]?.input).toEqual({ image_url: image(1) });
    expect(calls[0]?.answer).toMatchObject({
      kind: "ok",
      value: { visible_text: "Ad text 1001" },
      usage: FAKE_USAGE,
      cost_usd: 0.0001,
    });
  });

  it("replays to the same items with no model call, and reports the recorded cost as recorded", async () => {
    const { live, replay } = await liveThenReplay();
    expect(live.result.items.length).toBe(2);
    expect(replay.result.items).toEqual(live.result.items);
    expect(replay.result.skipped).toEqual(live.result.skipped);
    expect(live.result.run.cost_usd).toBe(0.0004);
    expect(live.result.run.model.note).toBe(
      "4 model call(s) were made in this run. cost_usd is their metered cost, from the token counts each answer reported.",
    );
    expect(replay.result.run.cost_usd).toBe(0.0004);
    expect(replay.result.run.model).toMatchObject({
      mode: "replay",
      read_calls: 3,
      group_calls: 1,
      answered: 4,
      missing: 0,
    });
    expect(replay.result.run.model.note).toBe(
      "Replayed from model answers recorded on 2026-11-26T13:00:00Z. No model call was made in this run. cost_usd is the recorded cost of the original run, not a cost of this replay.",
    );
  });

  it("reports a missing reading as missing: that ad is skipped and nothing is filled in", async () => {
    const { replay } = await liveThenReplay((calls) =>
      calls.filter((c) => JSON.stringify(c.input) !== JSON.stringify({ image_url: image(2) })),
    );
    expect(replay.result.run.model.missing).toBeGreaterThanOrEqual(1);
    expect(reasonOf(replay.result, "CR00000000000000000002")).toBe(
      "The recording holds no model answer for this ad's image, so its words are not known. Nothing was filled in.",
    );
    expect(
      misplaced(
        [1, 2, 3].map((n) => `CR0000000000000000000${n}`),
        replay.result,
      ),
    ).toEqual([]);
  });

  it("does not reuse an answer recorded for another model or another prompt version", async () => {
    for (const edit of [
      (calls: RecordedModelCall[]) => calls.map((c) => ({ ...c, model: "claude-haiku-4-5" })),
      (calls: RecordedModelCall[]) => calls.map((c) => ({ ...c, prompt_version: "an-older-version" })),
    ]) {
      const { replay } = await liveThenReplay(edit);
      expect(replay.result.run.model).toMatchObject({ answered: 0, missing: 3, cost_usd: 0 });
      expect(replay.result.items).toEqual([]);
    }
  });

  it("replays a recorded failure as the same failure", async () => {
    const calls: RecordedModelCall[] = [];
    const refusing = fakeModelForTests({ read: () => failed("refused", true) });
    await enrichSignals(
      [imageAd("a", 1)],
      recordingModel(refusing, calls, () => NOW),
    );
    const again = await enrichSignals([imageAd("a", 1)], replayModel(MODEL_ID, calls));
    const result = runResult(JSON.stringify(cases(again.signals)), { now: NOW });
    expect(reasonOf(result, "a")).toBe(
      "The model declined to read this ad's image, so its words are not known.",
    );
    expect(again.stats).toMatchObject({ failed: 1, missing: 0, cost_usd: 0.0001 });
  });
});

describe("the replay command", () => {
  const dir = mkdtempSync(join(tmpdir(), "run-replay-"));
  const outputOf = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));

  it("writes an honest empty result when the recording does not exist", async () => {
    const args = ["replay", "--recording", join(dir, "no-such.json"), "--output", join(dir, "none.json")];
    expect(await main(args, testIo([]))).toBe(1);
    expect(outputOf("none.json")).toMatchObject({
      items: [],
      skipped: [],
      run: { errors: ["replay: the recording could not be opened; nothing could be read"] },
    });
  });

  it("refuses a file that is not a recording", async () => {
    const args = [
      "replay",
      "--recording",
      join(REPO_ROOT, "package.json"),
      "--output",
      join(dir, "bad.json"),
    ];
    expect(await main(args, testIo([]))).toBe(1);
    expect(outputOf("bad.json").run.errors).toEqual([
      "replay: the file is not a recording made by this app; nothing could be replayed",
    ]);
  });

  it("labels itself as a replay, and ends with 1 when the recording lacks answers the run needs", async () => {
    const { transport, entries } = live({ "example-builder.test": { body: answerBody([testAd(1)]) } });
    await collect(transport);
    const file = join(dir, "no-model-answers.json");
    writeFileSync(
      file,
      JSON.stringify({ format: 1, collected_at: RECORDED_AT, entries, model_calls: [], memory_before: [] }),
    );
    const lines: string[] = [];
    expect(
      await main(["replay", "--recording", file, "--output", join(dir, "partial.json")], testIo(lines)),
    ).toBe(1);
    expect(lines[0]).toBe(`REPLAY of answers recorded on ${RECORDED_AT}. No request was sent.`);
    // The real competitors are asked about; this recording holds an answer for none of them.
    expect(outputOf("partial.json").run.health.status).toBe("incomplete");
  });

  it("needs --recording", async () => {
    expect(await main(["replay", "--output", join(dir, "x.json")], testIo([]))).toBe(2);
  });
});
