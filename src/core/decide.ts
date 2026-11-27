// The decide step, the only place for product rules: which angles become an item for Daniel,
// and what he should do next. It calls no model, keeps no state and does not know where its
// input came from.

import { describeId, idKey, shortHash } from "./ids.ts";
import { textKey } from "./merge.ts";
import { dateRangeTouchesWeek, daysBetween } from "./time.ts";
import type {
  AdSignal,
  AngleSighting,
  DecideContext,
  DecideOutput,
  Decision,
  InputId,
  RememberedAngle,
  TrustTier,
  Unit,
} from "./types.ts";
import { plural } from "./util.ts";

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
  /** "this ad" or "this angle (3 ads)". */
  what: string;
  /** A sentence for an ad the input lists several times, or nothing. */
  listed: string;
}

export function decide(units: Unit[], ctx: DecideContext): DecideOutput {
  const decisions: Decision[] = [];
  const candidates: Angle[] = [];
  const seenAgain: DecideOutput["seenAgain"] = [];
  const known: AngleSighting[] = [];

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
    const entry = findRemembered(ctx.memory, angle);
    if (entry !== null) {
      const seen = `It has now been seen for ${plural(angle.days, "day")}.`;
      decisions[position] = skip(
        angle.ids,
        entry.kind === "reported"
          ? `Already reported: ${angle.what} was reported in the run of ${entry.since} and is not repeated. ${seen}`
          : `Listed as known: ${angle.what} was already past eight weeks when this competitor was first collected, in the run of ${entry.since}. It is not reported as new. ${seen}`,
      );
      seenAgain.push({ ...sighting(angle), angle_id: entry.angle_id, kind: entry.kind });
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
  // A competitor with nothing in the memory is seen for the first time. Its three
  // longest-running angles are sent. The rest were past the bar before anyone looked, so they
  // are listed as known and never queued. Later, an angle beyond the limit waits for the next run.
  const remembered = new Set(ctx.memory.map((entry) => entry.competitor));
  let leftForLater = 0;
  for (const [competitor, list] of byCompetitor) {
    list.sort((a, b) => b.days - a.days || a.position - b.position);
    const firstTime = !remembered.has(competitor);
    const beyond = list.slice(MAX_ITEMS_PER_COMPETITOR);
    for (const angle of list.slice(0, MAX_ITEMS_PER_COMPETITOR)) decisions[angle.position] = item(angle);
    for (const angle of beyond) {
      const seen = `${angle.what} was seen for ${plural(angle.days, "day")}`;
      if (firstTime) {
        known.push(sighting(angle));
        decisions[angle.position] = skip(
          angle.ids,
          `Already past eight weeks when this competitor was first collected: ${seen}. It is listed as known, not reported as new. A first run reports the ${MAX_ITEMS_PER_COMPETITOR} longest-running angles of a competitor.`,
        );
      } else {
        leftForLater++;
        decisions[angle.position] = skip(
          angle.ids,
          `Past the bar, but left for a later run: ${seen}. A run reports at most ${MAX_ITEMS_PER_COMPETITOR} angles per competitor, the longest-running first. ${beyond.length === 1 ? "1 angle of this competitor was" : `${beyond.length} angles of this competitor were`} left.`,
        );
      }
    }
  }

  return { decisions, seenAgain, known, leftForLater };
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
    what: grouped ? `this angle (${ads.length} ads)` : "this ad",
    listed:
      !grouped && ads.length > 1 ? ` The input lists this ad ${ads.length} times (${idList(ids)}).` : "",
  };
}

function failsTheRule(angle: Angle, ctx: DecideContext): Decision | null {
  const { ids, firstSeen, lastSeen, days, what, listed } = angle;
  if (angle.unit.tampered) {
    return skip(
      ids,
      `Not used: this ad record carried hidden text or text addressed to AI systems. It was removed and not followed. A record that does this is not a basis for a brief.${listed}`,
    );
  }
  // "Has been running" means it still is: the angle must have been seen in the input week.
  if (ctx.week !== null && !dateRangeTouchesWeek(firstSeen, lastSeen, ctx.week)) {
    const week = `${ctx.week.startDate} to ${ctx.week.endDate}`;
    const reason =
      lastSeen < ctx.week.startDate
        ? `Not running any more: ${what} was last seen on ${lastSeen}, before the input week (${week}). It was seen for ${plural(days, "day")}.`
        : `Not seen in the input week (${week}): ${what} was first seen on ${firstSeen}, after the week ended.`;
    return skip(ids, reason + listed);
  }
  if (days < MIN_DAYS_RUNNING) {
    return skip(
      ids,
      `Too new to make a case: ${what} was seen for ${plural(days, "day")} (first seen ${firstSeen}, last seen ${lastSeen}). The bar is eight weeks (${MIN_DAYS_RUNNING} days) of staying power.${listed}`,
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
  const opening = grouped
    ? `${first.competitor} has run this angle on ${channels} in ${ads.length} ads. The earliest was first seen on ${firstSeen} and the latest was last seen on ${lastSeen}: `
    : `${first.competitor}'s ad on ${channels} was first seen on ${firstSeen} and last seen on ${lastSeen}: `;
  const caveats =
    (shown.textSource === "machine_read"
      ? " The ad text was read from the ad's image by an AI model and can contain mistakes: open the ad link to check it."
      : "") + (grouped ? " The ads were grouped into one angle by an AI model, which can be wrong." : "");
  const whole = Math.floor(days / 7);

  return {
    kind: "item",
    draft: {
      sourceIds: ids,
      strength: LONGEVITY_STRENGTH,
      action: ACTION,
      why:
        `${opening}${plural(days, "day")}, which is ${days % 7 === 0 ? `exactly ${whole} weeks` : `more than ${whole} weeks`}. That meets the eight-week bar (${MIN_DAYS_RUNNING} days). ` +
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
  return skip(ids, parts.join(" "));
}

function skip(ids: InputId[], reason: string): Decision {
  return { kind: "skip", ids, reason };
}

function idList(ids: InputId[]): string {
  return ids.map(describeId).join(", ");
}
