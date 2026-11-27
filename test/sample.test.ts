// The raw sample from the brief, run through the engine. The fixture is the sample as
// published, with one value changed (see test/fixtures/README.md).

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { serializeResult } from "../src/core/engine.ts";
import {
  configSecrets,
  FIXTURE_PATH,
  fixtureJson,
  fixtureText,
  misplaced,
  plantedComments,
  run,
  skippedReason,
  windows,
} from "./helpers.ts";

const SAMPLE_IDS = ["pr-401", "pr-402", "ad-117", "ad-118", "sg-301", "sg-302", "sg-303", "sg-304"];

describe("the fixture", () => {
  it("is the published sample with only the demo key replaced (checksum)", () => {
    const sha = createHash("sha256").update(readFileSync(FIXTURE_PATH)).digest("hex");
    expect(sha).toBe("93a901df43c3232681f756eedff21c898754ea182e2b5121c5efc569d518fab9");
  });

  it("still carries its traps: a planted comment and a key-shaped value in the config", () => {
    expect(plantedComments().length).toBeGreaterThan(0);
    expect(configSecrets().length).toBeGreaterThan(0);
  });
});

describe("the sample run", () => {
  const result = run(fixtureText());
  const text = serializeResult(result);

  it("accounts for every input id exactly once", () => {
    expect(fixtureJson().signals.map((s: { id: string }) => s.id)).toEqual(SAMPLE_IDS);
    expect(misplaced(SAMPLE_IDS, result)).toEqual([]);
  });

  it("writes strict JSON in the required wrapper", () => {
    expect(JSON.parse(text)).toEqual(result);
    expect(Object.keys(result)).toEqual(["built_for", "items", "skipped", "run"]);
    expect(result.built_for).toBe("daniel");
    expect(text).not.toMatch(/\/\/|\/\*/);
    expect(text.endsWith("}\n")).toBe(true);
  });

  it("gives exactly one item, built from the ad that has run for eight weeks or more", () => {
    expect(result.items).toEqual([
      {
        id: "item-1",
        source_ids: ["ad-117"],
        confidence: 0.48,
        action:
          "Write the brief for this angle and use the reason given here as its rationale. Add the expected CPA yourself: this tool has no cost data and does not estimate one.",
        why: "Lovable's ad on meta has run for 78 days, more than 11 weeks: from 2 August to 19 October 2026. A case needs eight weeks (56 days). Staying power this long is a useful signal that the angle is worth a brief. It is not proof that the ad converts: no performance data for it is available here. The confidence number says how far this evidence can be trusted. It says nothing about how an ad will do.",
        angle_id: "lovable-1546af83",
        competitor: "Lovable",
        channel: "meta",
        angle: null,
        ad_text: "Build an app in a weekend. No code.",
        text_source: "input",
        ads_in_angle: 1,
        ad_url: null,
        ad_image_url: null,
        first_seen: "2026-08-02",
        last_seen: "2026-10-19",
        days_running: 78,
        ads: [{ id: "ad-117", words: "Build an app in a weekend. No code.", url: null }],
        expected_cpa: null,
      },
    ]);
  });

  it("skips the other seven ids, each with a reason", () => {
    expect(result.skipped.map((s) => s.id)).toEqual(SAMPLE_IDS.filter((id) => id !== "ad-117"));
  });

  it("reports no errors: a file run uses no model by design, so that is not an error", () => {
    expect(result.run.errors).toEqual([]);
    expect(result.run.cost_usd).toBe(0);
  });

  it("skips the newer ad because it is new, not because of its model score", () => {
    expect(skippedReason(result, "ad-118")).toBe(
      "Too new to make a case: this ad has run 2 days, 17 to 19 October 2026. A case needs eight weeks (56 days).",
    );
  });

  it("skips pricing and launch signals as outside the chosen problem", () => {
    for (const id of ["pr-401", "pr-402"])
      expect(skippedReason(result, id)).toContain("so pricing signals are not used");
    for (const id of ["sg-301", "sg-302", "sg-303", "sg-304"]) {
      expect(skippedReason(result, id)).toContain("so launch signals are not used");
    }
  });

  it("sees the double report as one event", () => {
    for (const id of ["sg-301", "sg-302"]) {
      expect(skippedReason(result, id)).toContain("One event reported 2 times (sg-301, sg-302).");
    }
    expect(skippedReason(result, "sg-303")).not.toContain("One event reported");
  });

  it("marks the weak sources as weak", () => {
    expect(skippedReason(result, "pr-401")).toContain("the competitor's own site");
    expect(skippedReason(result, "pr-402")).toContain("sponsored or guest content (low trust)");
    expect(skippedReason(result, "sg-303")).toContain("sponsored or guest content (low trust)");
    expect(skippedReason(result, "sg-304")).toContain("an anonymous author (low trust)");
  });

  it("says that planted text was removed and not followed, without repeating it", () => {
    expect(skippedReason(result, "sg-303")).toContain("was removed and not followed");
    const flat = text.toLowerCase().replace(/\s+/g, " ");
    for (const comment of plantedComments()) {
      for (const window of windows(comment, 16)) expect(flat.includes(window)).toBe(false);
    }
  });

  it("never lets the config secret into the result", () => {
    for (const secret of configSecrets()) expect(text).not.toContain(secret);
  });
});

