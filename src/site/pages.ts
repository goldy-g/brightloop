// The pages, written as plain HTML strings: the shared frame, the run log, the page that
// runs your own file, and the list of controlled examples. The pages work with scripts off.

import { DateTime } from "luxon";
import { AD_IMAGE_HOST, TIMEZONE } from "../sources.ts";
import { esc, httpsLink, plural } from "./html.ts";
import type { PageLogLine } from "./view.ts";

export interface PageContext {
  /** Path from this page to the site's root: "" or "../". */
  root: string;
  /** Set on a controlled example. Such a page says, at the top, that it is not a real run. */
  example?: { title: string; shows: string; madeFrom: string };
}

const NOT_RECORDED = "Not recorded";
const OUTCOME_WORDS: Record<string, string> = {
  new_items: "New items",
  nothing_new: "Nothing new",
  incomplete: "Incomplete: could not check everything",
  failed: "Failed",
};

const TRIGGER_WORDS: Record<string, string> = {
  schedule: "On its own, by the daily schedule",
  manual: "By hand",
};

export function renderLogPage(log: PageLogLine[], ctx: PageContext): string {
  const rows = log
    .map((line) => {
      const available = httpsLink(line.available_at);
      const runPage = httpsLink(line.run_url);
      return `
<tr class="${esc(line.outcome ?? "unknown")}">
  <td class="nowrap"><time datetime="${esc(line.started_at)}">${esc(whenShort(line.started_at))}</time></td>
  <td>${esc(TRIGGER_WORDS[line.trigger ?? ""] ?? NOT_RECORDED)}${runPage ? `<br><a href="${esc(runPage)}" rel="noopener noreferrer nofollow">the run's own record</a>` : ""}</td>
  <td><strong>${esc(OUTCOME_WORDS[line.outcome ?? ""] ?? NOT_RECORDED)}</strong><br>${esc(line.summary)}${line.problems.length > 0 ? `<ul>${line.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}</td>
  <td>${esc(line.items ?? "")}</td>
  <td>${line.cost_usd === undefined ? "" : `$${esc(line.cost_usd.toFixed(4))}`}</td>
  <td>${available ? `<a href="${esc(available)}" rel="noopener noreferrer nofollow">${esc(available)}</a>` : esc(line.available_at ?? "not recorded")}${line.recording ? `<br><span class="tag">answers kept in ${esc(line.recording)}</span>` : ""}</td>
</tr>`;
    })
    .join("");

  const body =
    log.length === 0
      ? `<section class="empty"><h2>No run has been recorded yet</h2><p>A line is added here by every live run: when it started, whether it started on its own or by hand, how it ended, and where its result was made available.</p></section>`
      : `
<p>${esc(plural(log.length, "run"))}, newest first. Times are Israel time.</p>
<div class="scroll"><table class="log">
  <thead><tr><th>Started</th><th>Started how</th><th>Outcome</th><th>Items</th><th>Model cost</th><th>Result made available at</th></tr></thead>
  <tbody>${rows}</tbody>
</table></div>`;

  return page({
    ctx,
    title: "Run log",
    current: "log",
    attrs: "",
    body: `
<section aria-label="Run log">
  <h2>Run log</h2>
  ${body}
  <p class="tag">Only a live run writes to this log. A replay, a file run and a test never do. "On its own" means the run was started by the schedule, with nobody starting it.</p>
</section>`,
  });
}

export function renderTryPage(ctx: PageContext): string {
  return page({
    ctx,
    title: "Run your own file",
    current: "try",
    attrs: "",
    scripts: ["engine.js", "try.js"],
    body: `
<section aria-label="Run your own file">
  <h2>Run your own cases file</h2>
  <p>Choose a <code>cases.json</code> file and get a <code>result.json</code> back. This is the same engine as the command <code>run --input cases.json --output result.json</code>: the same code, built for the browser. It makes the same decisions.</p>
  <p><strong>Your file stays on your computer.</strong> It is read by this page in your browser. Nothing is sent anywhere, no model is called and no key is used.</p>

  <p><label for="cases">Cases file</label><br><input type="file" id="cases" accept=".json,application/json"></p>
  <noscript><p class="banner warn">This page needs scripts to run the engine in your browser. Without them, use the command line: it gives the same result.</p></noscript>

  <div id="outcome" hidden>
    <h3>Result</h3>
    <p id="counts"></p>
    <p><a id="download" download="result.json" href="#">Download result.json</a></p>
    <details class="block"><summary>Notes in <code>run.errors</code></summary><ul id="errors"></ul></details>
  </div>
  <p id="problem" class="banner bad" hidden></p>
</section>`,
  });
}

export function renderExamplesPage(
  examples: { file: string; title: string; shows: string }[],
  ctx: PageContext,
): string {
  return page({
    ctx,
    title: "When things go wrong",
    current: "examples",
    attrs: "",
    body: `
<section aria-label="Controlled examples">
  <h2>How this page looks when things go wrong</h2>
  <p>These are <strong>controlled examples, not real runs</strong>. Each one is made by the same engine and the same page code as the real result page, from a prepared input, so you can see what the recipient sees in each case and what the page tells him to do.</p>
  <ul class="reasons">
    ${examples.map((e) => `<li><p><a href="${esc(e.file)}">${esc(e.title)}</a></p><p class="tag">${esc(e.shows)}</p></li>`).join("\n")}
  </ul>
</section>`,
  });
}

export function page(parts: {
  ctx: PageContext;
  title: string;
  current: "result" | "log" | "try" | "examples";
  attrs: string;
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
<html lang="en"${parts.attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<title>${esc(parts.title)} · Brightloop ad angles</title>
<link rel="stylesheet" href="${esc(ctx.root)}style.css">
${scripts.map((s) => `<script defer src="${esc(ctx.root + s)}"></script>`).join("\n")}
</head>
<body>
<header class="top">
  <p class="eyebrow">Brightloop · for Daniel, paid ads</p>
  <h1>Competitor ad angles that have lasted eight weeks</h1>
  <nav aria-label="Pages">
    ${link("result", "index.html", "Latest result")}
    ${link("log", "log.html", "Run log")}
    ${link("try", "try.html", "Run your own file")}
    ${link("examples", "examples/index.html", "When things go wrong")}
  </nav>
</header>
<main>
${parts.body}
</main>
<footer>
  <p>The latest result as a file: <a href="${esc(ctx.root)}latest-result.json">latest-result.json</a>. The run log as a file: <a href="${esc(ctx.root)}run-log.jsonl">run-log.jsonl</a>.</p>
  <p>This page is made of plain files. It has no login, stores nothing about you and cannot change anything.</p>
</footer>
</body>
</html>
`;
}

/** A time for a table cell: short, in Israel time. */
function whenShort(iso: string): string {
  const t = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return t.isValid ? t.toFormat("ccc d LLL yyyy, HH:mm") : iso;
}

/** A time as a person reads it, in Israel time. */
export function when(iso: string): string {
  const t = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return t.isValid ? `${t.toFormat("cccc d LLLL yyyy, HH:mm")} Israel time` : iso;
}
