// The pages, written as plain HTML strings: the shared frame, the run log, the page that
// runs your own file, the two data files, and the evidence checks. The pages work with scripts off.

import { DateTime } from "luxon";
import { AD_IMAGE_HOST, TIMEZONE } from "../sources.ts";
import { esc, hostOf, httpsLink, plural } from "./html.ts";
import type { PageDetails, PageLogLine, PageReported } from "./view.ts";

export interface PageContext {
  /** Path from this page to the site's root: "" or "../". */
  root: string;
  /** Set on a controlled example. Such a page says, at the top, that it is not a real run. */
  example?: { title: string; shows: string; madeFrom: string };
  /** The side file of the result shown, when it matches it: names each left-out ad. */
  details?: PageDetails | null;
  /** The items earlier live runs sent, newest first. */
  reported?: PageReported[];
}

const NOT_RECORDED = "Not recorded";
const OUTCOME: Record<string, [words: string, tone: string]> = {
  new_items: ["New angles", "ok"],
  nothing_new: ["Nothing new", ""],
  incomplete: ["Incomplete", "warn"],
  failed: ["Failed", "bad"],
};
const TRIGGER_WORDS: Record<string, string> = { schedule: "Schedule (unattended)", manual: "By hand" };
const EXTERNAL = 'rel="noopener noreferrer nofollow"';

/** The brief's own name for a field, shown quietly beside Daniel's label. */
export function field(name: string): string {
  return `<code class="field">${esc(name)}</code>`;
}

/** A notice: what is wrong, and what the reader can do about it. */
export function notice(tone: string, title: string, body: string, todo = "", attrs = ""): string {
  return `
<div class="notice ${tone}"${attrs}>
  <h2>${title}</h2>
  ${body}
  ${todo ? `<p class="todo"><span class="label">What to do</span>${todo}</p>` : ""}
</div>`;
}

export function renderLogPage(log: PageLogLine[], ctx: PageContext): string {
  const rows = log
    .map((line) => {
      const runPage = httpsLink(line.run_url);
      const available = httpsLink(line.available_at);
      const [words, tone] = OUTCOME[line.outcome ?? ""] ?? [NOT_RECORDED, ""];
      const explain = line.outcome === "failed" || line.outcome === "incomplete" || line.problems.length > 0;
      return `
<tr>
  <td data-label="Started"><time datetime="${esc(line.started_at)}">${esc(whenShort(line.started_at))}</time></td>
  <td data-label="Started by">${esc(TRIGGER_WORDS[line.trigger ?? ""] ?? NOT_RECORDED)}</td>
  <td data-label="Outcome"><div><span class="chip ${tone}">${esc(words)}</span>${line.items === undefined ? "" : `<p class="small">${esc(plural(line.items, "angle"))}</p>`}${explain ? `<p class="small">${esc(plainTimes(line.summary))}</p>${line.problems.length > 0 ? `<ul class="small problems">${line.problems.map((p) => `<li>${esc(plainTimes(p))}</li>`).join("")}</ul>` : ""}` : ""}</div></td>
  <td data-label="Cost" class="num">${line.cost_usd === undefined ? "–" : `$${esc(line.cost_usd.toFixed(4))}`}</td>
  <td data-label="Made available"><div>${available ? `<a href="${esc(available)}" ${EXTERNAL}>${esc(hostOf(available))}</a>` : "Not recorded"}${runPage ? `<p class="small"><a href="${esc(runPage)}" ${EXTERNAL}>Run record</a></p>` : ""}</div></td>
</tr>`;
    })
    .join("");

  const body =
    log.length === 0
      ? notice("quiet", "No run has been recorded yet", "<p>Each live run adds a line here.</p>")
      : `
<div class="card">
  <table>
    <thead><tr><th>Started ${field("started_at")}</th><th>Started by</th><th>Outcome</th><th class="num">Model cost ${field("cost_usd")}</th><th>Made available</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>`;

  return page({
    ctx,
    title: "Run log",
    lede: "Live runs only, newest first. Israel time.",
    current: "log",
    body,
  });
}

