// The result page. It makes no decision: it shows what the result and the run log say.

import { AD_IMAGE_HOST } from "../sources.ts";
import { esc, hostOf, httpsLink, plural } from "./html.ts";
import { capital, day, notice, type PageContext, page, when, whenShort } from "./pages.ts";
import type { PageItem, PageLogLine, PageResult } from "./view.ts";

/** A live result older than this is called out of date. A run is expected once a day. */
export const STALE_AFTER_HOURS = 26;
const SOURCE_PAGE = "https://adstransparency.google.com";

export function renderResultPage(result: PageResult | null, log: PageLogLine[], ctx: PageContext): string {
  const latestRun = log[0];
  // The newest run failed and left no result of its own: the result shown is an older one.
  const failedSince =
    latestRun !== undefined &&
    latestRun.outcome === "failed" &&
    (result === null || latestRun.started_at > result.run.started_at)
      ? latestRun
      : null;

  const body = [
    ctx.example ? exampleNotice(ctx.example) : "",
    result?.run.collection?.mode === "replay" ? replayNotice(result) : "",
    failedSince ? failedNotice(failedSince, result) : "",
    result === null ? noResult(failedSince !== null, ctx.root) : resultBody(result, ctx.root),
  ].join("\n");

  return page({
    ctx,
    title: "Angles worth a brief",
    lede: "Competitor ad angles that have run for eight weeks or more, with the evidence for your brief.",
    current: ctx.example ? "examples" : "result",
    attrs: result
      ? ` data-collected-at="${esc(collectedAt(result))}" data-mode="${esc(result.run.collection?.mode ?? "live")}" data-stale-after-hours="${STALE_AFTER_HOURS}"`
      : "",
    body,
  });
}

function resultBody(result: PageResult, root: string): string {
  const incomplete = result.run.health?.status === "incomplete";
  return `
${statusLine(result)}
${incomplete ? incompleteNotice(result) : ""}
${notice(
  "warn",
  "This result is out of date",
  `<p>It is <span id="stale-age"></span> old. A run is expected once a day, and no newer one has finished.</p>`,
  `Use the angles below as a starting point only. Open each ad and check it is still running before you write a brief. The <a href="${esc(root)}log.html">run log</a> shows what happened to later runs.`,
  ' id="stale" hidden',
)}
${result.items.length > 0 ? `<section class="angles" aria-label="New angles">${result.items.map(itemCard).join("\n")}</section>` : emptyItems(result)}
${moreAboutRun(result)}`;
}

/** The one line at the top. An incomplete run never reads as "nothing new". */
function statusLine(result: PageResult): string {
  const incomplete = result.run.health?.status === "incomplete";
  const n = result.items.length;
  const headline = n > 0 ? plural(n, "new angle") : incomplete ? "Could not check everything" : "Nothing new";
  const at = collectedAt(result);
  const asked = result.run.collection?.asked ?? [];
  const nothingCollected = asked.length > 0 && asked.every((a) => a.ads === null);
  const time = `<time datetime="${esc(at)}">${esc(whenShort(at))}</time>`;
  const meta = nothingCollected
    ? `Run started ${time} Israel time. It collected nothing from the source.`
    : `Collected ${time} Israel time`;

  const m = result.run.memory;
  const counts: string[] = [];
  if (m?.already_reported)
    counts.push(`${plural(m.already_reported, "angle")} reported in an earlier run, not repeated`);
  const known = (m?.already_known ?? 0) + (m?.listed_as_known ?? 0);
  if (known)
    counts.push(
      `${plural(known, "angle")} already running when the competitor was first checked, not shown as new`,
    );
  if (m?.left_for_later) counts.push(`${plural(m.left_for_later, "angle")} left for a later run`);

  return `
<section class="status" aria-label="This run">
  <p class="headline">${esc(headline)}</p>
  <p class="meta">${meta}<span id="age"></span></p>
  ${counts.length > 0 ? `<details><summary>Details</summary><ul>${counts.map((d) => `<li>${esc(d)}</li>`).join("")}</ul></details>` : ""}
</section>`;
}

/** When the data was collected. A result without that block is dated by when its run started. */
function collectedAt(result: PageResult): string {
  return result.run.collection?.collected_at ?? result.run.started_at;
}

function fold(title: string, body: string, hint = ""): string {
  return `<details class="fold"><summary><span>${title}</span>${hint ? `<span class="hint">${hint}</span>` : ""}</summary><div class="body">${body}</div></details>`;
}

function weeks(days: number): string {
  const w = Math.floor(days / 7);
  return `${days % 7 === 0 ? "" : "over "}${plural(w, "week")}`;
}

