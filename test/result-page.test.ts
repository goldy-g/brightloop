// The result page, as the recipient reads it: what it shows, and what it says when things are wrong.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { renderResultPage, STALE_AFTER_HOURS } from "../src/site/result-page.ts";
import { REPO_ROOT } from "./helpers.ts";
import { item, logLine, ROOT, result, textOf } from "./page-helpers.ts";

// ── what Daniel sees ────────────────────────────────────────────────────────

describe("the result page", () => {
  const html = renderResultPage(
    result({ items: [item()], summary: "1 new item in this run." }),
    [logLine()],
    ROOT,
  );
  const text = textOf(html);

  it("shows each item with its angle, dates, length, reason, next step, link and image", () => {
    for (const piece of [
      "Lovable · google",
      "Build an app without code.",
      "Build an app in a weekend",
      "First seen 2026-08-02",
      "Last seen 2026-10-19",
      "Seen for 78 days",
      "Ads in this angle 2",
      "Lovable has run this angle for 78 days.",
      "Write the brief for this angle.",
      "Built from: CR1 CR2",
    ]) {
      expect(text, piece).toContain(piece);
    }
    expect(html).toContain(
      'href="https://adstransparency.google.com/advertiser/AR1/creative/CR1?region=anywhere"',
    );
    expect(html).toContain('<img src="https://tpc.googlesyndication.com/archive/simgad/123"');
  });

  it("explains the confidence number in plain words, next to the number", () => {
    expect(text).toContain(
      "Confidence: 0.48 of 1. This is how far the evidence can be trusted. It says nothing about how the ad will do.",
    );
    expect(text).toContain("It is not a score of the ad");
  });

  it("says which words were written or read by a model", () => {
    expect(text).toContain("This sentence was written by an AI model from the ad. It can be wrong.");
    expect(text).toContain("Read from the ad's image by an AI model. It can contain mistakes");
    const fromInput = textOf(
      renderResultPage(result({ items: [item({ text_source: "input", angle: null })] }), [], ROOT),
    );
    expect(fromInput).not.toContain("AI model");
    expect(fromInput).toContain("Angle not named");
  });

  it("keeps skipped entries behind one click, grouped by reason, with every id", () => {
    const page = renderResultPage(
      result({
        skipped: [
          { id: "a", reason: "Too new to make a case." },
          { id: "b", reason: "Too new to make a case." },
          { id: "c", reason: "Outside the chosen problem." },
        ],
      }),
      [],
      ROOT,
    );
    expect(page).toContain("<summary>3 signals did not become an item. Show why.</summary>");
    expect(page).not.toMatch(/<details[^>]*\sopen/);
    const words = textOf(page);
    expect(words).toContain("Too new to make a case. 2 signals a b");
    expect(words).toContain("Outside the chosen problem. 1 signal c");
  });

  it("says plainly when nothing is new", () => {
    const page = textOf(
      renderResultPage(
        result({
          summary: "Nothing new in this run: no angle crossed the eight-week bar since it was last reported.",
        }),
        [],
        ROOT,
      ),
    );
    expect(page).toContain(
      "Nothing new in this run: no angle crossed the eight-week bar since it was last reported.",
    );
    expect(page).toContain("Nothing to act on");
    expect(page).toContain("There is nothing to do until a later run reports one.");
  });

  it("shows what the run looked at, and what it could not cover", () => {
    const page = textOf(
      renderResultPage(
        result({
          asked: [
            {
              competitor: "Lovable",
              landing_domain: "lovable.dev",
              ads: 100,
              source_reports_between: [1000, 2000],
              placed_by_other_advertisers: 0,
            },
            {
              competitor: "v0",
              landing_domain: "v0.app",
              ads: 0,
              source_reports_between: null,
              placed_by_other_advertisers: 0,
            },
            {
              competitor: "Bolt",
              landing_domain: "bolt.new",
              ads: null,
              source_reports_between: null,
              placed_by_other_advertisers: 0,
            },
          ],
        }),
        [],
        ROOT,
      ),
    );
    expect(page).toContain(
      "Lovable lovable.dev 100 1000 to 2000 0 Only part of what the source has was collected.",
    );
    expect(page).toContain("v0 v0.app 0 0 The source has no ads for this address.");
    expect(page).toContain("Bolt bolt.new none 0 No usable answer from the source.");
  });
});

// ── what he sees when things are wrong ──────────────────────────────────────

