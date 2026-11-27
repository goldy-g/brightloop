// The result page. It makes no decision: it shows what the result and the run log say.

import { AD_IMAGE_HOST } from "../sources.ts";
import { esc, hostOf, httpsLink, plural } from "./html.ts";
import { type PageContext, page, when } from "./pages.ts";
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
    ctx.example ? exampleBanner(ctx.example) : "",
    result?.run.collection?.mode === "replay" ? replayBanner(result) : "",
    failedSince ? failedBanner(failedSince, result) : "",
    result === null ? noResult(failedSince !== null, ctx.root) : resultBody(result, ctx.root),
  ].join("\n");

  return page({
    ctx,
    title: "Angles worth a brief",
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
<section class="status" aria-label="This run">
  <p class="summary">${esc(headline(result))}</p>
  <p class="when">${whenLine(result)} <span id="age"></span></p>
  ${incomplete ? incompleteBanner(result) : ""}
  <div id="stale" class="banner warn" hidden>
    <h2>This result is out of date</h2>
    <p>It is <span id="stale-age"></span> old. A run is expected once a day, and no newer one has finished.</p>
    <p><strong>What you can do:</strong> treat the items below as a starting point only. Open each ad's link and check that the ad is still shown before you write a brief. The <a href="${esc(root)}log.html">run log</a> shows what happened to the later runs.</p>
  </div>
</section>

${result.items.length > 0 ? `<section aria-label="Items"><h2>${esc(plural(result.items.length, "angle"))} to write a brief for</h2>${result.items.map(itemCard).join("\n")}</section>` : emptyItems(result)}

${coverage(result)}
${skippedBlock(result)}
${notesBlock(result)}
${aboutTheNumber()}`;
}

/** The one sentence at the top. An incomplete run never reads as "nothing new". */
function headline(result: PageResult): string {
  const incomplete = result.run.health?.status === "incomplete";
  const summary = result.run.memory?.text;
  if (result.items.length > 0) {
    const base = summary ?? `${plural(result.items.length, "new item")} in this run.`;
    return incomplete ? `${base} This run could not check everything.` : base;
  }
  if (incomplete) return "This run could not check everything, so it cannot say whether anything is new.";
  return summary ?? "No item in this run.";
}

/** When the data was collected. A result without that block is dated by when its run started. */
function collectedAt(result: PageResult): string {
  return result.run.collection?.collected_at ?? result.run.started_at;
}

function whenLine(result: PageResult): string {
  const at = collectedAt(result);
  const time = `<time datetime="${esc(at)}">${esc(when(at))}</time>`;
  const asked = result.run.collection?.asked ?? [];
  return asked.length > 0 && asked.every((a) => a.ads === null)
    ? `The run started on ${time}. It collected nothing from the source.`
    : `Data collected from the source on ${time}.`;
}

function itemCard(item: PageItem): string {
  const adLink = httpsLink(item.ad_url);
  const image = httpsLink(item.ad_image_url, AD_IMAGE_HOST);
  const machineRead = item.text_source === "machine_read";
  return `
<article class="item">
  <header>
    <p class="who">${esc(item.competitor)}${item.channel ? ` · ${esc(item.channel)}` : ""}</p>
    <h3>${item.angle ? esc(item.angle) : "Angle not named"}</h3>
    ${item.angle ? '<p class="tag">This sentence was written by an AI model from the ad. It can be wrong.</p>' : ""}
  </header>

  <div class="evidence">
    ${image ? `<figure><img src="${esc(image)}" alt="The ad as an image, from the source" loading="lazy" referrerpolicy="no-referrer"><figcaption>The ad, as the source shows it</figcaption></figure>` : ""}
    <div>
      <p class="label">The ad's own words</p>
      <blockquote>${esc(item.ad_text)}</blockquote>
      ${machineRead ? '<p class="tag">Read from the ad\'s image by an AI model. It can contain mistakes: the link shows the ad itself.</p>' : ""}
      ${adLink ? `<p><a href="${esc(adLink)}" rel="noopener noreferrer nofollow">Open the ad at its source (${esc(hostOf(adLink))})</a></p>` : '<p class="tag">The input gave no link to this ad.</p>'}
    </div>
  </div>

  <dl class="facts">
    <div><dt>First seen</dt><dd>${esc(item.first_seen)}</dd></div>
    <div><dt>Last seen</dt><dd>${esc(item.last_seen)}</dd></div>
    <div><dt>Seen for</dt><dd>${esc(plural(item.days_running, "day"))}</dd></div>
    <div><dt>Ads in this angle</dt><dd>${esc(item.ads_in_angle)}</dd></div>
  </dl>

  <h4>Why</h4>
  <p>${esc(item.why)}</p>
  <h4>Next step</h4>
  <p>${esc(item.action)}</p>

  <p class="confidence"><strong>Confidence: ${esc(item.confidence.toFixed(2))} of 1.</strong> This is how far the evidence can be trusted. It says nothing about how the ad will do.</p>
  <p class="ids">Built from: ${item.source_ids.map((id) => `<code>${esc(id)}</code>`).join(" ")}</p>
</article>`;
}

function emptyItems(result: PageResult): string {
  if (result.run.health?.status === "incomplete") {
    return `<section class="empty"><h2>No item to act on</h2><p>The run could not check everything. See above for what was missing and what you can do.</p></section>`;
  }
  return `<section class="empty"><h2>Nothing to act on</h2><p>No angle needs a brief from this run. There is nothing to do until a later run reports one.</p></section>`;
}

function incompleteBanner(result: PageResult): string {
  const problems = result.run.health?.problems ?? [];
  return `
<div class="banner warn">
  <h2>This run could not check everything</h2>
  <ul>${problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
  <p>So "no item" does not mean "nothing changed". It means the run does not know.</p>
  <p><strong>What you can do:</strong> wait for the next run, which is expected within a day. If you need to know today, look at the competitor's ads yourself at <a href="${SOURCE_PAGE}" rel="noopener noreferrer nofollow">the source</a>. Do not read this page as "all clear".</p>
</div>`;
}

function failedBanner(failed: PageLogLine, result: PageResult | null): string {
  const older =
    result !== null
      ? `The result below is from an earlier run, with data collected on ${esc(when(collectedAt(result)))}.`
      : "There is no earlier result to show.";
  return `
<div class="banner bad">
  <h2>The latest run failed</h2>
  <p>The run that started on <time datetime="${esc(failed.started_at)}">${esc(when(failed.started_at))}</time> did not finish. ${failed.summary ? esc(failed.summary) : ""}</p>
  <p>${older}</p>
  <p><strong>What you can do:</strong> nothing new can be concluded today. If you use the older items, open each ad's link first and check the ad is still shown. The next run is expected within a day.</p>
</div>`;
}

function noResult(afterFailure: boolean, root: string): string {
  return `
<section class="empty">
  <h2>No result yet</h2>
  <p>${afterFailure ? "No run has finished, so there is nothing to show." : "No live run has finished yet, so there is nothing to show and nothing to act on."}</p>
  <p>The <a href="${esc(root)}log.html">run log</a> lists every run that was started.</p>
</section>`;
}

function replayBanner(result: PageResult): string {
  return `
<div class="banner note">
  <h2>Replay</h2>
  <p>This page was made from recorded answers, not from a live run. ${esc(result.run.collection?.note ?? "")}</p>
  ${result.run.model ? `<p>${esc(result.run.model.note)}</p>` : ""}
</div>`;
}

function exampleBanner(example: NonNullable<PageContext["example"]>): string {
  return `
<div class="banner example">
  <h2>Controlled example: ${esc(example.title)}</h2>
  <p><strong>This is not a real run.</strong> ${esc(example.shows)}</p>
  <p>${esc(example.madeFrom)}</p>
</div>`;
}

function coverage(result: PageResult): string {
  const asked = result.run.collection?.asked ?? [];
  if (asked.length === 0) return "";
  const rows = asked
    .map((a) => {
      const between = a.source_reports_between;
      const total =
        between === null
          ? ""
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
      return `<tr><td>${esc(a.competitor)}</td><td>${esc(a.landing_domain)}</td><td>${a.ads === null ? "none" : esc(a.ads)}</td><td>${esc(total)}</td><td>${esc(a.placed_by_other_advertisers)}</td><td>${esc(note)}</td></tr>`;
    })
    .join("");
  return `
<section aria-label="Coverage">
  <h2>What this run looked at</h2>
  <div class="scroll"><table>
    <thead><tr><th>Competitor</th><th>Ads pointing to</th><th>Ads collected</th><th>The source says match</th><th>Placed by another company</th><th>Note</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
</section>`;
}

function skippedBlock(result: PageResult): string {
  if (result.skipped.length === 0) return "";
  const byReason = new Map<string, (string | number)[]>();
  for (const entry of result.skipped) {
    const ids = byReason.get(entry.reason);
    if (ids) ids.push(entry.id);
    else byReason.set(entry.reason, [entry.id]);
  }
  const groups = [...byReason.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(
      ([reason, ids]) => `
    <li>
      <p>${esc(reason)}</p>
      <details><summary>${esc(plural(ids.length, "signal"))}</summary><p class="ids">${ids.map((id) => `<code>${esc(id)}</code>`).join(" ")}</p></details>
    </li>`,
    )
    .join("");
  return `
<details class="block">
  <summary>${esc(plural(result.skipped.length, "signal"))} did not become an item. Show why.</summary>
  <ul class="reasons">${groups}</ul>
</details>`;
}

function notesBlock(result: PageResult): string {
  const { errors } = result.run;
  if (errors.length === 0) return "";
  return `
<details class="block">
  <summary>${esc(plural(errors.length, "note"))} on the limits and problems of this run</summary>
  <ul>${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
</details>`;
}

function aboutTheNumber(): string {
  return `
<section class="about" aria-label="About the confidence number">
  <h2>About the one number on this page</h2>
  <p>Confidence is how far the evidence behind an item can be trusted. It comes from where the evidence was found, not from the ad. It is not a score of the ad and it says nothing about how an ad will do. This page shows no figure of that kind, and no expected CPA: there is no cost data to base one on.</p>
  <p>An angle is here because a competitor has kept it running for eight weeks or more. That is a signal that the angle is worth a brief. It is not proof that it converts.</p>
</section>`;
}
