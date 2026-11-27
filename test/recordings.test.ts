// The recorded live run in recordings/: real answers from the source and from the model,
// replayed with no key and no network. This is the proof that the whole pipeline runs on
// real data.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectAndRun } from "../src/collect/collect.ts";
import { replayTransport } from "../src/collect/transport.ts";
import { MODEL_ID } from "../src/model/prompts.ts";
import { replayModel } from "../src/model/recorded.ts";
import { type Recording, readRecording } from "../src/recording.ts";
import { misplaced, REPO_ROOT } from "./helpers.ts";

const FOLDER = join(REPO_ROOT, "recordings");
/** The recorded live run: 27 November 2026, 09:17 UTC. It started with an empty memory. */
const RECORDED_RUN = "google-ads-transparency-2026-11-27T09-17-13Z.json";
const ERROR_PAGE =
  "The source gave an image of an error page in place of this ad, so there is nothing to use.";

const load = (name: string) => readRecording(readFileSync(join(FOLDER, name), "utf8")) as Recording;
const replay = (recording: Recording, over: { now?: string; memory?: unknown } = {}) =>
  collectAndRun({
    transport: replayTransport(recording.entries),
    model: replayModel(MODEL_ID, recording.model_calls),
    mode: "replay",
    now: new Date(over.now ?? "2026-12-01T09:00:00Z"),
    collectedAt: new Date(recording.collected_at),
    memory: over.memory ?? recording.memory_before,
  });

describe("every recording in the repository", () => {
  for (const name of readdirSync(FOLDER).filter((file) => file.endsWith(".json"))) {
    it(`${name}: carries no login data or key, and replays with every id accounted for`, async () => {
      const text = readFileSync(join(FOLDER, name), "utf8");
      const recording = load(name);
      expect(JSON.parse(text).client).toBe("ads-research-script/0.1");
      for (const entry of recording.entries) {
        expect(Object.keys(entry.request).sort()).toEqual(["form", "method", "url"]);
        expect(new URL(entry.request.url).hostname).toBe("adstransparency.google.com");
        expect(Object.keys(entry.request.form)).toEqual(["f.req"]);
      }
      expect(text).not.toMatch(/authorization|set-cookie|x-api-key|sk-ant-|[\w.+-]+@[\w-]+\.[a-z]{2,}/i);

      const run = await replay(recording);
      expect(run.result.run.collection).toMatchObject({ mode: "replay", missing_recordings: 0 });
      const signals = run.cases.signals as { id: string; replayed: boolean }[];
      expect(
        misplaced(
          signals.map((s) => s.id),
          run.result,
        ),
      ).toEqual([]);
      expect(signals.every((s) => s.replayed)).toBe(true);
    });
  }
});

