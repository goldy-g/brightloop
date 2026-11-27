// Step one: find the ids. Kept separate and minimal, so that even if a later step fails,
// the engine still knows which ids it has to account for.

import { idKey, isUsableId } from "./ids.ts";
import type { InputId } from "./types.ts";
import { isObject, type Json } from "./util.ts";

export interface IdScan {
  /** The cases object, or null when the text is not a cases object with a `signals` list. */
  root: Json | null;
  /** Every usable id once, in order of first appearance. */
  ids: InputId[];
  /** All entries that carry each id (more than one when the id is repeated). */
  entries: Map<string, { id: InputId; rows: Json[] }>;
  errors: string[];
}

export function scanIds(inputText: string): IdScan {
  const scan: IdScan = { root: null, ids: [], entries: new Map(), errors: [] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(inputText.charCodeAt(0) === 0xfeff ? inputText.slice(1) : inputText);
  } catch {
    // The parser's own message quotes the input, so it is not passed on.
    scan.errors.push("input: not valid JSON; nothing could be read");
    return scan;
  }
  if (!isObject(parsed)) {
    scan.errors.push("input: the top level is not an object; nothing could be read");
    return scan;
  }
  if (!Array.isArray(parsed.signals)) {
    scan.errors.push("input: `signals` is missing or is not a list; nothing could be read");
    return scan;
  }
  scan.root = parsed;

  parsed.signals.forEach((raw: unknown, index) => {
    if (!isObject(raw)) {
      scan.errors.push(`signals[${index}]: not an object; it has no id, so it cannot be listed in skipped`);
      return;
    }
    const id = raw.id;
    if (!isUsableId(id)) {
      scan.errors.push(`signals[${index}]: no usable id; it cannot be listed in skipped`);
      return;
    }
    const entry = scan.entries.get(idKey(id));
    if (entry) {
      entry.rows.push(raw);
    } else {
      scan.entries.set(idKey(id), { id, rows: [raw] });
      scan.ids.push(id);
    }
  });
  return scan;
}
