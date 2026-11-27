// The side file the pages read to name each left-out ad: its words, link, competitor and dates,
// a stable code for why it was left out, and the angle it belongs to in this run.

import { describe, expect, it } from "vitest";
import {
  ad,
  adRunning,
  cases,
  configSecrets,
  engine,
  fixtureText,
  plantedComments,
  windows,
} from "./helpers.ts";

const SAMPLE = engine(fixtureText());

describe("the side file", () => {
  it("belongs to its result and has one entry per left-out id, in the same order", () => {
    const { result, details } = SAMPLE;
    expect(details.started_at).toBe(result.run.started_at);
    expect(details.skipped.map((s) => s.id)).toEqual(result.skipped.map((s) => s.id));
    expect(Object.fromEntries(details.skipped.map((s) => [s.id, s.code]))).toEqual({
      "pr-401": "outside_problem",
      "pr-402": "outside_problem",
      "ad-118": "too_new",
      "sg-301": "outside_problem",
      "sg-302": "outside_problem",
      "sg-303": "outside_problem",
      "sg-304": "outside_problem",
    });
  });

  it("puts the two reports of one event in one group, so a page shows them as one row", () => {
    const group = (id: string) => SAMPLE.details.skipped.find((s) => s.id === id)?.group;
    expect(group("sg-301")).toBe(group("sg-302"));
    expect(group("sg-301")).not.toBe(group("sg-303"));
    const event = SAMPLE.details.groups.find((g) => g.group === group("sg-301"));
    expect(event).toMatchObject({
      ids: ["sg-301", "sg-302"],
      outcome: "outside_problem",
      competitor: "Replit",
    });
  });

  it("names every ad by its first words, link and dates", () => {
    expect(SAMPLE.details.ads.map((a) => [a.id, a.competitor, a.words, a.first_seen, a.last_seen])).toEqual([
      ["ad-117", "Lovable", "Build an app in a weekend. No code.", "2026-08-02", "2026-10-19"],
      ["ad-118", "Lovable", "Ship your MVP before Monday.", "2026-10-17", "2026-10-19"],
    ]);
    const ad118 = SAMPLE.details.ads.find((a) => a.id === "ad-118");
    expect(ad118?.group).toBe(SAMPLE.details.skipped.find((s) => s.id === "ad-118")?.group);
    expect(ad118?.group).not.toBeNull();
  });

  it("gives one group per angle, with one outcome, its dates and every one of its ads", () => {
    const grouped = [1, 2, 3].map((n) =>
      ad(`g${n}`, { first_seen: "2026-10-01", last_seen: "2026-10-19", text: `Ad ${n}`, angle_group: "x" }),
    );
    const { details } = engine(cases(grouped));
    expect(details.groups).toEqual([
      {
        group: details.skipped[0]?.group,
        competitor: "Lovable",
        angle: null,
        ids: ["g1", "g2", "g3"],
        first_seen: "2026-10-01",
        last_seen: "2026-10-19",
        days: 18,
        outcome: "too_new",
        on: null,
      },
    ]);
    expect(new Set(details.skipped.map((s) => s.group)).size).toBe(1);
  });

  it("gives the date an angle was reported, so a page can say it", () => {
    const first = engine(cases([adRunning("a", 78)]), { now: new Date("2026-10-26T06:00:00Z") });
    const second = engine(cases([adRunning("a", 78)]), {
      now: new Date("2026-10-27T06:00:00Z"),
      memory: first.memory,
    });
    expect(first.details.groups[0]?.outcome).toBe("item");
    expect(second.details.groups[0]).toMatchObject({ outcome: "already_reported", on: "2026-10-26" });
  });

  it("does not quote an ad it could not use, and holds nothing planted and no secret", () => {
    const hostile = engine(
      cases([
        adRunning("hidden", 78, { text: "Build fast. <!-- unseen words here -->" }),
        { id: "x", type: "ad" },
      ]),
    );
    expect(hostile.details.ads.find((a) => a.id === "x")?.words).toBeNull();
    expect(JSON.stringify(hostile.details)).not.toContain("unseen words");
    const text = JSON.stringify(SAMPLE.details).toLowerCase();
    for (const secret of configSecrets()) expect(text).not.toContain(secret.toLowerCase());
    for (const comment of plantedComments()) {
      for (const window of windows(comment, 16)) expect(text.includes(window)).toBe(false);
    }
  });
});