describe("when things are wrong, the page says so and says what he can safely do", () => {
  it("no result yet", () => {
    const page = textOf(renderResultPage(null, [], ROOT));
    expect(page).toContain("No result yet");
    expect(page).toContain("nothing to show and nothing to act on");
  });

  it("a run that could not check everything is never shown as 'nothing new'", () => {
    const view = result({
      summary: "Nothing new in this run: no angle crossed the eight-week bar since it was last reported.",
      health: { status: "incomplete", problems: ["5 of 5 questions to the source got no usable answer."] },
    });
    const page = textOf(renderResultPage(view, [], ROOT));
    expect(page).toContain("This run could not check everything, so it cannot say whether anything is new.");
    expect(page).not.toContain("Nothing new in this run");
    expect(page).toContain("5 of 5 questions to the source got no usable answer.");
    expect(page).toContain('So "no item" does not mean "nothing changed". It means the run does not know.');
    expect(page).toContain("What you can do: wait for the next run");
    expect(page).toContain('Do not read this page as "all clear".');
  });

  it("an incomplete run that still found items says both", () => {
    const view = result({
      items: [item()],
      summary: "1 new item in this run.",
      health: {
        status: "incomplete",
        problems: ["The model could not be used, so ad images were not read."],
      },
    });
    const page = textOf(renderResultPage(view, [], ROOT));
    expect(page).toContain("1 new item in this run. This run could not check everything.");
  });

  it("a failed run is announced first, with the date of the older result shown under it", () => {
    const log = [
      logLine({
        started_at: "2026-11-27T12:00:00Z",
        outcome: "failed",
        summary: "The run stopped before it could finish (TypeError). No result was written.",
      }),
      logLine(),
    ];
    const html = renderResultPage(result({ items: [item()], summary: "1 new item in this run." }), log, ROOT);
    const page = textOf(html);
    expect(page).toContain("The latest run failed");
    expect(page).toContain(
      "The run that started on Friday 27 November 2026, 14:00 Israel time did not finish.",
    );
    expect(page).toContain(
      "The result below is from an earlier run, with data collected on Thursday 26 November 2026, 14:34 Israel time.",
    );
    expect(page).toContain("What you can do: nothing new can be concluded today.");
    expect(html.indexOf("The latest run failed")).toBeLessThan(html.indexOf("1 new item in this run."));
  });

  it("a failed run with no earlier result says there is nothing to show", () => {
    const page = textOf(
      renderResultPage(null, [logLine({ outcome: "failed", summary: "It stopped." })], ROOT),
    );
    expect(page).toContain("The latest run failed");
    expect(page).toContain("There is no earlier result to show.");
    expect(page).toContain("No run has finished, so there is nothing to show.");
  });

  it("an older failure does not hang over a newer good result", () => {
    const log = [
      logLine({ started_at: "2026-11-26T12:34:08Z" }),
      logLine({ started_at: "2026-11-25T12:00:00Z", outcome: "failed" }),
    ];
    expect(textOf(renderResultPage(result(), log, ROOT))).not.toContain("The latest run failed");
  });

  it("a failure older than the result shown is not announced, even when it is the last line in the log", () => {
    // The result on the page was collected after the failed run started, so it is not an "older result".
    const log = [logLine({ started_at: "2026-11-25T12:00:00Z", outcome: "failed", summary: "It stopped." })];
    const page = textOf(renderResultPage(result({ started_at: "2026-11-26T12:34:08Z" }), log, ROOT));
    expect(page).not.toContain("The latest run failed");
  });

  it("carries the collection time so that the reader's browser can say how old the result is", () => {
    const html = renderResultPage(result(), [], ROOT);
    expect(html).toContain(
      `data-collected-at="2026-11-26T12:34:08Z" data-mode="live" data-stale-after-hours="${STALE_AFTER_HOURS}"`,
    );
    expect(html).toContain('<div id="stale" class="banner warn" hidden>');
    const stale = textOf(html);
    expect(stale).toContain("This result is out of date");
    expect(stale).toContain("What you can do: treat the items below as a starting point only.");
    // And the page says when the data was collected even with scripts off.
    expect(stale).toContain("Data collected from the source on Thursday 26 November 2026, 14:34 Israel time");
  });

  it("the script that tells the age shows the notice only for a live result that is too old", () => {
    const script = readFileSync(join(REPO_ROOT, "src/site/assets/page.js"), "utf8");
    const run = (collectedAt: string, mode: string, now: string) => {
      const els: Record<string, { textContent: string; hidden: boolean }> = {
        age: { textContent: "", hidden: false },
        stale: { textContent: "", hidden: true },
        "stale-age": { textContent: "", hidden: false },
      };
      const context = {
        document: {
          documentElement: { dataset: { collectedAt, mode, staleAfterHours: String(STALE_AFTER_HOURS) } },
          getElementById: (id: string) => els[id] ?? null,
        },
        Date: class extends Date {
          static override now() {
            return Date.parse(now);
          }
        },
      };
      vm.runInNewContext(script, context);
      return els;
    };
    const fresh = run("2026-11-26T12:00:00Z", "live", "2026-11-26T15:00:00Z");
    expect(fresh.age?.textContent).toBe("That was 3 hours ago.");
    expect(fresh.stale?.hidden).toBe(true);
    const edge = run("2026-11-26T12:00:00Z", "live", "2026-11-27T13:59:00Z");
    expect(edge.stale?.hidden).toBe(true);
    const old = run("2026-11-26T12:00:00Z", "live", "2026-12-05T12:00:00Z");
    expect(old.stale?.hidden).toBe(false);
    expect(old["stale-age"]?.textContent).toBe("9 days");
    expect(run("2026-11-26T12:00:00Z", "live", "2026-11-27T14:00:00Z")["stale-age"]?.textContent).toBe(
      "26 hours",
    );
    // A replay shows old data on purpose. It is labeled as a replay, not as out of date.
    expect(run("2026-11-26T12:00:00Z", "replay", "2026-12-05T12:00:00Z").stale?.hidden).toBe(true);
    // A reader whose clock is behind gets no claim at all.
    expect(run("2026-11-26T12:00:00Z", "live", "2026-11-26T11:00:00Z").age?.textContent).toBe("");
  });
});

describe("a replay is labeled as a replay", () => {
  it("says so at the top, with when the answers were recorded", () => {
    const page = textOf(
      renderResultPage(
        result({
          mode: "replay",
          collection_note:
            "Replayed from answers recorded on 2026-11-26T12:34:08Z. No request was sent in this run.",
          model_note:
            "Replayed from model answers recorded on 2026-11-26T12:34:08Z. No model call was made in this run.",
        }),
        [],
        ROOT,
      ),
    );
    expect(page).toContain("Replay This page was made from recorded answers, not from a live run.");
    expect(page).toContain(
      "Replayed from answers recorded on 2026-11-26T12:34:08Z. No request was sent in this run.",
    );
    expect(page).toContain("No model call was made in this run.");
  });
});