function itemCard(item: PageItem, index: number): string {
  const adLink = httpsLink(item.ad_url);
  const image = httpsLink(item.ad_image_url, AD_IMAGE_HOST);
  const machineRead = item.text_source === "machine_read";
  const aiNote =
    item.angle && machineRead
      ? "The angle line was written by an AI model, and the ad's words were read from its image by one. Either can be wrong."
      : item.angle
        ? "The angle line was written by an AI model from the ad. It can be wrong."
        : machineRead
          ? "The ad's words were read from its image by an AI model. They can be wrong."
          : "";
  const whyId = `why-${index + 1}`;
  return `
<article class="card angle">
  <div class="chips">
    <span class="chip">${esc(item.competitor)}</span>
    ${item.channel ? `<span class="chip">${esc(capital(item.channel))}</span>` : ""}
    ${aiNote ? `<details class="ai"><summary>Read by AI · check the ad</summary><p>${aiNote} Open the ad to check before you use it.</p></details>` : ""}
  </div>
  <h2>${item.angle ? esc(item.angle) : "Angle not named"}</h2>

  <dl class="facts">
    <div><dt class="label">Running</dt><dd>${esc(plural(item.days_running, "day"))}<span>${esc(weeks(item.days_running))}</span></dd></div>
    <div><dt class="label">First seen</dt><dd>${esc(day(item.first_seen))}</dd></div>
    <div><dt class="label">Last seen</dt><dd>${esc(day(item.last_seen))}</dd></div>
    <div><dt class="label">Ads</dt><dd>${esc(item.ads_in_angle)}</dd></div>
  </dl>

  ${image ? `<details class="shot"><summary><img src="${esc(image)}" alt="The ad, as the source shows it" loading="lazy" referrerpolicy="no-referrer"><span class="small"><span class="when-closed">View the ad full size</span><span class="when-open">Show smaller</span></span></summary></details>` : ""}

  <div class="next">
    <p class="label">Next step</p>
    <p>${esc(item.action)}</p>
    <div class="actions">
      <button type="button" class="btn main" data-copy="${whyId}" aria-live="polite" hidden>Copy the rationale</button>
      ${adLink ? `<a class="btn" href="${esc(adLink)}" rel="noopener noreferrer nofollow">Open the ad at its source · ${esc(hostOf(adLink))}</a>` : '<p class="small">The input gave no link to this ad.</p>'}
    </div>
  </div>

  <div class="folds">
    ${fold("Why this is a case", `<p id="${whyId}">${esc(item.why)}</p>`, "the rationale")}
    ${fold("The ad's own words", `<blockquote>${esc(item.ad_text)}</blockquote>`)}
    ${fold(
      "How far to trust this",
      `<p><strong>Confidence ${esc(item.confidence.toFixed(2))} of 1.</strong> How far the evidence can be trusted, from where it was found. It is not a score of the ad and says nothing about how the ad will do.</p><p>Eight weeks of staying power is a signal the angle is worth a brief, not proof that it converts.</p>`,
      esc(item.confidence.toFixed(2)),
    )}
    ${fold("All ads in this angle", `<ul class="ids">${item.source_ids.map((id) => `<li><code class="chip">${esc(id)}</code></li>`).join("")}</ul>`, esc(item.source_ids.length))}
  </div>
</article>`;
}

function emptyItems(result: PageResult): string {
  return result.run.health?.status === "incomplete"
    ? notice(
        "quiet",
        "No angle to act on",
        "<p>The run could not check everything. See the notice above.</p>",
      )
    : notice(
        "quiet",
        "Nothing to act on",
        "<p>No angle reached eight weeks since the last run. There is nothing to do until a later run reports one.</p>",
      );
}

function incompleteNotice(result: PageResult): string {
  const problems = result.run.health?.problems ?? [];
  return notice(
    "warn",
    "This run could not check everything",
    `<p>${result.items.length > 0 ? "The angles below are real, but there may be more." : "So it cannot say whether anything is new."} No angle here does not mean nothing changed.</p>
  <ul class="small">${problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`,
    `Wait for the next run, due within a day. To know today, look at the competitor's ads yourself at <a href="${SOURCE_PAGE}" rel="noopener noreferrer nofollow">the source</a>. Do not read this page as all clear.`,
  );
}

function failedNotice(failed: PageLogLine, result: PageResult | null): string {
  return notice(
    "bad",
    "The latest run failed",
    `<p>The run that started on <time datetime="${esc(failed.started_at)}">${esc(when(failed.started_at))}</time> did not finish. ${failed.summary ? esc(failed.summary) : ""}</p>
  <p>${result !== null ? `What follows is from an earlier run, with data collected on ${esc(when(collectedAt(result)))}.` : "There is no earlier result to show."}</p>`,
    "Nothing new can be concluded today. If you use an older angle, open its ad first and check it is still running. The next run is due within a day.",
  );
}

