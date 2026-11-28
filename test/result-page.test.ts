// The result page, as the recipient reads it: what it shows, and what it says when things are wrong.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { renderResultPage, STALE_AFTER_HOURS } from "../src/site/result-page.ts";
import { readDetails, readReported } from "../src/site/view.ts";
import { REPO_ROOT } from "./helpers.ts";
import { item, logLine, ROOT, result, textOf } from "./page-helpers.ts";

// ── what Daniel sees ────────────────────────────────────────────────────────

describe("the result page", () => {
  const html = renderResultPage(result({ items: [item()] }), [logLine()], ROOT);
  const text = textOf(html);

  it("shows each angle closed to one row, and opening to its facts, reason, next step, link and image", () => {
    expect(html).toContain('<details class="card angle">');
    for (const piece of [
      "1 new angle",
      "Competitor · Lovable Build an app without code. 78 days",
      "Running 78 days over 11 weeks",
      "First seen 2 Aug 2026",
      "Last seen 19 Oct 2026",
      "Ads 2",
      "Seen on Google",
      "Next step action Write the brief for this angle.",
      "Why this is a case why Lovable has run this angle for 78 days.",
      "The ad's own words Build an app in a weekend",
      "All ads in this angle source_ids 2 “Build an app in a weekend” and 1 more ad Ad ids · 2 CR1 CR2",
    ]) {
      expect(text, piece).toContain(piece);
    }
    expect(html).toContain(
      'href="https://adstransparency.google.com/advertiser/AR1/creative/CR1?region=anywhere"',
    );
    // The ad is a thumbnail that opens, with one click or key, to the same image at full size.
    expect(html).toContain(
      '<details class="shot"><summary><img src="https://tpc.googlesyndication.com/archive/simgad/123"',
    );
    expect(html.match(/<img /g)?.length).toBe(1);
  });

  it("keeps every long text closed under a short label", () => {
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html.match(/<details class="fold">/g)?.length).toBe(4);
    expect(html.match(/<details class="card angle">/g)?.length).toBe(1);
  });

  it("offers the rationale to copy, with a button that appears only when the script runs", () => {
    expect(html).toContain('<p id="why-1">Lovable has run this angle for 78 days.</p>');
    expect(html).toContain(
      '<button type="button" class="btn main" data-copy="why-1" aria-live="polite" hidden>Copy the rationale</button>',
    );
  });

  it("shows how the confidence number was made, as the code makes it", () => {
    expect(text).toContain(
      "How far to trust this confidence 0.48 0.8 ad library record × 0.6 staying power is a signal, not proof = 0.48",
    );
    expect(text).toContain("Trust in the evidence, not a score of the ad");
    // A number the rule does not make is shown without a worked line it did not come from.
    const other = textOf(renderResultPage(result({ items: [item({ confidence: 0.3 })] }), [], ROOT));
    expect(other).toContain("Confidence 0.30 is the trust in the source times the strength of the rule.");
    expect(other).not.toContain("× 0.6");
  });

  it("names each part with the brief's own field name", () => {
    const named = result({ items: [item()], skipped: [{ id: "x", reason: "Too new." }], errors: ["a note"] });
    named.built_for = "daniel";
    const page = textOf(renderResultPage(named, [], ROOT));
    for (const name of [
      "built_for: daniel",
      "action",
      "why",
      "confidence",
      "source_ids",
      "skipped",
      "run.errors",
    ]) {
      expect(page, name).toContain(name);
    }
  });

  it("says once per angle which words were written or read by a model", () => {
    expect(text).toContain(
      "Read by AI · check the ad An AI model wrote the angle line and read the ad's words from its image. Check them against the ad.",
    );
    expect(text.split("AI model").length - 1).toBe(1);
    const fromInput = textOf(
      renderResultPage(result({ items: [item({ text_source: "input", angle: null })] }), [], ROOT),
    );
    expect(fromInput).not.toContain("Read by AI");
    expect(fromInput).toContain("Angle not named");
  });

  it("without the side file, shows each reason as it is, with its ids, behind one click", () => {
    const page = renderResultPage(
      result({
        skipped: [
          { id: "a", reason: "Too new: seen since 2026-10-17." },
          { id: "b", reason: "Too new: seen since 2026-10-17." },
          { id: "c", reason: "Outside the chosen problem." },
        ],
      }),
      [],
      ROOT,
    );
    expect(page).not.toMatch(/<details[^>]*\sopen/);
    expect(textOf(page)).toContain(
      "Left out, and why skipped 3 Too new: seen since 17 Oct 2026. Ad ids · 2 a b Outside the chosen problem. Ad ids · 1 c",
    );
  });

  describe("with the side file", () => {
    const view = result({
      started_at: "2026-11-27T11:34:39Z",
      items: [
        item({
          ads: [
            { id: "CR1", words: "Build an app", url: "https://adstransparency.google.com/a/CR1" },
            { id: "CR2", words: null, url: "javascript:alert(1)" },
          ],
        }),
      ],
      skipped: [
        { id: "t1", reason: "Too new." },
        { id: "k1", reason: "Known." },
        { id: "k2", reason: "Known." },
        { id: "r1", reason: "Reported." },
        { id: "n1", reason: "No image." },
      ],
    });
    const ad = (id: string, group: string | null, words: string | null) => ({
      id,
      competitor: "Lovable",
      words,
      url: `https://adstransparency.google.com/a/${id}`,
      first_seen: "2026-09-10",
      last_seen: "2026-11-27",
      group,
    });
    const group = (
      name: string,
      angle: string,
      ids: string[],
      outcome: string,
      days: number,
      on: string | null,
    ) => ({
      group: name,
      competitor: "Lovable",
      angle,
      ids,
      first_seen: "2026-09-10",
      last_seen: "2026-11-27",
      days,
      outcome,
      on,
    });
    const details = {
      format: 1,
      started_at: "2026-11-27T11:34:39Z",
      ads: [
        ad("t1", "g-t", "Ship tonight"),
        ad("k1", "g-k", "Own your code"),
        ad("k2", "g-k", null),
        ad("r1", "g-r", "Invoices"),
        ad("n1", null, null),
      ],
      groups: [
        group("g-t", "Speed angle.", ["t1"], "too_new", 30, null),
        group("g-k", "Ownership angle.", ["k1", "k2"], "known", 104, "2026-11-27"),
        group("g-r", "Invoicing angle.", ["r1"], "already_reported", 78, "2026-11-26"),
      ],
      skipped: [
        { id: "t1", code: "too_new", group: "g-t" },
        { id: "k1", code: "known", group: "g-k" },
        { id: "k2", code: "known", group: "g-k" },
        { id: "r1", code: "already_reported", group: "g-r" },
        { id: "n1", code: "no_image", group: null },
      ],
    };
    const page = (d: unknown) => renderResultPage(view, [], { root: "", details: readDetails(d, view) });

    it("groups left-out ads by reason in Daniel's order, one row per angle, with the date that matters", () => {
      const html = page(details);
      const words = textOf(html);
      expect(words).toContain(
        "Already reported 1 Invoicing angle. AI-written Lovable · 1 ad · 78 days · reported 26 Nov 2026 Ads · 1 “Invoices” r1",
      );
      expect(words).toContain(
        "Already running at the first check 2 Ownership angle. AI-written Lovable · 2 ads · 104 days · first checked 27 Nov 2026 Ads · 2 “Own your code” k1 Open the ad k2",
      );
      expect(words).toContain(
        "Under eight weeks so far 1 Speed angle. AI-written Lovable · 1 ad · 30 days · first seen 10 Sep 2026",
      );
      expect(words).toContain(
        "No image to read 1 Ad with no readable text Lovable · 1 ad · first seen 10 Sep 2026",
      );
      const at = [
        "Already reported",
        "Already running at the first check",
        "Under eight weeks so far",
        "No image to read",
      ].map((label) => words.indexOf(label));
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      expect(words).not.toContain("Reported.");
      expect(html).toContain(
        '<a href="https://adstransparency.google.com/a/r1" rel="noopener noreferrer nofollow">“Invoices”</a>',
      );
    });

    it("names the ads of an angle on its card, linking only through the guard", () => {
      const html = page(details);
      expect(textOf(html)).toContain("All ads in this angle source_ids 2 “Build an app” CR1 CR2");
      expect(html).toContain('<a href="https://adstransparency.google.com/a/CR1"');
      expect(html).not.toContain("javascript:");
    });

    it("never shows details that belong to another run or to other ids", () => {
      for (const stale of [
        { ...details, started_at: "2026-11-26T09:00:00Z" },
        { ...details, skipped: details.skipped.slice(1) },
        { ...details, format: 2 },
      ]) {
        const words = textOf(page(stale));
        expect(words).not.toContain("Invoicing angle.");
        expect(words).toContain("Reported. Ad ids · 1 r1");
      }
    });
  });

  it("puts the counts of earlier angles behind one details control, in plain words", () => {
    const view = result({ items: [item()], summary: "x" });
    view.run.memory = { text: "x", already_reported: 19, already_known: 10, listed_as_known: 2 };
    const page = textOf(renderResultPage(view, [], ROOT));
    expect(page).toContain(
      "Details 19 angles reported in an earlier run, not repeated 12 angles already running when the competitor was first checked, not shown as new",
    );
    expect(page).not.toContain("past the bar");
  });

  it("says plainly when nothing is new", () => {
    const page = textOf(renderResultPage(result(), [], ROOT));
    expect(page).toContain("Nothing new Collected");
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
              competitor: "v0",
              landing_domain: "v0.dev",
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
    // One row per competitor, with its addresses, then what came back; counts are competitors.
    expect(page).toContain("What this run checked 3 competitors");
    expect(page).toContain(
      "Lovable lovable.dev Collected 100 of the 1,000 to 2,000 ads the source has, in its order.",
    );
    expect(page).toContain(
      "v0 v0.app, v0.dev No ads on the source lead to v0.app or v0.dev, so v0 is not covered.",
    );
    expect(page).toContain("Bolt bolt.new No usable answer from the source.");
  });

  it("shows the run's notes for a person: grouped, without what the rows above state, every line one click away", () => {
    const errors = [
      "collect: Google Ads Transparency Center, Lovable (lovable.dev): the source reports between 1000 and 2000 matching ads; only the first 100, in the source's order, were collected",
      "collect: Google Ads Transparency Center, v0: no ads were found under its own landing domains (v0.app, v0.dev), so this run does not cover it",
      "collect: Google Ads Transparency Center, Bolt (bolt.new): 2 entries in the answer could not be read and were left out",
      "signal CR1: the ad's text is an error page, not an ad; skipped",
      "signal CR2: the ad's text is an error page, not an ad; skipped",
      "ads: 3 ad(s) had no text that could be read; each is in skipped with its reason",
      "something without a known prefix",
    ];
    const asked = [
      {
        competitor: "Lovable",
        landing_domain: "lovable.dev",
        ads: 100,
        source_reports_between: [1000, 2000] as [number, number],
        placed_by_other_advertisers: 0,
      },
    ];
    const words = textOf(renderResultPage(result({ errors, asked }), [], ROOT));
    expect(words).toContain(
      "Notes on this run run.errors 4 Bolt (bolt.new): 2 entries in the answer could not be read and were left out. The ad's text is an error page, not an ad. Ad ids · 2 CR1 CR2 3 ad(s) had no text that could be read; each is in skipped with its reason. Something without a known prefix. Every line as written · 7",
    );
    // What the rows above state is not repeated as a note, but stays in the lines as written.
    const notes = words.slice(words.indexOf("Notes on this run"), words.indexOf("Every line as written"));
    expect(notes).not.toContain("matching ads");
    expect(notes).not.toContain("landing domains");
    expect(words).toContain("only the first 100, in the source's order, were collected");
    // Without the rows above, nothing is left out of the notes.
    const alone = textOf(renderResultPage(result({ errors }), [], ROOT));
    expect(alone).toContain(
      "Notes on this run run.errors 6 Lovable (lovable.dev): the source reports between 1000 and 2000",
    );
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
    expect(page).toContain("Could not check everything");
    expect(page).toContain(
      "This run could not check everything So it cannot say whether anything is new. No angle here does not mean nothing changed.",
    );
    expect(page).not.toContain("Nothing new");
    expect(page).toContain("5 of 5 questions to the source got no usable answer.");
    expect(page).toContain("What to do Wait for the next run");
    expect(page).toContain("Do not read this page as all clear.");
  });

  it("an incomplete run that still found items says both", () => {
    const view = result({
      items: [item()],
      health: {
        status: "incomplete",
        problems: ["The model could not be used, so ad images were not read."],
      },
    });
    const page = textOf(renderResultPage(view, [], ROOT));
    expect(page).toContain("1 new angle");
    expect(page).toContain(
      "This run could not check everything The angles below are real, but there may be more.",
    );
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
    const html = renderResultPage(result({ items: [item()] }), log, ROOT);
    const page = textOf(html);
    expect(page).toContain("The latest run failed");
    expect(page).toContain(
      "The run that started on Friday 27 November 2026, 14:00 Israel time did not finish.",
    );
    expect(page).toContain(
      "What follows is from an earlier run, with data collected on Thursday 26 November 2026, 14:34 Israel time.",
    );
    expect(page).toContain("What to do Nothing new can be concluded today.");
    expect(html.indexOf("The latest run failed")).toBeLessThan(html.indexOf("1 new angle"));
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
    expect(html).toContain('<div class="notice warn" id="stale" hidden>');
    const stale = textOf(html);
    expect(stale).toContain("This result is out of date");
    expect(stale).toContain("What to do Use the angles below as a starting point only.");
    // And the page says when the data was collected even with scripts off.
    expect(stale).toContain("Collected Thu 26 Nov 2026, 14:34 Israel time");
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
          querySelectorAll: () => [],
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
    expect(fresh.age?.textContent).toBe(" · 3 hours ago");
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

describe("angles reported in earlier runs", () => {
  const line = (at: string, angle: string) =>
    JSON.stringify({
      reported_at: at,
      collected_at: at,
      source: "Google Ads Transparency Center",
      item: item({ angle }),
    });
  const reported = readReported(
    [
      line("2026-11-25T09:00:00Z", "Older angle."),
      "{ damaged",
      line("2026-11-26T12:34:08Z", "Sent by the run shown."),
    ].join("\n"),
  );

  it("are shown on a day with nothing new, labeled as reported earlier with their date and collection time", () => {
    const html = renderResultPage(result(), [], { root: "", reported });
    const words = textOf(html);
    expect(words).toContain("Nothing new");
    expect(words).toContain("Reported earlier · 1 Sent to you in earlier runs, not new.");
    expect(words).toContain("Competitor · Lovable · reported 25 Nov 2026 Older angle.");
    expect(words).toContain("Collected Wed 25 Nov 2026, 11:00 Israel time");
    expect(html).toContain('<section class="angles" id="reported" aria-label="Reported earlier">');
  });

  it("never repeat the run shown, never count as new, and keep each Copy target its own", () => {
    const html = renderResultPage(result({ items: [item()] }), [], { root: "", reported });
    expect(textOf(html)).not.toContain("Sent by the run shown.");
    expect(textOf(html)).toContain("1 new angle");
    expect(html).toContain('data-copy="why-1"');
    expect(html).toContain('data-copy="why-2"');
  });

  it("read the file loosely, newest first", () => {
    expect(reported.map((r) => r.item.angle)).toEqual(["Sent by the run shown.", "Older angle."]);
  });
});

describe("the Copy button", () => {
  const script = readFileSync(join(REPO_ROOT, "src/site/assets/page.js"), "utf8");
  const press = async (clipboard: unknown) => {
    const fold = { open: false };
    const source = { textContent: "The rationale.", closest: () => fold };
    const button = {
      hidden: true,
      textContent: "Copy",
      dataset: { copy: "why-1" },
      click: () => {},
      addEventListener(_: string, handler: () => void) {
        this.click = handler;
      },
    };
    const selected: unknown[] = [];
    vm.runInNewContext(script, {
      document: {
        documentElement: { dataset: {} },
        getElementById: (id: string) => (id === "why-1" ? source : null),
        querySelectorAll: () => [button],
      },
      navigator: { clipboard },
      window: { getSelection: () => ({ selectAllChildren: (el: unknown) => selected.push(el) }) },
      setTimeout: () => 0,
    });
    expect(button.hidden).toBe(false);
    button.click();
    await new Promise((r) => setImmediate(r));
    return { button, selected, source, fold };
  };

  it("copies the rationale inside the click", async () => {
    const copied: string[] = [];
    const { button } = await press({ writeText: async (t: string) => void copied.push(t) });
    expect(copied).toEqual(["The rationale."]);
    expect(button.textContent).toBe("Copied");
  });

  it("selects the text when the clipboard is refused or missing", async () => {
    for (const clipboard of [undefined, { writeText: () => Promise.reject(new Error("denied")) }]) {
      const { button, selected, source, fold } = await press(clipboard);
      expect(fold.open).toBe(true);
      expect(selected).toEqual([source]);
      expect(button.textContent).toContain("Selected");
    }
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
    expect(page).toContain("Replay Made from recorded answers, not from a live run.");
    expect(page).toContain(
      "Replayed from answers recorded on Thu 26 Nov 2026, 14:34. No request was sent in this run.",
    );
    expect(page).toContain("No model call was made in this run.");
  });
});
