// Turns decisions into output entries. Confidence is computed here and nowhere else, and an
// item that fails a check is not repaired: its signals go to `skipped` and the failure is reported.

import { idKey } from "./ids.ts";
import type { Decision, ItemDraft, ResultItem, SkipCode, SkippedEntry, Unit } from "./types.ts";
import { isObject } from "./util.ts";
import { bannedPatterns, usesBanned } from "./wording.ts";

/** Removed fragments shorter than this are too generic to search for. */
const MIN_FRAGMENT_CHARS = 12;

export function buildOutput(
  decisions: Decision[],
  unitOf: Map<string, Unit>,
  removedFragments: string[],
  bannedWords: string[],
): { items: ResultItem[]; skipped: (SkippedEntry & { code: SkipCode })[]; errors: string[] } {
  const items: ResultItem[] = [];
  const skipped: (SkippedEntry & { code: SkipCode })[] = [];
  const errors: string[] = [];
  const needles = fragmentNeedles(removedFragments);
  const banned = bannedPatterns(bannedWords);

  for (const decision of decisions) {
    if (decision.kind === "skip") {
      for (const id of decision.ids) skipped.push({ id, reason: decision.reason, code: decision.code });
      continue;
    }
    const { draft } = decision;
    const problem = draftProblem(draft, unitOf, needles, banned);
    if (problem !== null) {
      errors.push(`output check: a draft item failed (${problem}); its signals were skipped`);
      for (const id of draft.sourceIds) {
        skipped.push({
          id,
          reason: `Internal error: an item built from this signal failed the output check (${problem}).`,
          code: "output_check",
        });
      }
      continue;
    }
    items.push({
      id: `item-${items.length + 1}`,
      source_ids: [...draft.sourceIds],
      confidence: confidenceOf(draft, unitOf),
      action: draft.action.trim(),
      why: draft.why.trim(),
      ...draft.facts,
    });
  }
  return { items, skipped, errors };
}

// The trust cap of the evidence, scaled down by the rule's strength. An item is only as
// trustworthy as its weakest evidence.
function confidenceOf(draft: ItemDraft, unitOf: Map<string, Unit>): number {
  const caps = draft.sourceIds.map((id) => unitOf.get(idKey(id))?.trust.cap ?? 0);
  return Math.round(Math.min(...caps) * draft.strength * 100) / 100;
}

function draftProblem(
  draft: ItemDraft,
  unitOf: Map<string, Unit>,
  needles: string[],
  banned: RegExp[],
): string | null {
  if (draft.sourceIds.length === 0 || draft.sourceIds.some((id) => !unitOf.has(idKey(id)))) {
    return "it cites no valid signal";
  }
  // Every item needs a real next step and a reason. The brand's word list applies to what the
  // app writes, not to the facts, which may quote an ad's own text.
  for (const name of ["action", "why"] as const) {
    if (draft[name].trim().length === 0) return `${name} is empty`;
    if (usesBanned(draft[name], banned)) return `${name} uses a word the brand bans`;
  }
  const texts = [draft.action, draft.why, ...stringsIn(draft.facts)];
  if (texts.some((text) => leaks(text, needles))) return "it repeats text that was removed from a signal";
  return null;
}

/** Every string inside a value, at any depth. */
function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  return isObject(value) ? Object.values(value).flatMap(stringsIn) : [];
}

function fragmentNeedles(fragments: string[]): string[] {
  const needles = new Set<string>();
  for (const fragment of fragments) {
    for (const piece of [fragment, ...fragment.split(/[.!?;:\n]+/)]) {
      const needle = normalize(piece);
      if (needle.length >= MIN_FRAGMENT_CHARS) needles.add(needle);
    }
  }
  return [...needles];
}

function leaks(text: string, needles: string[]): boolean {
  if (needles.length === 0) return false;
  const haystack = normalize(text);
  return needles.some((needle) => haystack.includes(needle));
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}
