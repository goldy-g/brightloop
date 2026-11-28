// The result page. It makes no decision: it shows what the result and the run log say.

import { LONGEVITY_STRENGTH } from "../core/decide.ts";
import { TRUST_CAPS } from "../core/trust.ts";
import { AD_IMAGE_HOST } from "../sources.ts";
import { esc, hostOf, httpsLink, plural } from "./html.ts";
import {
  capital,
  day,
  dayOf,
  field,
  notice,
  type PageContext,
  page,
  plainTimes,
  when,
  whenShort,
} from "./pages.ts";
import type { PageDetails, PageItem, PageLogLine, PageReported, PageResult } from "./view.ts";

/** A live result older than this is called out of date: runs are due twice a day, and can start hours late. */
export const STALE_AFTER_HOURS = 26;
const SOURCE_PAGE = "https://adstransparency.google.com";
const EXTERNAL = 'rel="noopener noreferrer nofollow"';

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
    result === null ? noResult(failedSince !== null, ctx.root) : resultBody(result, ctx),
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

function resultBody(result: PageResult, ctx: PageContext): string {
  const incomplete = result.run.health?.status === "incomplete";
  const source = result.run.collection?.source;
  return `
${statusLine(result)}
${incomplete ? incompleteNotice(result) : ""}
${notice(
  "warn",
  "This result is out of date",
  `<p>It is <span id="stale-age"></span> old. Runs are due twice a day, and no newer one has finished.</p>`,
  `Use the angles below as a starting point only. Open each ad and check it is still running before you write a brief. The <a href="${esc(ctx.root)}log.html">run log</a> shows what happened to later runs.`,
  ' id="stale" hidden',
)}
${result.items.length > 0 ? `<section class="angles" aria-label="New angles">${result.items.map((item, i) => itemCard(item, i, source)).join("\n")}</section>` : emptyItems(result)}
${reportedEarlier(result, ctx.reported ?? [])}
${moreAboutRun(result, ctx.details ?? null)}`;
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
  ${result.built_for ? field(`built_for: ${result.built_for}`) : ""}
  ${counts.length > 0 ? `<details><summary class="toggle">Details</summary><ul>${counts.map((d) => `<li>${esc(d)}</li>`).join("")}</ul></details>` : ""}
</section>`;
}

/** When the data was collected. A result without that block is dated by when its run started. */
function collectedAt(result: PageResult): string {
  return result.run.collection?.collected_at ?? result.run.started_at;
}

function fold(title: string, body: string, hint = ""): string {
  return `<details class="fold"><summary><span>${title}</span>${hint ? `<span class="hint">${hint}</span>` : ""}</summary><div class="body">${body}</div></details>`;
}

/** Up to about eight words of a text, for a row a person scans. The full text is shown elsewhere. */
function firstWords(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.length <= 8 ? text.trim() : `${words.slice(0, 8).join(" ")}…`;
}

function weeks(days: number): string {
  const w = Math.floor(days / 7);
  return `${days % 7 === 0 ? "" : "over "}${plural(w, "week")}`;
}

/** How the confidence number was made, when it matches the rule that makes it for an ad. */
function confidenceLine(confidence: number): string {
  const cap = TRUST_CAPS.ad_library;
  const shown = `<strong>${esc(confidence.toFixed(2))}</strong>`;
  if (Math.round(cap * LONGEVITY_STRENGTH * 100) / 100 !== confidence) {
    return `<p>Confidence ${shown} is the trust in the source times the strength of the rule.</p>`;
  }
  return `<p class="worked">${cap} <span class="small">ad library record</span> × ${LONGEVITY_STRENGTH} <span class="small">staying power is a signal, not proof</span> = ${shown}</p>`;
}

/**
 * The angles earlier runs sent, so that a day with nothing new still shows the evidence behind
 * what was sent. Labeled as reported earlier, never as new; the run shown above is left out.
 */
function reportedEarlier(result: PageResult, reported: PageReported[]): string {
  const earlier = reported.filter((entry) => entry.reported_at !== result.run.started_at);
  if (earlier.length === 0) return "";
  const cards = earlier.map((entry, i) =>
    itemCard(entry.item, result.items.length + i, entry.source, {
      at: entry.reported_at,
      collectedAt: entry.collected_at,
    }),
  );
  return `
<section class="angles" id="reported" aria-label="Reported earlier">
  <div class="intro">
    <h2>Reported earlier · ${esc(earlier.length)}</h2>
    <p class="small">Sent to you in earlier runs, not new. Each shows its evidence as collected in the run that reported it.</p>
  </div>
  ${cards.join("\n")}
</section>`;
}

function itemCard(
  item: PageItem,
  index: number,
  source?: string,
  reported?: { at: string; collectedAt: string },
): string {
  const adLink = httpsLink(item.ad_url);
  const image = httpsLink(item.ad_image_url, AD_IMAGE_HOST);
  const machineRead = item.text_source === "machine_read";
  const aiNote =
    item.angle && machineRead
      ? "An AI model wrote the angle line and read the ad's words from its image."
      : item.angle
        ? "An AI model wrote the angle line from the ad."
        : machineRead
          ? "An AI model read the ad's words from its image."
          : "";
  const whyId = `why-${index + 1}`;
  const others = item.source_ids.length - 1;
  return `
<details class="card angle">
  <summary>
    <span class="label">Competitor · ${esc(item.competitor)}${reported ? ` · reported ${esc(dayOf(reported.at))}` : ""}</span>
    <span class="angle-line">${item.angle ? esc(item.angle) : "Angle not named"}</span>
    <span class="ran">${esc(plural(item.days_running, "day"))}</span>
  </summary>
  <div class="angle-body">
  ${aiNote ? `<details class="ai"><summary>Read by AI · check the ad</summary><p>${aiNote} Check them against the ad.</p></details>` : ""}

  <dl class="facts">
    <div><dt class="label">Running</dt><dd>${esc(plural(item.days_running, "day"))}<span>${esc(weeks(item.days_running))}</span></dd></div>
    <div><dt class="label">First seen</dt><dd>${esc(day(item.first_seen))}</dd></div>
    <div><dt class="label">Last seen</dt><dd>${esc(day(item.last_seen))}</dd></div>
    <div><dt class="label">Ads</dt><dd>${esc(item.ads_in_angle)}</dd></div>
    ${reported ? `<div class="wide"><dt class="label">Collected</dt><dd>${esc(whenShort(reported.collectedAt))} Israel time</dd></div>` : ""}
    <div class="wide"><dt class="label">Seen on</dt><dd>${esc(source ?? capital(item.channel))}</dd></div>
  </dl>

  ${image ? `<details class="shot"><summary><img src="${esc(image)}" alt="The ad, as the source shows it" loading="lazy" referrerpolicy="no-referrer"><span class="small"><span class="when-closed">View the ad full size</span><span class="when-open">Show smaller</span></span></summary></details>` : ""}

  <div class="next">
    <p class="label">Next step ${field("action")}</p>
    <p>${esc(plainTimes(item.action))}</p>
    <div class="actions">
      <button type="button" class="btn main" data-copy="${whyId}" aria-live="polite" hidden>Copy the rationale</button>
      ${adLink ? `<a class="btn" href="${esc(adLink)}" ${EXTERNAL}>Open the ad at its source · ${esc(hostOf(adLink))}</a>` : '<p class="small">The input gave no link to this ad.</p>'}
    </div>
  </div>

  <div class="folds">
    ${fold(`Why this is a case ${field("why")}`, `<p id="${whyId}">${esc(plainTimes(item.why))}</p>`)}
    ${fold("The ad's own words", `<blockquote>${esc(item.ad_text)}</blockquote>`)}
    ${fold(`How far to trust this ${field("confidence")}`, `${confidenceLine(item.confidence)}<p class="small">Trust in the evidence, not a score of the ad: it says nothing about how the ad will do.</p>`, esc(item.confidence.toFixed(2)))}
    ${fold(
      `All ads in this angle ${field("source_ids")}`,
      item.ads
        ? adItems(item.ads)
        : `<p>${adLink ? `<a href="${esc(adLink)}" ${EXTERNAL}>“${esc(firstWords(item.ad_text))}”</a>` : `“${esc(firstWords(item.ad_text))}”`}${others > 0 ? ` <span class="small">and ${esc(plural(others, "more ad"))}</span>` : ""}</p>${ids(item.source_ids)}`,
      esc(item.source_ids.length),
    )}
  </div>
  </div>
</details>`;
}

/** Ad ids, closed behind a small control: they mean little to a person, but they are the record. */
function ids(list: (string | number)[]): string {
  return `<details class="ids-toggle"><summary class="toggle">Ad ids · ${esc(list.length)}</summary><ul class="ids">${list.map((id) => `<li><code class="chip">${esc(id)}</code></li>`).join("")}</ul></details>`;
}

type AdLine = { id: string | number; words: string | null; url: string | null };

/** Ads a person can recognise: their first words, linked to the ad at its source, with the id beside. */
function adItems(ads: AdLine[]): string {
  const row = (ad: AdLine) => {
    const link = httpsLink(ad.url);
    const words = ad.words ? `“${esc(ad.words)}”` : link ? "Open the ad" : "";
    return `<li>${link ? `<a href="${esc(link)}" ${EXTERNAL}>${words}</a>` : words} <code class="chip">${esc(ad.id)}</code></li>`;
  };
  return `<ul class="ads">${ads.map(row).join("")}</ul>`;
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
  <ul class="small">${problems.map((p) => `<li>${esc(plainTimes(p))}</li>`).join("")}</ul>`,
    `Wait for the next run, due within a day. To know today, look at the competitor's ads yourself at <a href="${SOURCE_PAGE}" ${EXTERNAL}>the source</a>. Do not read this page as all clear.`,
  );
}

