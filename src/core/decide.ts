// The decide step, the only place for product rules: which angles become an item for Daniel,
// and what he should do next. It calls no model, keeps no state and does not know where its
// input came from.

import { describeId, idKey, shortHash } from "./ids.ts";
import { textKey } from "./merge.ts";
import { addDays, dateInZone, dateRangeTouchesWeek, daysBetween, plainDate, plainRange } from "./time.ts";
import type {
  AdSignal,
  AngleSighting,
  DecideContext,
  DecideOutput,
  Decision,
  InputId,
  RememberedAngle,
  SkipCode,
  TrustTier,
  Unit,
} from "./types.ts";
import { firstWords, plural } from "./util.ts";

/** Eight weeks. */
export const MIN_DAYS_RUNNING = 56;

/** The most items one competitor can have in one run. */
export const MAX_ITEMS_PER_COMPETITOR = 3;

/**
 * How far a long-running ad supports "write this brief", from 0 to 1.
 * The ad library is a good source for the fact that the ad ran this long. But the step from
 * "it ran long" to "this angle is worth a brief" is a signal, not proof. So an item gets
 * 0.6 of what its source could support, which keeps it below one half (0.8 x 0.6 = 0.48).
 */
export const LONGEVITY_STRENGTH = 0.6;

const ACTION =
  "Write the brief for this angle and use the reason given here as its rationale. " +
  "Add the expected CPA yourself: this tool has no cost data and does not estimate one.";

const CONFIDENCE_NOTE =
  "The confidence number says how far this evidence can be trusted. It says nothing about how an ad will do.";

const TIER_WORDS: Record<TrustTier, string> = {
  official: "the competitor's own site",
  ad_library: "an ad library",
  third_party: "a third-party site",
  community: "a forum or social post",
  unknown: "no recognizable origin (low trust)",
  paid_or_guest: "sponsored or guest content (low trust)",
  anonymous: "an anonymous author (low trust)",
};

/** One angle: a single ad, one ad listed several times, or several ads a model grouped together. */
interface Angle {
  position: number;
  unit: Unit;
  ads: AdSignal[];
  ids: InputId[];
  /** The first sighting of its earliest ad and the last sighting of its latest ad. */
  firstSeen: string;
  lastSeen: string;
  days: number;
  grouped: boolean;
  /** "This ad" or "This angle (3 ads)", to start a sentence. */
  what: string;
  /** A sentence for an ad the input lists several times, or nothing. */
  listed: string;
}

export function decide(units: Unit[], ctx: DecideContext): DecideOutput {
  const decisions: Decision[] = [];
  const candidates: Angle[] = [];
  const seenAgain: DecideOutput["seenAgain"] = [];
  const known: AngleSighting[] = [];
  const firstChecked = firstCheckDates(ctx);

  units.forEach((unit, position) => {
    if (unit.type !== "ad") {
      decisions[position] = outOfScope(unit);
      return;
    }
    const angle = angleOf(unit, position);
    const failed = failsTheRule(angle, ctx);
    if (failed !== null) {
      decisions[position] = failed;
      return;
    }
    const ran = `It has now run ${plural(angle.days, "day")}.`;
    const entry = findRemembered(ctx.memory, angle);
    if (entry !== null) {
      const on = dateInZone(entry.since, ctx.zone);
      decisions[position] =
        entry.kind === "reported"
          ? skip(
              angle.ids,
              "already_reported",
              `Already reported on ${plainDate(on)}: ${lower(angle.what)} is not repeated. ${ran}`,
              on,
            )
          : skip(
              angle.ids,
              "known",
              `${notNew(angle, firstChecked.get(angle.unit.competitorKey) ?? on)} ${ran}`,
              on,
            );
      seenAgain.push({ ...sighting(angle), angle_id: entry.angle_id, kind: entry.kind });
      return;
    }
    // An angle the memory does not hold, of a competitor that was checked before. If it had
    // already run eight weeks on the day of that first check, it was there all along and the
    // check did not see it: the source gives only part of a competitor's ads each time.
    const checked = firstChecked.get(angle.unit.competitorKey);
    if (checked !== undefined && addDays(angle.firstSeen, MIN_DAYS_RUNNING) <= checked) {
      known.push(sighting(angle));
      decisions[position] = skip(
        angle.ids,
        "known",
        `${notNew(angle, checked)} That check did not see it. ${ran}`,
        checked,
      );
      return;
    }
    candidates.push(angle);
  });

  // The per-competitor limit: the longest-running angles first, ties in input order.
  const byCompetitor = new Map<string, Angle[]>();
  for (const angle of candidates) {
    const list = byCompetitor.get(angle.unit.competitorKey);
    if (list) list.push(angle);
    else byCompetitor.set(angle.unit.competitorKey, [angle]);
  }
  // On a competitor's first check, its three longest-running angles are sent. The rest had run
  // eight weeks before anyone looked, so they are listed as known and never queued. Later, an
  // angle that newly reaches eight weeks and is beyond the limit waits for the next run.
  let leftForLater = 0;
  for (const [competitor, list] of byCompetitor) {
    list.sort((a, b) => b.days - a.days || a.position - b.position);
    if (!ctx.remembering) {
      // No memory: nothing can be told apart as known or as already sent, so every angle that
      // has run eight weeks is an item.
      for (const angle of list) decisions[angle.position] = item(angle);
      continue;
    }
    const firstTime = !firstChecked.has(competitor);
    for (const angle of list.slice(0, MAX_ITEMS_PER_COMPETITOR)) decisions[angle.position] = item(angle);
    for (const angle of list.slice(MAX_ITEMS_PER_COMPETITOR)) {
      const ran = `It has run ${plural(angle.days, "day")}.`;
      if (firstTime) {
        known.push(sighting(angle));
        decisions[angle.position] = skip(
          angle.ids,
          "known",
          `Not new: ${lower(angle.what)} had already run eight weeks when its competitor was first checked, in this run. A first check shows only a competitor's ${MAX_ITEMS_PER_COMPETITOR} longest-running angles. ${ran}`,
        );
      } else {
        leftForLater++;
        decisions[angle.position] = skip(
          angle.ids,
          "left_for_later",
          `Shown next run: ${lower(angle.what)} reached eight weeks since the last check, but its competitor already has ${MAX_ITEMS_PER_COMPETITOR} new angles in this run. ${ran}`,
        );
      }
    }
  }

  return { decisions, seenAgain, known, leftForLater };
}