describe("the recorded live run, of 27 November 2026", () => {
  const recording = load(RECORDED_RUN);

  it("holds every model answer of the run, and started with an empty memory", () => {
    const steps = recording.model_calls.map((call) => call.step);
    expect(steps.filter((step) => step === "read_ad").length).toBe(158);
    expect(steps.filter((step) => step === "group_angles").length).toBe(3);
    for (const call of recording.model_calls) {
      expect(call.model).toBe("claude-haiku-5-5");
      expect((call.answer as { kind: string }).kind).toBe("ok");
    }
    expect(recording.memory_before).toEqual([]);
  });

  it("replays in full: no answer missing, the recorded cost, and labeled as a replay", async () => {
    const run = await replay(recording, { now: "2027-01-15T10:00:00Z" });
    const { model, collection, health } = run.result.run;
    expect(collection).toMatchObject({ mode: "replay", requests: 5, answers: 5, ads_collected: 174 });
    expect(model).toMatchObject({
      mode: "replay",
      read_calls: 158,
      group_calls: 3,
      answered: 161,
      failed: 0,
      missing: 0,
      ads_read: 158,
      angles_found: 35,
    });
    expect(run.result.run.cost_usd).toBe(0.040397);
    expect(health).toEqual({ status: "ok", problems: [] });
    // The run happens later. The data keeps its real collection time and week.
    expect(run.result.run.started_at).toBe("2027-01-15T10:00:00Z");
    expect(collection.collected_at).toBe("2026-11-27T09:17:13Z");
    expect(run.cases.week).toBe("2026-W48");
  });

  it("gives eight items, at most three per competitor, and lists the other angles past the bar as known", async () => {
    const { result } = await replay(recording);
    expect(result.items.map((i) => [i.competitor, i.ads_in_angle, i.days_running])).toEqual([
      ["Lovable", 22, 154],
      ["Lovable", 33, 310],
      ["Lovable", 3, 144],
      ["Replit", 3, 56],
      ["Replit", 2, 56],
      ["Replit", 2, 93],
      ["Bolt", 9, 193],
      ["Bolt", 14, 192],
    ]);
    for (const item of result.items) {
      expect(item).toMatchObject({ confidence: 0.48, text_source: "machine_read", expected_cpa: null });
      expect(item.ad_url).toMatch(
        /^https:\/\/adstransparency\.google\.com\/advertiser\/AR\d+\/creative\/CR\d+\?region=anywhere$/,
      );
      expect(item.ad_image_url).toMatch(/^https:\/\/tpc\.googlesyndication\.com\/archive\/simgad\/\d+$/);
      // What the model wrote uses no word of prediction.
      expect(/predict|forecast|expected to perform/i.test(`${item.angle} ${item.why}`)).toBe(false);
    }
    expect(result.run.memory).toMatchObject({
      outcome: "new_items",
      new_items: 8,
      listed_as_known: 19,
      left_for_later: 0,
    });
  });

  it("says that the source has more Lovable ads than were collected", async () => {
    expect((await replay(recording)).result.run.errors[0]).toBe(
      "collect: Google Ads Transparency Center, Lovable (lovable.dev): the source reports between 1000 and 2000 matching ads; only the first 100, in the source's order, were collected",
    );
  });

  it("skips the 'ad' whose image at the source is a picture of an error page", async () => {
    const { result } = await replay(recording);
    expect(result.skipped.filter((s) => s.reason === ERROR_PAGE).length).toBe(1);
    for (const item of result.items) expect(item.ad_text).not.toMatch(/That's an error/);
  });

  it("found no ad image with text addressed to an AI, and withheld no angle sentence", async () => {
    const run = await replay(recording);
    const signals = run.cases.signals as Record<string, unknown>[];
    expect(signals.filter((s) => s.flagged_addressed_to_ai === true)).toEqual([]);
    expect(run.result.run.errors.filter((e) => e.includes("angle statement"))).toEqual([]);
  });

  it("reports a source answer or a model answer that the recording has lost as missing, and fills nothing in", async () => {
    const lostSource = await replay({ ...recording, entries: recording.entries.slice(1) });
    expect(lostSource.result.run.collection).toMatchObject({
      requests: 5,
      answers: 4,
      missing_recordings: 1,
    });
    expect(lostSource.result.run.errors[0]).toBe(
      "collect: Google Ads Transparency Center, Lovable (lovable.dev): no recorded answer for this request; nothing was collected for it",
    );
    expect(
      (lostSource.cases.signals as { competitor: string }[]).some((s) => s.competitor === "Lovable"),
    ).toBe(false);

    const lostModel = await replay({ ...recording, model_calls: [] });
    expect(lostModel.result.items).toEqual([]);
    expect(lostModel.result.run.model).toMatchObject({ missing: 158, answered: 0, cost_usd: 0 });
    expect(lostModel.result.run.health.status).toBe("incomplete");
    expect(
      misplaced(
        (lostModel.cases.signals as { id: string }[]).map((s) => s.id),
        lostModel.result,
      ),
    ).toEqual([]);
  });

  it("is quiet when replayed with the memory of its own result: nothing is sent twice, and nothing was queued", async () => {
    const first = await replay(recording);
    const again = await replay(recording, { memory: first.memory });
    expect(again.result.items).toEqual([]);
    expect(again.result.run.memory).toMatchObject({
      outcome: "nothing_new",
      already_reported: 8,
      already_known: 19,
    });
    expect(again.memory).toEqual(first.memory);
  });
});

describe("the two later runs of 27 November, after the fix for the source's changing slice", () => {
  // The source gave a different 100 of Lovable's ads in each run. Ads that had run since
  // September, missed by the first slice, were reported as new. Each started before the first
  // check had ever happened, so they are known, not new.
  for (const name of [
    "google-ads-transparency-2026-11-27T10-54-16Z.json",
    "google-ads-transparency-2026-11-27T11-34-39Z.json",
  ]) {
    it(`${name}: reports nothing new, and says why each old angle is not new`, async () => {
      const run = await replay(load(name));
      expect(run.result.items).toEqual([]);
      expect(run.result.run.memory.outcome).toBe("nothing_new");
      const missed = run.result.skipped.filter((s) => s.reason.includes("That check did not see it."));
      expect(missed.length).toBeGreaterThan(0);
      for (const entry of missed) {
        expect(entry.reason).toMatch(
          /^Not new: .* first checked, on 27 November 2026\. That check did not see it\./,
        );
      }
    });
  }
});