function failedNotice(failed: PageLogLine, result: PageResult | null): string {
  return notice(
    "bad",
    "The latest run failed",
    `<p>The run that started on <time datetime="${esc(failed.started_at)}">${esc(when(failed.started_at))}</time> did not finish. ${failed.summary ? esc(plainTimes(failed.summary)) : ""}</p>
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
  <p class="small">${esc(plainTimes(result.run.collection?.note ?? ""))} ${result.run.model ? esc(plainTimes(result.run.model.note)) : ""}</p>`,
  );
}

function exampleNotice(example: NonNullable<PageContext["example"]>): string {
  return notice(
    "example",
    `Example: ${esc(example.title)}`,
    `<p><strong>Not a real run.</strong> ${esc(example.shows)}</p><p class="small">${esc(example.madeFrom)}</p>`,
  );
}

/** What the run left out, what it checked and its notes: all closed until asked for. */
function moreAboutRun(result: PageResult, details: PageDetails | null): string {
  const parts = [skippedFold(result, details), coverageFold(result), notesFold(result)].filter(
    (p) => p !== "",
  );
  return parts.length === 0
    ? ""
    : `<section class="folds" aria-label="About this run">${parts.join("\n")}</section>`;
}

const count = (n: number) => n.toLocaleString("en-US");