export function renderTryPage(ctx: PageContext): string {
  return page({
    ctx,
    title: "Run your own file",
    lede: "Run a cases.json file through the same engine as the command line and download result.json.",
    current: "try",
    scripts: ["engine.js", "try.js"],
    body: `
<div class="card">
  <p>Your file stays on your computer: nothing is sent, no model is called and no key is used.</p>
  <p class="small">The command: <code>run --input cases.json --output result.json</code></p>
  <p><label class="label" for="cases">Cases file</label></p>
  <p><input type="file" id="cases" accept=".json,application/json"></p>
</div>
<noscript>${notice("warn", "This page needs scripts", "<p>Without them, use the command line: it gives the same result.</p>")}</noscript>
<div id="outcome" class="card" hidden>
  <h2>Result</h2>
  <p id="counts"></p>
  <a id="download" class="btn main" download="result.json" href="#">Download result.json</a>
  <div class="folds"><details class="fold"><summary><span>Notes ${field("run.errors")}</span></summary><div class="body"><ul id="errors" class="small"></ul></div></details></div>
</div>
<p id="problem" class="notice bad" hidden></p>`,
  });
}

/** The two data files, formatted for reading, each with Copy and Download. */
export function renderFilesPage(resultText: string | null, logText: string, ctx: PageContext): string {
  const pretty = (text: string) => {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  };
  const logLines = logText.split("\n").filter((line) => line.trim().length > 0);
  const file = (id: string, name: string, what: string, shown: string) => `
<section class="card file" id="${id}" aria-label="${esc(name)}">
  <div class="file-head">
    <h2><code>${esc(name)}</code></h2>
    <div class="actions">
      <button type="button" class="btn" data-copy="${id}-text" aria-live="polite" hidden>Copy</button>
      <a class="btn" href="${esc(ctx.root + name)}" download="${esc(name)}">Download</a>
    </div>
  </div>
  <p class="small">${what}</p>
  <pre id="${id}-text" tabindex="0">${esc(shown)}</pre>
</section>`;
  return page({
    ctx,
    title: "Data files",
    lede: "The files behind these pages, as the last live run wrote them.",
    current: "files",
    body: [
      resultText === null
        ? notice("quiet", "No result file yet", "<p>No live run has finished yet.</p>")
        : file(
            "result",
            "latest-result.json",
            `The latest result, in the brief's format: ${field("built_for")} ${field("items")} ${field("skipped")} ${field("run")}`,
            pretty(resultText),
          ),
      file(
        "log",
        "run-log.jsonl",
        `${esc(plural(logLines.length, "run"))}, one JSON object per line, shown formatted.`,
        logLines.map(pretty).join("\n\n"),
      ),
    ].join("\n"),
  });
}

/** The brief's three evidence checks, each pointing to the page that shows it. */
export function renderExamplesPage(
  examples: { file: string; title: string; shows: string }[],
  ctx: PageContext,
): string {
  const link = (href: string, title: string, shows: string, tag = "") =>
    `<li><p><a class="title" href="${esc(href)}">${esc(title)}</a>${tag}</p><p class="small">${esc(shows)}</p></li>`;
  const examplesFor = (files: string[]) =>
    examples
      .filter((e) => files.includes(e.file))
      .map((e) => link(e.file, e.title, e.shows, ' <span class="chip">Example</span>'))
      .join("");
  const check = (title: string, ask: string, items: string) => `
<section class="card" aria-label="${esc(title)}">
  <h2>${esc(title)}</h2>
  <p class="small">${esc(ask)}</p>
  <ul class="reasons examples">${items}</ul>
</section>`;
  return page({
    ctx,
    title: "Evidence checks",
    lede: "The brief's three checks, each shown with the same engine and page code. Examples are made from prepared input and are not real runs.",
    current: "examples",
    body: [
      check(
        "A meaningful correct result",
        "Check one claim against its source, collection time and comparison basis.",
        `${link(
          `${ctx.root}index.html`,
          "The latest live result",
          "Open an angle: a new one, or one under “Reported earlier”. Then check it:",
        )}<li><ol class="steps small">
          <li><strong>Source:</strong> “Open the ad at its source” shows the ad on Google's Ads Transparency Center, with the days it was first and last shown.</li>
          <li><strong>Collection time:</strong> “Collected” at the top of the page, or on the card of an angle reported earlier.</li>
          <li><strong>Comparison basis:</strong> “Why this is a case” gives the first and last day seen and the eight-week (56-day) bar.</li>
          <li><strong>What Daniel does next:</strong> the next step, with “Copy the rationale” for his brief.</li>
        </ol></li>`,
      ),
      check(
        "No relevant change",
        "Unchanged information is not presented as a new event.",
        examplesFor(["nothing-new.html"]),
      ),
      check(
        "Unavailable or uncertain evidence",
        "A failed or missing run, stale output or an unavailable source, and what to do next.",
        examplesFor(["source-unavailable.html", "failed-run.html", "out-of-date.html"]),
      ),
    ].join("\n"),
  });
}