/**
 * The day each competitor was first checked: the earliest entry the memory holds for it. A
 * first check writes an entry for every angle that had run eight weeks, so this is that day.
 */
function firstCheckDates(ctx: DecideContext): Map<string, string> {
  const dates = new Map<string, string>();
  for (const entry of ctx.memory) {
    const day = dateInZone(entry.since, ctx.zone);
    const known = dates.get(entry.competitor);
    if (known === undefined || day < known) dates.set(entry.competitor, day);
  }
  return dates;
}

function notNew(angle: Angle, checked: string): string {
  return `Not new: ${lower(angle.what)} had already run eight weeks when its competitor was first checked, on ${plainDate(checked)}.`;
}

function sighting(angle: Angle): AngleSighting {
  return {
    angle_id: angleId(angle.unit),
    competitor: angle.unit.competitorKey,
    ad_ids: angle.ids,
    text_keys: textKeys(angle.ads),
  };
}

/** The id an angle keeps for as long as it is remembered. Made from its competitor and its first ad. */
export function angleId(unit: Unit): string {
  const first = unit.members[0];
  const seed = first === undefined ? "" : idKey(first.id);
  return `${unit.competitorKey.slice(0, 24) || "angle"}-${shortHash(seed)}`;
}

/** The text of each ad, reduced to letters and digits, for recognizing an angle again. */
export function textKeys(ads: { text: { text: string } }[]): string[] {
  return [...new Set(ads.map((a) => textKey(a.text.text)).filter((key) => key.length > 0))];
}

// An angle is recognized by its ads, never by the words a model used for it: the same
// competitor, and at least one ad with the same id or the same text as before.
function findRemembered(memory: RememberedAngle[], angle: Angle): RememberedAngle | null {
  const ids = new Set(angle.ids.map(idKey));
  const texts = new Set(textKeys(angle.ads));
  for (const entry of memory) {
    if (entry.competitor !== angle.unit.competitorKey) continue;
    if (entry.ad_ids.some((id) => ids.has(idKey(id))) || entry.text_keys.some((key) => texts.has(key))) {
      return entry;
    }
  }
  return null;
}

function angleOf(unit: Unit, position: number): Angle {
  const ads = unit.members as AdSignal[];
  const ids = ads.map((ad) => ad.id);
  // ISO dates sort as text.
  const firstSeen = ads.map((a) => a.firstSeen).sort()[0] as string;
  const lastSeen = ads
    .map((a) => a.lastSeen)
    .sort()
    .at(-1) as string;
  const grouped = ads.length > 1 && ads.some((a) => a.angleGroup !== null);
  return {
    position,
    unit,
    ads,
    ids,
    firstSeen,
    lastSeen,
    days: daysBetween(firstSeen, lastSeen),
    grouped,
    what: grouped ? `This angle (${ads.length} ads)` : "This ad",
    listed:
      !grouped && ads.length > 1 ? ` The input lists this ad ${ads.length} times (${idList(ids)}).` : "",
  };
}