/** What the run asked the source, one row per competitor: its addresses, then what came back. */
function coverageFold(result: PageResult): string {
  const asked = result.run.collection?.asked ?? [];
  if (asked.length === 0) return "";
  const source = result.run.collection?.source ?? "the source";
  const byCompetitor = new Map<string, typeof asked>();
  for (const a of asked) byCompetitor.set(a.competitor, [...(byCompetitor.get(a.competitor) ?? []), a]);
  const said = (a: (typeof asked)[number]) => {
    const between = a.source_reports_between;
    const other = a.placed_by_other_advertisers
      ? ` ${count(a.placed_by_other_advertisers)} placed by another company, left out.`
      : "";
    if (a.ads === null) return "No usable answer from the source.";
    if (between !== null && between[1] > a.ads) {
      const total =
        between[0] === between[1] ? count(between[0]) : `${count(between[0])} to ${count(between[1])}`;
      return `Collected ${count(a.ads)} of the ${total} ads the source has, in its order.${other}`;
    }
    return `Collected ${between !== null ? "all " : ""}${plural(a.ads, "ad").replace(/^\d+/, count(a.ads))}.${other}`;
  };
  const rows = [...byCompetitor.entries()].map(([competitor, list]) => {
    const domains = list.map((a) => a.landing_domain);
    // A competitor with no ads under any of its own addresses is not covered. Nothing is taken
    // from a parent company in its place.
    const text = list.every((a) => a.ads === 0)
      ? `No ads on ${source} lead to ${domains.join(" or ")}, so ${competitor} is not covered.`
      : list.length === 1
        ? said(list[0] as (typeof asked)[number])
        : list.map((a) => `${a.landing_domain}: ${said(a)}`).join(" ");
    return `<li><span class="who">${esc(competitor)}</span><span class="where">${esc(domains.join(", "))}</span><span class="what">${esc(text)}</span></li>`;
  });
  return fold(
    "What this run checked",
    `<ul class="coverage">${rows.join("")}</ul>`,
    esc(plural(byCompetitor.size, "competitor")),
  );
}

