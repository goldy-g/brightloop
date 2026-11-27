// Ids are opaque labels from the input. They are compared and echoed, never interpreted.

import type { InputId } from "./types.ts";

export function isUsableId(value: unknown): value is InputId {
  return (
    (typeof value === "string" && value.length > 0) || (typeof value === "number" && Number.isFinite(value))
  );
}

/** A stable key for an id, so the number 7 and the string "7" stay different ids. */
export function idKey(id: InputId): string {
  return typeof id === "number" ? `n:${id}` : `s:${id}`;
}

/** An id as it may appear in a message: cut short if it is very long. */
export function describeId(id: InputId): string {
  const text = String(id);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/** Eight hex digits (FNV-1a, 32 bit): a short fingerprint that is safe to print. Not a security measure. */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