function failsTheRule(angle: Angle, ctx: DecideContext): Decision | null {
  const { ids, firstSeen, lastSeen, days, what, listed } = angle;
  // A sighting after the run started cannot be true, so no length is worked out from it.
  if (lastSeen > ctx.today) {
    return skip(
      ids,
      "impossible_dates",
      `Not used: ${lower(what)} is said to be last seen on ${plainDate(lastSeen)}, after this run started on ${plainDate(ctx.today)}. Dates that cannot be true are no evidence.${listed}`,
    );
  }
  if (angle.unit.tampered) {
    return skip(
      ids,
      "hidden_text",
      `Not used: this ad hid text or spoke to AI systems. That text was removed and not followed, and an ad that does this is no basis for a brief.${listed}`,
    );
  }
  // "Has been running" means it still is: the angle must have been seen in the input week.
  if (ctx.week !== null && !dateRangeTouchesWeek(firstSeen, lastSeen, ctx.week)) {
    const week = `the week of ${plainRange(ctx.week.startDate, ctx.week.endDate)}`;
    return lastSeen < ctx.week.startDate
      ? skip(
          ids,
          "not_running",
          `No longer shown: ${lower(what)} was last seen on ${plainDate(lastSeen)}, before ${week}. It ran ${plural(days, "day")}.${listed}`,
        )
      : skip(
          ids,
          "not_started",
          `Not yet shown in ${week}: ${lower(what)} was first seen on ${plainDate(firstSeen)}.${listed}`,
        );
  }
  if (days < MIN_DAYS_RUNNING) {
    return skip(
      ids,
      "too_new",
      `Too new to make a case: ${lower(what)} has run ${plural(days, "day")}, ${plainRange(firstSeen, lastSeen)}. A case needs eight weeks (${MIN_DAYS_RUNNING} days).${listed}`,
    );
  }
  return null;
}

function item(angle: Angle): Decision {
  const { unit, ads, ids, firstSeen, lastSeen, days, grouped, listed } = angle;
  const first = ads[0] as AdSignal;
  // The ad shown with the item: the one that ran longest on its own. Ties go to the first in the input.
  const shown = ads.reduce((best, a) => (a.spanDays > best.spanDays ? a : best), first);
  const channels = [...new Set(ads.map((a) => a.channel))].join(", ");
  const channelWords = [...new Set(ads.map((a) => channelName(a.channel)))].join(", ");
  const whole = Math.floor(days / 7);
  const length = `${plural(days, "day")}, ${days % 7 === 0 ? `exactly ${whole} weeks` : `more than ${whole} weeks`}`;
  const opening = grouped
    ? `${first.competitor} has run this angle on ${channelWords} in ${ads.length} ads for ${length}: from ${plainRange(firstSeen, lastSeen)}.`
    : `${first.competitor}'s ad on ${channelWords} has run for ${length}: from ${plainRange(firstSeen, lastSeen)}.`;
  const caveats =
    (shown.textSource === "machine_read"
      ? " The ad text was read from the ad's image by an AI model and can contain mistakes: open the ad link to check it."
      : "") + (grouped ? " The ads were grouped into one angle by an AI model, which can be wrong." : "");

  return {
    kind: "item",
    draft: {
      sourceIds: ids,
      strength: LONGEVITY_STRENGTH,
      action: ACTION,
      why:
        `${opening} A case needs eight weeks (${MIN_DAYS_RUNNING} days). ` +
        "Staying power this long is a useful signal that the angle is worth a brief. " +
        `It is not proof that the ${grouped ? "ads convert" : "ad converts"}: no performance data for ${grouped ? "them" : "it"} is available here. ` +
        `${CONFIDENCE_NOTE}${caveats}${listed}`,
      facts: {
        angle_id: angleId(unit),
        competitor: first.competitor,
        channel: channels,
        angle: ads.find((a) => a.angle !== null)?.angle ?? null,
        ad_text: shown.text.text,
        text_source: shown.textSource,
        ads_in_angle: ads.length,
        ad_url: shown.url,
        ad_image_url: shown.imageUrl,
        first_seen: firstSeen,
        last_seen: lastSeen,
        days_running: days,
        ads: ads.map((ad) => ({ id: ad.id, words: firstWords(ad.text.text), url: ad.url })),
        expected_cpa: null,
      },
    },
  };
}

function outOfScope(unit: Unit): Decision {
  const ids = unit.members.map((m) => m.id);
  const parts = [
    `Outside the chosen problem: this tool builds the case for Daniel's ad briefs from competitor ads, so ${unit.type} signals are not used.`,
  ];
  if (unit.members.length > 1) {
    parts.push(`One event reported ${unit.members.length} times (${idList(ids)}).`);
  }
  parts.push(`Source: ${TIER_WORDS[unit.trust.tier]}.`);
  if (unit.tampered) {
    parts.push("Hidden text or text addressed to AI systems was removed and not followed.");
  }
  return skip(ids, "outside_problem", parts.join(" "));
}

function skip(ids: InputId[], code: SkipCode, reason: string, on?: string): Decision {
  return on === undefined ? { kind: "skip", ids, reason, code } : { kind: "skip", ids, reason, code, on };
}

function lower(what: string): string {
  return what.charAt(0).toLowerCase() + what.slice(1);
}

function idList(ids: InputId[]): string {
  return ids.map(describeId).join(", ");
}

/** How a channel is written in the rationale, which Daniel copies into a brief: "google" reads "Google". */
const CHANNEL_NAMES: Record<string, string> = {
  google: "Google",
  meta: "Meta",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  tiktok: "TikTok",
};
function channelName(channel: string): string {
  return CHANNEL_NAMES[channel.trim().toLowerCase()] ?? channel;
}