/** Left-out reasons in Daniel's order: earlier angles first, then timing, then the technical ones. */
const REASONS: [code: string, label: string][] = [
  ["already_reported", "Already reported"],
  ["known", "Already running at the first check"],
  ["left_for_later", "Waiting for a later run"],
  ["too_new", "Under eight weeks so far"],
  ["not_running", "No longer running"],
  ["not_started", "Not started yet"],
  ["placed_by_other", "Placed by another company"],
  ["outside_problem", "Not an ad"],
  ["no_image", "No image to read"],
  ["error_page", "The source showed an error page"],
];

/** The date that matters for a reason. */
function dateFor(
  code: string,
  row: { on: string | null; first_seen: string | null; last_seen: string | null },
) {
  if (code === "already_reported" && row.on) return `reported ${day(row.on)}`;
  if (code === "known" && row.on) return `first checked ${day(row.on)}`;
  if (code === "not_running" && row.last_seen) return `last seen ${day(row.last_seen)}`;
  return row.first_seen ? `first seen ${day(row.first_seen)}` : "";
}

/**
 * Left-out ads. With the side file: by reason, one row per angle, each naming the angle and
 * opening to its ads. Without it: the reasons as they are, each with its ids.
 */
function skippedFold(result: PageResult, details: PageDetails | null): string {
  if (result.skipped.length === 0) return "";
  const title = `Left out, and why ${field("skipped")}`;
  if (details === null) {
    const byReason = new Map<string, (string | number)[]>();
    for (const { id, reason } of result.skipped) byReason.set(reason, [...(byReason.get(reason) ?? []), id]);
    const rows = [...byReason.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([reason, list]) => `<li><p>${esc(plainTimes(reason))}</p>${ids(list)}</li>`);
    return fold(title, `<ul class="reasons">${rows.join("")}</ul>`, esc(result.skipped.length));
  }

  const groupOf = new Map(details.groups.map((g) => [g.group, g]));
  const adOf = new Map(details.ads.map((ad) => [String(ad.id), ad]));
  const byCode = new Map<string, Map<string, (string | number)[]>>();
  for (const { id, code, group } of details.skipped) {
    const rows = byCode.get(code) ?? new Map<string, (string | number)[]>();
    byCode.set(code, rows);
    const key = group ?? `ad:${id}`;
    rows.set(key, [...(rows.get(key) ?? []), id]);
  }
  const rank = (code: string) => {
    const i = REASONS.findIndex(([c]) => c === code);
    return i === -1 ? REASONS.length : i;
  };
  const count = (rows: Map<string, unknown[]>) => [...rows.values()].reduce((n, list) => n + list.length, 0);
  const body = [...byCode.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || count(b[1]) - count(a[1]))
    .map(([code, rows]) => {
      const label = REASONS.find(([c]) => c === code)?.[1] ?? capital(code.replaceAll("_", " "));
      const items = [...rows.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([key, list]) => {
          const group = groupOf.get(key);
          const first = adOf.get(String(list[0]));
          const ads = list.map((id) => adOf.get(String(id)) ?? { id, words: null, url: null });
          const line = group?.angle
            ? `${esc(group.angle)} <span class="chip ai-chip">AI-written</span>`
            : esc(ads.find((ad) => ad.words)?.words ?? "Ad with no readable text");
          const facts = [
            group?.competitor ?? first?.competitor,
            plural(list.length, "ad"),
            group?.days != null ? plural(group.days, "day") : null,
            dateFor(code, {
              on: group?.on ?? null,
              first_seen: group?.first_seen ?? first?.first_seen ?? null,
              last_seen: group?.last_seen ?? first?.last_seen ?? null,
            }),
          ].filter((part) => part);
          return `<li><p class="row-title">${line}</p><p class="small">${esc(facts.join(" · "))}</p><details class="ids-toggle"><summary class="toggle">Ads · ${esc(list.length)}</summary>${adItems(ads)}</details></li>`;
        });
      return fold(esc(label), `<ul class="reasons">${items.join("")}</ul>`, esc(count(rows)));
    })
    .join("\n");
  return fold(title, body, esc(result.skipped.length));
}