function noResult(afterFailure: boolean, root: string): string {
  return notice(
    "quiet",
    "No result yet",
    `<p>${afterFailure ? "No run has finished, so there is nothing to show." : "No live run has finished yet, so there is nothing to show and nothing to act on."}</p>`,
    `The <a href="${esc(root)}log.html">run log</a> lists every run that was started.`,
  );
}

function replayNotice(result: PageResult): string {
  return notice(
    "note",
    "Replay",
    `<p>Made from recorded answers, not from a live run.</p>
  <p class="small">${esc(result.run.collection?.note ?? "")} ${result.run.model ? esc(result.run.model.note) : ""}</p>`,
  );
}

function exampleNotice(example: NonNullable<PageContext["example"]>): string {
  return notice(
    "example",
    `Example: ${esc(example.title)}`,
    `<p><strong>Not a real run.</strong> ${esc(example.shows)}</p><p class="small">${esc(example.madeFrom)}</p>`,
  );
}

/** What the run looked at, what it left out and its notes: all closed until asked for. */
function moreAboutRun(result: PageResult): string {
  const parts = [skippedFold(result), coverageFold(result), notesFold(result)].filter((p) => p !== "");
  return parts.length === 0
    ? ""
    : `<section class="folds" aria-label="About this run">${parts.join("\n")}</section>`;
}

function coverageFold(result: PageResult): string {
  const asked = result.run.collection?.asked ?? [];
  if (asked.length === 0) return "";
  const rows = asked
    .map((a) => {
      const between = a.source_reports_between;
      const total =
        between === null
          ? "–"
          : between[0] === between[1]
            ? String(between[0])
            : `${between[0]} to ${between[1]}`;
      const note =
        a.ads === null
          ? "No usable answer from the source."
          : a.ads === 0
            ? "The source has no ads for this address."
            : between !== null && between[1] > a.ads
              ? "Only part of what the source has was collected."
              : "";
      return `<tr><td data-label="Competitor">${esc(a.competitor)}</td><td data-label="Ads to">${esc(a.landing_domain)}</td><td data-label="Collected" class="num">${a.ads === null ? "none" : esc(a.ads)}</td><td data-label="Source has" class="num">${esc(total)}</td><td data-label="Other company" class="num">${esc(a.placed_by_other_advertisers)}</td><td data-label="Note">${esc(note) || "–"}</td></tr>`;
    })
    .join("");
  return fold(
    "What this run checked",
    `<table>
    <thead><tr><th>Competitor</th><th>Ads to</th><th class="num">Collected</th><th class="num">Source has</th><th class="num">Placed by another company</th><th>Note</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`,
    esc(plural(asked.length, "address", "addresses")),
  );
}

/** Left-out entries, grouped by the start of their reason, each group opening to its ids. */
function skippedFold(result: PageResult): string {
  if (result.skipped.length === 0) return "";
  const groups = new Map<string, Map<string, (string | number)[]>>();
  for (const { id, reason } of result.skipped) {
    const cut = reason.indexOf(": ");
    const key = cut > 0 && cut <= 40 ? reason.slice(0, cut) : reason;
    const rest = key === reason ? "" : reason.slice(cut + 2);
    const group = groups.get(key) ?? new Map<string, (string | number)[]>();
    groups.set(key, group);
    group.set(rest, [...(group.get(rest) ?? []), id]);
  }
  const size = (g: Map<string, unknown[]>) => [...g.values()].reduce((n, ids) => n + ids.length, 0);
  const ids = (list: (string | number)[]) =>
    `<ul class="ids">${list.map((id) => `<li><code class="chip">${esc(id)}</code></li>`).join("")}</ul>`;
  const body = [...groups.entries()]
    .sort((a, b) => size(b[1]) - size(a[1]))
    .map(([key, group]) =>
      fold(
        esc(key),
        `<ul class="reasons">${[...group.entries()]
          .sort((a, b) => b[1].length - a[1].length)
          .map(
            ([rest, list]) =>
              `<li>${rest ? `<p class="small">${esc(capital(rest))}</p>` : ""}${ids(list)}</li>`,
          )
          .join("")}</ul>`,
        esc(size(group)),
      ),
    )
    .join("\n");
  return fold("Left out, and why", body, esc(result.skipped.length));
}

function notesFold(result: PageResult): string {
  const { errors } = result.run;
  if (errors.length === 0) return "";
  return fold(
    "Notes on this run",
    `<ul class="small reasons">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`,
    esc(errors.length),
  );
}
