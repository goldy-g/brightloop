// The id rule: every input id ends up in exactly one place, an item's `source_ids` or
// `skipped`. This gate runs on every result and does not trust the steps before it:
// whatever they produced, what leaves here satisfies the rule, and every repair is reported.

import { describeId, idKey } from "./ids.ts";
import type { InputId, ResultItem, SkippedEntry } from "./types.ts";

const UNACCOUNTED_REASON =
  "Internal error: the engine did not account for this id. It was not used for any item.";

export function enforceAccounting(
  inputIds: InputId[],
  items: ResultItem[],
  skipped: SkippedEntry[],
): { items: ResultItem[]; skipped: SkippedEntry[]; errors: string[] } {
  const errors: string[] = [];
  const known = new Set(inputIds.map(idKey));
  const placed = new Set<string>();

  const outItems: ResultItem[] = [];
  for (const item of items) {
    const sourceIds: InputId[] = [];
    for (const id of item.source_ids) {
      const key = idKey(id);
      if (!known.has(key)) {
        errors.push(
          `accounting: item ${item.id} cited id ${describeId(id)}, which is not in the input; removed`,
        );
      } else if (placed.has(key)) {
        errors.push(`accounting: id ${describeId(id)} was cited more than once; kept in the first item only`);
      } else {
        placed.add(key);
        sourceIds.push(id);
      }
    }
    if (sourceIds.length === 0) {
      errors.push(`accounting: item ${item.id} was dropped because it cites no input id`);
      continue;
    }
    outItems.push({ ...item, source_ids: sourceIds });
  }

  const outSkipped: SkippedEntry[] = [];
  for (const entry of skipped) {
    const key = idKey(entry.id);
    if (!known.has(key)) {
      errors.push(
        `accounting: skipped listed id ${describeId(entry.id)}, which is not in the input; removed`,
      );
    } else if (placed.has(key)) {
      errors.push(
        `accounting: id ${describeId(entry.id)} was both used and skipped; the extra skipped entry was removed`,
      );
    } else {
      placed.add(key);
      outSkipped.push(entry);
    }
  }

  for (const id of inputIds) {
    const key = idKey(id);
    if (!placed.has(key)) {
      placed.add(key);
      outSkipped.push({ id, reason: UNACCOUNTED_REASON });
      errors.push(`accounting: id ${describeId(id)} was not accounted for; added to skipped`);
    }
  }

  // Skipped entries in input order, so the file is stable and easy to compare.
  const order = new Map(inputIds.map((id, i) => [idKey(id), i]));
  outSkipped.sort((a, b) => (order.get(idKey(a.id)) ?? 0) - (order.get(idKey(b.id)) ?? 0));

  return { items: outItems, skipped: outSkipped, errors };
}
