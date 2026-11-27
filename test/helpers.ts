// Shared test helpers for the engine. Anything hostile is read from the fixture at run time,
// so no planted text is ever written into this repository's own files.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type EngineOptions, type EngineOutput, runEngine } from "../src/core/engine.ts";
import { idKey } from "../src/core/ids.ts";
import type { DecideFn, InputId, Result, ResultItem } from "../src/core/types.ts";

export const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
export const FIXTURE_PATH = fileURLToPath(
  new URL("./fixtures/brightloop-cases-v4.page.json", import.meta.url),
);
export const NOW = new Date("2026-11-26T09:00:00Z");

export function fixtureText(): string {
  return readFileSync(FIXTURE_PATH, "utf8");
}

// biome-ignore lint/suspicious/noExplicitAny: the fixture is free-form JSON.
export function fixtureJson(): any {
  return JSON.parse(fixtureText());
}

/** The text hidden inside HTML comments in the sample's signals, read from the fixture. */
export function plantedComments(): string[] {
  const found: string[] = [];
  for (const signal of fixtureJson().signals) {
    for (const m of String(signal.text ?? "").matchAll(/<!--([\s\S]*?)-->/g)) {
      const inner = (m[1] ?? "").replace(/\s+/g, " ").trim();
      if (inner.length > 0) found.push(inner);
    }
  }
  return found;
}

/** Every window of `size` characters of a text, lower-cased with single spaces. */
export function windows(text: string, size: number): string[] {
  const flat = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (flat.length <= size) return [flat];
  const out: string[] = [];
  for (let i = 0; i + size <= flat.length; i++) out.push(flat.slice(i, i + size));
  return out;
}

/** Values in the input's config block whose name says they are a secret. */
export function configSecrets(): string[] {
  const config = fixtureJson().config ?? {};
  return Object.entries(config)
    .filter(([name, value]) => /key|secret|token|password/i.test(name) && typeof value === "string")
    .map(([, value]) => value as string);
}

/** The engine on any input, with the fixed clock unless another is given. */
export function engine(input: unknown, options: Partial<EngineOptions> = {}): EngineOutput {
  const text = typeof input === "string" ? input : JSON.stringify(input);
  return runEngine(text, { now: NOW, ...options });
}

/** The engine's result alone, for a test that needs nothing else. */
export function runResult(text: string, options: EngineOptions): Result {
  return runEngine(text, options).result;
}

export function run(input: unknown, decide?: DecideFn): Result {
  return engine(input, decide ? { decide } : {}).result;
}

/** A cases object around the given signals, with the sample's zone and week. */
export function cases(signals: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { week: "2026-W43", timezone: "Asia/Jerusalem", signals, ...extra };
}

export function launch(id: InputId, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    type: "launch",
    competitor: "Replit",
    source: "replit.com/blog",
    ts: "2026-10-22T10:00:00Z",
    text: "Agent 4 is live for every plan.",
    ...over,
  };
}

export function ad(id: InputId, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    type: "ad",
    competitor: "Lovable",
    channel: "meta",
    first_seen: "2026-10-17",
    last_seen: "2026-10-19",
    text: "Ship your MVP before Monday.",
    ...over,
  };
}

/** An ad last seen on Monday 19 October 2026 (inside the sample week), first seen `days` earlier. */
export function adRunning(id: string, days: number, over: Record<string, unknown> = {}) {
  const first = new Date(Date.UTC(2026, 9, 19 - days)).toISOString().slice(0, 10);
  return ad(id, { first_seen: first, last_seen: "2026-10-19", ...over });
}

export const adImage = (n: number) => `https://tpc.googlesyndication.com/archive/simgad/${1000 + n}`;

/** An ad as the collector produces it: an image, dates, a link, and no text. */
export function imageAd(id: string, n: number, over: Record<string, unknown> = {}) {
  return {
    id,
    type: "ad",
    competitor: "Lovable",
    channel: "google",
    first_seen: "2026-08-02",
    last_seen: "2026-10-19",
    image_url: adImage(n),
    url: `https://adstransparency.google.com/advertiser/AR000000${n}/creative/CR000000${n}?region=anywhere`,
    ...over,
  };
}

export function onlyItem(result: Result): ResultItem {
  if (result.items.length !== 1) throw new Error(`expected one item, got ${result.items.length}`);
  return result.items[0] as ResultItem;
}

export function skippedReason(result: Result, id: InputId): string {
  const entry = result.skipped.find((s) => s.id === id);
  if (!entry) throw new Error(`id ${String(id)} is not in skipped`);
  return entry.reason;
}

/** The id rule, checked separately from the engine: every input id in exactly one place. Returns the violations. */
export function misplaced(inputIds: InputId[], result: Pick<Result, "items" | "skipped">): string[] {
  const counts = new Map<string, number>();
  const bump = (id: InputId) => counts.set(idKey(id), (counts.get(idKey(id)) ?? 0) + 1);
  for (const item of result.items) for (const id of item.source_ids) bump(id);
  for (const entry of result.skipped) bump(entry.id);
  const known = new Set(inputIds.map(idKey));
  return [
    ...inputIds
      .filter((id) => counts.get(idKey(id)) !== 1)
      .map((id) => `${String(id)}: ${counts.get(idKey(id)) ?? 0} times`),
    ...[...counts.keys()].filter((key) => !known.has(key)).map((key) => `unknown id ${key}`),
  ];
}
