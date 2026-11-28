// The built site: what it holds, what it cannot do, and that the browser runs the same engine.

import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { buildSite } from "../src/site/build.ts";
import { buildExamples } from "../src/site/examples.ts";
import { readResult } from "../src/site/view.ts";
import { configSecrets, fixtureText, plantedComments, runResult, windows } from "./helpers.ts";
import { textOf } from "./page-helpers.ts";

const NOW = new Date("2026-11-26T13:00:00Z");

describe("the built site", () => {
  const empty = mkdtempSync(join(tmpdir(), "site-empty-state-"));
  const out = mkdtempSync(join(tmpdir(), "site-out-"));
  const read = (name: string) => readFileSync(join(out, name), "utf8");
  const htmlFiles = () => [
    "index.html",
    "log.html",
    "try.html",
    "files.html",
    ...readdirSync(join(out, "examples")).map((f) => `examples/${f}`),
  ];

  it("builds from an empty state and says there is no result yet", async () => {
    const built = await buildSite({ stateDir: empty, outDir: out, now: NOW });
    expect(built).toMatchObject({ hasResult: false, runs: 0, errors: [] });
    expect([...built.files].sort()).toEqual([
      "apple-touch-icon.png",
      "engine.js",
      "examples/failed-run.html",
      "examples/index.html",
      "examples/nothing-new.html",
      "examples/out-of-date.html",
      "examples/source-unavailable.html",
      "files.html",
      "icon-32.png",
      "icon.svg",
      "index.html",
      "latest-result.json",
      "log.html",
      "page.js",
      "run-log.jsonl",
      "style.css",
      "try.html",
      "try.js",
    ]);
    expect(textOf(read("index.html"))).toContain("No result yet");
    expect(textOf(read("log.html"))).toContain("No run has been recorded yet");
    expect(textOf(read("files.html"))).toContain("No result file yet");
    expect(JSON.parse(read("latest-result.json"))).toEqual({ no_result: "No live run has finished yet." });
  });

  it("allows no inline script, no outside script and no form on any page", () => {
    for (const file of htmlFiles()) {
      const html = read(file);
      expect(html, file).toContain(
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https://tpc.googlesyndication.com; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'">`,
      );
      for (const tag of html.match(/<script[^>]*>[^<]*/g) ?? []) {
        expect(tag, file).toMatch(/^<script defer src="(?:\.\.\/)?(?:page|engine|try)\.js">$/);
      }
      expect(html, file).not.toMatch(/<form|<iframe|<object|<embed|\sstyle=|\son[a-z]+=/i);
    }
  });

  it("gives every page the site's own tab icon, with fallbacks for browsers without SVG icons", () => {
    for (const file of htmlFiles()) {
      const root = file.startsWith("examples/") ? "../" : "";
      const html = read(file);
      expect(html, file).toContain(`<link rel="icon" href="${root}icon.svg" type="image/svg+xml">`);
      expect(html, file).toContain(`<link rel="icon" href="${root}icon-32.png" sizes="32x32">`);
      expect(html, file).toContain(`<link rel="apple-touch-icon" href="${root}apple-touch-icon.png">`);
    }
    // The icon is a plain drawing: no script, no link, nothing loaded from elsewhere.
    expect(read("icon.svg")).not.toMatch(/<script|href|url\((?!#)|on[a-z]+=/i);
  });

  it("holds no secret and has no way to send or change anything", () => {
    const everything = [
      ...htmlFiles(),
      "page.js",
      "try.js",
      "style.css",
      "latest-result.json",
      "run-log.jsonl",
    ]
      .map(read)
      .join("\n");
    expect(everything).not.toMatch(/ANTHROPIC_API_KEY|x-api-key|authorization/i);
    expect(
      new RegExp(`${["sk", "ant"].join("-")}-[A-Za-z0-9_-]{20,}`).test(everything + read("engine.js")),
    ).toBe(false);
    for (const secret of configSecrets()) expect(everything.includes(secret)).toBe(false);
    // The two page scripts make no request of any kind.
    for (const script of [read("page.js"), read("try.js")]) {
      expect(script).not.toMatch(
        /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|\.submit\(|localStorage|document\.cookie/,
      );
    }
    // The engine script is the engine only: no network call and no model client in it.
    expect(read("engine.js")).not.toMatch(
      /api\.anthropic\.com|adstransparency\.google\.com\/anji|XMLHttpRequest/,
    );
  });

  it("uses no word of prediction on any page", () => {
    for (const file of htmlFiles()) {
      expect(/predict|forecast|expected to perform/i.test(textOf(read(file))), file).toBe(false);
    }
  });

  it("labels every controlled example as not a real run, and shows what it is meant to show", () => {
    const expected: Record<string, string[]> = {
      "examples/nothing-new.html": [
        "Nothing to act on",
        "Already reported 1 Example ad text: build an app in a weekend. Example Competitor · 1 ad · 78 days · reported",
      ],
      "examples/source-unavailable.html": [
        "This run could not check everything So it cannot say whether anything is new.",
        "5 of 5 questions to the source got no usable answer.",
        "It collected nothing from the source.",
      ],
      "examples/failed-run.html": ["The latest run failed", "What follows is from an earlier run"],
      "examples/out-of-date.html": ["This result is out of date", "Example Competitor"],
    };
    for (const [file, pieces] of Object.entries(expected)) {
      const text = textOf(read(file));
      expect(text, file).toContain("Example:");
      expect(text, file).toContain("Not a real run.");
      for (const piece of pieces) expect(text, `${file}: ${piece}`).toContain(piece);
    }
    const list = textOf(read("examples/index.html"));
    // The evidence page uses the brief's own titles for its three checks.
    expect(list).toContain(
      "A meaningful correct result The brief asks Check one output claim against its source, collection time and comparison basis.",
    );
    expect(list).toContain("Source “Open the ad at its source”");
    expect(list).toContain("Collection time “Collected”");
    expect(list).toContain(
      "Comparison basis “Why this is a case”: the first and last day seen, against eight weeks (56 days).",
    );
    expect(list).toContain("The latest live result Live Open any angle");
    expect(list).toContain("No relevant change The brief asks");
    expect(list).toContain("Unavailable or uncertain evidence The brief asks");
    expect(list).toContain("Examples use prepared input and are not real runs.");
    // Every way on from this page is a button, one per row.
    const html = read("examples/index.html");
    expect(html.match(/<a class="btn" href="[^"]+" aria-label="Open: [^"]+">Open<\/a>/g)?.length).toBe(5);
    // The real result page never shows example data.
    expect(read("index.html")).not.toContain("Example Competitor");
  });

  it("makes the examples with the real engine and the real collector, not by hand", async () => {
    const examples = await buildExamples(NOW);
    expect(examples.map((e) => e.file)).toEqual([
      "nothing-new.html",
      "source-unavailable.html",
      "failed-run.html",
      "out-of-date.html",
    ]);
    const unreachable = examples[1]?.result;
    expect(unreachable?.run.health).toEqual({
      status: "incomplete",
      problems: ["5 of 5 questions to the source got no usable answer."],
    });
    expect(unreachable?.run.collection?.asked.map((a) => a.ads)).toEqual([null, null, null, null, null]);
    expect(examples[0]?.result?.items).toEqual([]);
    expect(examples[2]?.result?.items.length).toBe(1);
  });

  it("runs a file in the browser with the same engine as the command, to the same result", () => {
    const sandbox: { BrightloopEngine?: { run: (text: string) => string } } = {};
    vm.runInNewContext(`${read("engine.js")}\n;globalThis.BrightloopEngine = BrightloopEngine;`, sandbox);
    const inputs = [
      fixtureText(),
      "{ not json",
      JSON.stringify({ signals: [null, { id: "a" }, { id: "__proto__", type: "ad" }] }),
      JSON.stringify({
        week: "2026-W43",
        timezone: "Asia/Jerusalem",
        signals: [
          {
            id: 7,
            type: "ad",
            competitor: "X",
            channel: "c",
            first_seen: "2026-06-01",
            last_seen: "2026-10-19",
            text: "Hello",
          },
        ],
      }),
    ];
    for (const input of inputs) {
      const fromBrowser = JSON.parse(sandbox.BrightloopEngine?.run(input) ?? "null");
      const fromCommand = JSON.parse(JSON.stringify(runResult(input, { now: NOW })));
      expect(Number.isNaN(Date.parse(fromBrowser.run.started_at))).toBe(false);
      fromBrowser.run.started_at = fromCommand.run.started_at;
      expect(fromBrowser).toEqual(fromCommand);
    }
    // The sample's traps hold in the browser too.
    const sample = sandbox.BrightloopEngine?.run(fixtureText()) ?? "";
    expect(JSON.parse(sample).items.map((i: { source_ids: string[] }) => i.source_ids)).toEqual([["ad-117"]]);
    for (const secret of configSecrets()) expect(sample.includes(secret)).toBe(false);
    const flat = sample.toLowerCase().replace(/\s+/g, " ");
    for (const comment of plantedComments())
      for (const w of windows(comment, 16)) expect(flat.includes(w)).toBe(false);
  });

  it("tells the visitor that the file stays on their computer", () => {
    const text = textOf(read("try.html"));
    expect(text).toContain("Your file stays on your computer");
    expect(text).toContain("the same engine as the command line");
    expect(text).toContain("no model is called and no key is used");
  });
});

describe("reading the files a live run leaves", () => {
  it("builds a page that says there is no result, and reports it, when the state is damaged", async () => {
    const damaged = mkdtempSync(join(tmpdir(), "site-damaged-"));
    const out = mkdtempSync(join(tmpdir(), "site-damaged-out-"));
    writeFileSync(join(damaged, "latest-result.json"), "{ not json");
    writeFileSync(join(damaged, "run-log.jsonl"), "also not json\n");
    const built = await buildSite({ stateDir: damaged, outDir: out, now: NOW });
    expect(built).toMatchObject({ hasResult: false, runs: 0 });
    expect(built.errors).toEqual(["the latest result file is not a result; the page shows no result"]);
    expect(textOf(readFileSync(join(out, "index.html"), "utf8"))).toContain("No result yet");
  });

  it("refuses a result file that is not a result the pages can show", () => {
    expect(readResult(null)).toBeNull();
    expect(readResult({ items: "x" })).toBeNull();
    expect(
      readResult({ items: [{ id: 1, confidence: "high", source_ids: "a" }], skipped: [null], run: null }),
    ).toBeNull();
  });
});
