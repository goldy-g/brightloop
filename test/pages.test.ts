// The run log page, and that untrusted text never becomes markup on any page.

import { describe, expect, it } from "vitest";
import { esc, httpsLink } from "../src/site/html.ts";
import { renderLogPage } from "../src/site/pages.ts";
import { renderResultPage } from "../src/site/result-page.ts";
import { readLog } from "../src/site/view.ts";
import { item, logLine, ROOT, result, textOf } from "./page-helpers.ts";

// ── the run log ─────────────────────────────────────────────────────────────

describe("the run log page", () => {
  const log = [
    logLine({
      started_at: "2026-11-28T03:00:00Z",
      outcome: "failed",
      summary: "The run stopped before it could finish (Error). No result was written.",
      items: undefined,
      cost_usd: undefined,
      available_at: null,
      run_url: null,
      recording: undefined,
    }),
    logLine({
      started_at: "2026-11-27T03:00:00Z",
      outcome: "incomplete",
      summary: "This run could not check everything.",
      items: 0,
      problems: ["5 of 5 questions to the source got no usable answer."],
    }),
    logLine({
      started_at: "2026-11-26T12:34:08Z",
      trigger: "manual",
      outcome: "nothing_new",
      summary: "Nothing new in this run.",
      items: 0,
    }),
    logLine({ started_at: "2026-11-25T03:00:00Z" }),
  ];
  const html = renderLogPage(log, ROOT);
  const text = textOf(html);

  it("shows when each run started, how it started, its outcome and where the result was made available", () => {
    expect(text).toContain("4 runs, newest first.");
    expect(text).toContain(
      "Wed 25 Nov 2026, 05:00 On its own, by the daily schedule the run's own record New items 1 new item in this run. 1 $0.0211 https://example.test/site/",
    );
    expect(text).toContain("Thu 26 Nov 2026, 14:34 By hand");
    expect(text).toContain("Nothing new Nothing new in this run.");
    expect(text).toContain(
      "Incomplete: could not check everything This run could not check everything. 5 of 5 questions to the source got no usable answer.",
    );
    expect(text).toContain("Failed The run stopped before it could finish (Error). No result was written.");
    expect(html).toContain('<a href="https://example.test/runs/1"');
    expect(text).toContain(
      '"On its own" means the run was started by the schedule, with nobody starting it.',
    );
  });

  it("says so when no run has been recorded", () => {
    expect(textOf(renderLogPage([], ROOT))).toContain("No run has been recorded yet");
  });

  it("reads the log file loosely: a damaged line is left out, the rest are shown newest first", () => {
    const lines = readLog(
      [
        JSON.stringify({
          started_at: "2026-11-25T03:00:00Z",
          trigger: "schedule",
          outcome: "new_items",
          summary: "ok",
          items: 1,
        }),
        "{ damaged",
        JSON.stringify({ started_at: "not a time", outcome: "new_items" }),
        JSON.stringify({
          started_at: "2026-11-26T03:00:00Z",
          trigger: "something else",
          outcome: "exploded",
        }),
        "",
      ].join("\n"),
    );
    expect(lines.map((l) => [l.started_at, l.trigger, l.outcome])).toEqual([
      ["2026-11-26T03:00:00Z", undefined, undefined],
      ["2026-11-25T03:00:00Z", "schedule", "new_items"],
    ]);
  });
});

// ── nothing from data can become markup ─────────────────────────────────────

describe("untrusted text never becomes markup", () => {
  const nasty = `"><script>alert(1)</script><img src=x onerror=alert(2)> & 'quoted'`;
  const view = result({
    items: [
      item({
        angle: nasty,
        ad_text: nasty,
        competitor: nasty,
        channel: nasty,
        why: nasty,
        action: nasty,
        source_ids: [nasty],
        first_seen: nasty,
        last_seen: nasty,
      }),
    ],
    skipped: [{ id: nasty, reason: nasty }],
    errors: [nasty],
    summary: nasty,
    health: { status: "incomplete", problems: [nasty] },
    asked: [
      {
        competitor: nasty,
        landing_domain: nasty,
        ads: 1,
        source_reports_between: null,
        placed_by_other_advertisers: 0,
      },
    ],
    collection_note: nasty,
    model_note: nasty,
    mode: "replay",
  });
  const log = [
    logLine({ summary: nasty, problems: [nasty], recording: nasty, available_at: nasty, run_url: nasty }),
  ];
  const pages = [
    renderResultPage(view, log, ROOT),
    renderLogPage(log, ROOT),
    renderResultPage(view, log, { root: "../", example: { title: nasty, shows: nasty, madeFrom: nasty } }),
  ];

  it("escapes it everywhere", () => {
    for (const html of pages) {
      // The only scripts are the site's own files, loaded by address.
      const scripts = html.match(/<script[^>]*>/g) ?? [];
      for (const tag of scripts)
        expect(tag).toMatch(/^<script defer src="(?:\.\.\/)?(?:page|engine|try)\.js">$/);
      expect(html).not.toMatch(/<script>|<img src=x/);
      // Every tag on the page is one the page code wrote. None carries an event handler or the hostile text.
      for (const tag of html.match(/<[a-zA-Z][^>]*>/g) ?? []) {
        expect(tag).not.toMatch(/\son[a-z]+\s*=/i);
        expect(tag).not.toContain("alert(");
      }
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(html).not.toMatch(/\son[a-z]+\s*=\s*["']/i);
      expect(html).not.toMatch(/\sstyle\s*=/i);
    }
  });

  it("writes a link only when it is a plain https link, and an image only from the ad source's image host", () => {
    const bad = [
      "javascript:alert(1)",
      "http://adstransparency.google.com/x",
      "data:text/html,<script>alert(1)</script>",
      "https://user:pass@adstransparency.google.com/x",
      "//evil.test/x",
      "not a link",
      "",
    ];
    for (const link of bad) {
      const html = renderResultPage(
        result({ items: [item({ ad_url: link, ad_image_url: link })] }),
        [],
        ROOT,
      );
      expect(html, link).not.toContain("Open the ad at its source");
      expect(html, link).not.toContain("<img");
      expect(html).toContain("The input gave no link to this ad.");
    }
    const otherHost = renderResultPage(
      result({ items: [item({ ad_image_url: "https://evil.test/a.png" })] }),
      [],
      ROOT,
    );
    expect(otherHost).not.toContain("<img");
    expect(httpsLink("https://example.test/a?b=1")).toBe("https://example.test/a?b=1");
    expect(httpsLink("https://example.test/a", "tpc.googlesyndication.com")).toBeNull();
    expect(esc(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });

  it("opens outside links without handing over the page, and sends no referrer", () => {
    const html = pages[0] as string;
    for (const tag of html.match(/<a href="https:[^>]*>/g) ?? [])
      expect(tag).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
  });
});
