// Helpers for writing HTML by hand. Every value that comes from data goes through `esc`:
// ad text, angle statements, names and reasons are untrusted and must never become markup.

export { plural } from "../core/util.ts";

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text made safe for HTML content and for quoted attribute values. */
export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c] as string);
}

/** A plain https link, or null. Used before any value is written into `href` or `src`. */
export function httpsLink(value: unknown, onlyHost?: string): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (onlyHost !== undefined && url.hostname !== onlyHost) return null;
  return url.href;
}

export function hostOf(link: string): string {
  return new URL(link).hostname;
}
