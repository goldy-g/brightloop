// Small helpers shared across the app.

export type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** JSON text with object keys in sorted order, so key order never makes two values differ. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

// An error's message can quote the input or a request, so only its name is ever reported.
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "error";
}

/** "1 item" / "3 items". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The start of a text, for naming an ad to a person: at most 12 words and 90 characters. */
export function firstWords(text: string): string {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  let out = words.slice(0, 12).join(" ");
  if (out.length > 90) out = out.slice(0, 90).replace(/\s+\S*$/, "");
  return out.length < text.trim().length ? `${out}…` : out;
}