export function page(parts: {
  ctx: PageContext;
  title: string;
  lede?: string;
  current: "result" | "log" | "try" | "examples" | "files";
  attrs?: string;
  body: string;
  scripts?: string[];
}): string {
  const { ctx } = parts;
  const link = (key: string, href: string, text: string) =>
    `<a href="${esc(ctx.root + href)}"${parts.current === key ? ' aria-current="page"' : ""}>${esc(text)}</a>`;
  const scripts = ["page.js", ...(parts.scripts ?? [])];
  // No inline script and no outside script can run: the policy allows only this site's own files.
  const policy = `default-src 'none'; img-src 'self' https://${AD_IMAGE_HOST}; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en"${parts.attrs ?? ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<title>${esc(parts.title)} · Brightloop ad angles</title>
<link rel="icon" href="${esc(ctx.root)}icon-32.png" sizes="32x32">
<link rel="icon" href="${esc(ctx.root)}icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${esc(ctx.root)}apple-touch-icon.png">
<link rel="stylesheet" href="${esc(ctx.root)}style.css">
${scripts.map((s) => `<script defer src="${esc(ctx.root + s)}"></script>`).join("\n")}
</head>
<body>
<header class="top">
  <div class="wrap">
    <p class="brand">Brightloop · for Daniel, paid ads</p>
    <nav aria-label="Pages">
      ${link("result", "index.html", "Angles")}
      ${link("log", "log.html", "Run log")}
      ${link("try", "try.html", "Run a file")}
      ${link("examples", "examples/index.html", "Evidence")}
      ${link("files", "files.html", "Data")}
    </nav>
  </div>
</header>
<main class="wrap">
<div class="intro">
  <h1>${esc(parts.title)}</h1>
  ${parts.lede ? `<p>${esc(parts.lede)}</p>` : ""}
</div>
${parts.body}
</main>
</body>
</html>
`;
}

/** A time, short, in Israel time. */
export function whenShort(iso: string): string {
  const t = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return t.isValid ? t.toFormat("ccc d LLL yyyy, HH:mm") : iso;
}

/** The day of a time, in Israel time: "27 Nov 2026". */
export function dayOf(iso: string): string {
  const t = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return t.isValid ? t.toFormat("d LLL yyyy") : iso;
}

/** A time as a person reads it, in Israel time. */
export function when(iso: string): string {
  const t = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return t.isValid ? `${t.toFormat("cccc d LLLL yyyy, HH:mm")} Israel time` : iso;
}

/** A value from the data with its first letter in capitals, for the page only: "google" reads "Google". */
export function capital(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** A calendar day from the data, as "10 Sep 2026". Anything else is shown as it is. */
export function day(value: string): string {
  const t = DateTime.fromISO(value, { zone: "utc" });
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && t.isValid ? t.toFormat("d LLL yyyy") : value;
}

/** Text from the data with its machine dates and times in plain form: "2026-11-27T09:17:13Z" reads "Fri 27 Nov 2026, 11:17". */
export function plainTimes(text: string): string {
  return text.replace(/\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?\b/g, (match) =>
    match.length > 10 ? whenShort(match) : day(match),
  );
}
