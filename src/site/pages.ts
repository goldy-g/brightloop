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
const OUTCOME: Record<string, [words: string, tone: string]> = {
  new_items: ["New angles", "ok"],
  nothing_new: ["Nothing new", ""],
  incomplete: ["Incomplete", "warn"],
  failed: ["Failed", "bad"],
};
const TRIGGER_WORDS: Record<string, string> = { schedule: "Schedule", manual: "By hand" };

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
      const [words, tone] = OUTCOME[line.outcome ?? ""] ?? [NOT_RECORDED, ""];
      const explain = line.outcome === "failed" || line.outcome === "incomplete" || line.problems.length > 0;
      return `
<tr>
  <td data-label="Started"><time datetime="${esc(line.started_at)}">${esc(whenShort(line.started_at))}</time></td>
  <td data-label="How">${esc(TRIGGER_WORDS[line.trigger ?? ""] ?? NOT_RECORDED)}</td>
  <td data-label="Outcome"><div><span class="chip ${tone}">${esc(words)}</span>${explain ? `<p class="small">${esc(line.summary)}</p>${line.problems.length > 0 ? `<ul class="small problems">${line.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}` : ""}</div></td>
  <td data-label="Angles" class="num">${esc(line.items ?? "–")}</td>
  <td data-label="Cost" class="num">${line.cost_usd === undefined ? "–" : `$${esc(line.cost_usd.toFixed(4))}`}</td>
  <td data-label="Run">${runPage ? `<a href="${esc(runPage)}" rel="noopener noreferrer nofollow">Open</a>` : "–"}</td>
</tr>`;
    })
    .join("");

  const body =
    log.length === 0
      ? notice(
          "quiet",
          "No run has been recorded yet",
          "<p>Every live run adds a line here: when it started, how, and how it ended.</p>",
        )
      : `
<div class="card">
  <table>
    <thead><tr><th>Started</th><th>How</th><th>Outcome</th><th class="num">Angles</th><th class="num">Model cost</th><th>Run</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>`;

  return page({
    ctx,
    title: "Run log",
    lede:
      log.length === 0
        ? "Every live run, newest first."
        : `${plural(log.length, "run")}, newest first. Israel time. Only live runs are logged, never a replay, a file run or a test.`,
    current: "log",
    body,
  });
}

export function renderTryPage(ctx: PageContext): string {
  return page({
    ctx,
    title: "Run your own file",
    lede: "Choose a cases.json file and get result.json back. This is the same engine as the command line, built for the browser.",
    current: "try",
    scripts: ["engine.js", "try.js"],
    body: `
<div class="card">
  <p><strong>Your file stays on your computer.</strong> This page reads it in your browser. Nothing is sent anywhere, no model is called and no key is used.</p>
  <p class="small">The command: <code>run --input cases.json --output result.json</code></p>
  <p><label class="label" for="cases">Cases file</label></p>
  <p><input type="file" id="cases" accept=".json,application/json"></p>
</div>
<noscript>${notice("warn", "This page needs scripts", "<p>It runs the engine in your browser. Without scripts, use the command line: it gives the same result.</p>")}</noscript>
<div id="outcome" class="card" hidden>
  <h2>Result</h2>
  <p id="counts"></p>
  <a id="download" class="btn" download="result.json" href="#">Download result.json</a>
  <div class="folds"><details class="fold"><summary>Notes in run.errors</summary><div class="body"><ul id="errors" class="small"></ul></div></details></div>
</div>
<p id="problem" class="notice bad" hidden></p>`,
  });
}

export function renderExamplesPage(
  examples: { file: string; title: string; shows: string }[],
  ctx: PageContext,
): string {
  return page({
    ctx,
    title: "When things go wrong",
    lede: "Controlled examples, not real runs. Each is made by the real engine and the same page code from a prepared input, so you can see what the page says in each case.",
    current: "examples",
    body: `
<ul class="reasons examples">
  ${examples.map((e) => `<li class="card"><a class="title" href="${esc(e.file)}">${esc(e.title)}</a><p class="small">${esc(e.shows)}</p></li>`).join("\n")}
</ul>`,
  });
}

export function page(parts: {
  ctx: PageContext;
  title: string;
  lede?: string;
  current: "result" | "log" | "try" | "examples";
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
      ${link("examples", "examples/index.html", "Examples")}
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
<footer class="wrap">
  <p>As files: <a href="${esc(ctx.root)}latest-result.json">latest-result.json</a> · <a href="${esc(ctx.root)}run-log.jsonl">run-log.jsonl</a></p>
  <p>Plain files: no login, nothing stored about you, nothing it can change.</p>
</footer>
</body>
</html>
`;
}

/** A time, short, in Israel time. */
export function whenShort(iso: string): string {
  const t = DateTime.fromISO(iso, { zone: "utc" }).setZone(TIMEZONE);
  return t.isValid ? t.toFormat("ccc d LLL yyyy, HH:mm") : iso;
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