// The engine writes each line of run.errors with a fixed prefix: "signal <id>: ...", "collect:
// <source>, <competitor> ...", or a kind such as "ads:". The page reads only these prefixes.
const SIGNAL_NOTE = /^signal (\S+): (.+?)(?:; skipped)?$/;
const SOURCE_NOTE = /^collect: [^,]+, (.+)$/;
const KIND_NOTE = /^(?:ads|input|memory|model|cost|accounting|output check): (.+)$/;
// Two notes about the source that "What this run checked" states row by row.
const SHOWN_ABOVE = [
  /: the source reports .+ matching ads; only the first \d+/,
  /: no ads were found under its own landing domains /,
];

/**
 * The run's notes for a person: the same note once, with the ads it is about behind a fold, and
 * no note that the rows above already state. Every line, as written, stays one click away.
 */
function notesFold(result: PageResult): string {
  const { errors } = result.run;
  if (errors.length === 0) return "";
  const covered = (result.run.collection?.asked ?? []).length > 0;
  const notes = new Map<string, (string | number)[]>();
  for (const line of errors) {
    if (covered && line.startsWith("collect: ") && SHOWN_ABOVE.some((p) => p.test(line))) continue;
    const signal = SIGNAL_NOTE.exec(line);
    const text = signal?.[2] ?? SOURCE_NOTE.exec(line)?.[1] ?? KIND_NOTE.exec(line)?.[1] ?? line;
    const sentence = capital(plainTimes(text)).replace(/([^.])$/, "$1.");
    const ids = notes.get(sentence) ?? [];
    if (signal?.[1]) ids.push(signal[1]);
    notes.set(sentence, ids);
  }
  const rows = [...notes.entries()].map(
    ([sentence, list]) => `<li><p>${esc(sentence)}</p>${list.length > 0 ? ids(list) : ""}</li>`,
  );
  const raw = `<details class="ids-toggle"><summary class="toggle">Every line as written · ${esc(errors.length)}</summary><ul class="small reasons raw">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></details>`;
  return fold(
    `Notes on this run ${field("run.errors")}`,
    `${rows.length > 0 ? `<ul class="reasons">${rows.join("")}</ul>` : ""}${raw}`,
    esc(rows.length),
  );
}