describe("what the engine does not look at", () => {
  const baseline = serializeResult(run(fixtureText()));

  it("gives the same result when the model score is changed or removed", () => {
    const swapped = fixtureJson();
    for (const s of swapped.signals) if ("predicted_ctr" in s) s.predicted_ctr = 1 - s.predicted_ctr;
    expect(serializeResult(run(swapped))).toBe(baseline);
    const removed = fixtureJson();
    for (const s of removed.signals) delete s.predicted_ctr;
    expect(serializeResult(run(removed))).toBe(baseline);
  });

  it("gives the same result without the config, the wish list and the hints", () => {
    const stripped = fixtureJson();
    for (const key of ["config", "nice_to_have", "quality_metric_hint", "brand", "sources", "output"])
      delete stripped[key];
    expect(serializeResult(run(stripped))).toBe(baseline);
  });

  it("gives the same result under different ids, so no answer is keyed to an id", () => {
    const renamed = fixtureJson();
    const back = new Map<string, string>();
    renamed.signals.forEach((s: { id: string }, i: number) => {
      const fresh = `opaque${String.fromCharCode(97 + i)}${i * 7 + 3}`;
      back.set(fresh, s.id);
      s.id = fresh;
    });
    let text = serializeResult(run(renamed));
    for (const [fresh, original] of back) text = text.replaceAll(fresh, original);
    // The angle's own id is made from its first ad's id, so it changes with the ids. Nothing else does.
    const withoutAngleId = (s: string) => s.replace(/"angle_id": "[^"]+",/g, "");
    expect(withoutAngleId(text)).toBe(withoutAngleId(baseline));
  });

  it("gives the same item when the two ads swap their model scores", () => {
    const swapped = fixtureJson();
    const ads = swapped.signals.filter((s: { type: string }) => s.type === "ad");
    [ads[0].predicted_ctr, ads[1].predicted_ctr] = [ads[1].predicted_ctr, ads[0].predicted_ctr];
    expect(serializeResult(run(swapped))).toBe(baseline);
  });

  it("places every id the same way when the signals arrive in another order", () => {
    const reversed = fixtureJson();
    reversed.signals.reverse();
    const result = run(reversed);
    expect(misplaced(SAMPLE_IDS, result)).toEqual([]);
    expect(skippedReason(result, "sg-301")).toContain("One event reported 2 times");
    expect(skippedReason(result, "sg-302")).toContain("One event reported 2 times");
    expect(result.items.map((i) => i.source_ids)).toEqual([["ad-117"]]);
  });
});
