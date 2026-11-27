// Shared test helpers for collection runs: a stand-in for the source. The answers are made
// up in the shape of real ones. Nothing here uses the network.

import { collectAndRun } from "../src/collect/collect.ts";
import { liveTransport, type Transport } from "../src/collect/transport.ts";
import type { RecordedRequest } from "../src/recording.ts";
import type { Competitor } from "../src/sources.ts";
import { fakeModelForTests } from "./doubles/fake-model-for-tests.ts";
import { adImage } from "./helpers.ts";

export const LIVE_NOW = new Date("2026-11-26T13:00:00Z");
export const TEST_CO: Competitor[] = [{ name: "TestCo", domains: ["example-builder.test"] }];

const seconds = (iso: string) => String(Date.parse(iso) / 1000);

/** One ad, as the source lists it. By default it has run since 2 August 2026 and is Lovable's own. */
export function sourceAd(
  n: number,
  over: Record<string, unknown> = {},
  first = "2026-08-02T10:00:00Z",
  last = "2026-11-26T10:00:00Z",
) {
  return {
    "1": "AR00000000000000000001",
    "2": `CR0000000000000000000${n}`,
    "3": { "3": { "2": `<img src="${adImage(n)}" height="10" width="10">` } },
    "4": 1,
    "6": { "1": seconds(first), "2": 0 },
    "7": { "1": seconds(last), "2": 0 },
    "12": "Lovable Labs Inc.",
    "14": "lovable.dev",
    ...over,
  };
}

export const sourceBody = (ads: unknown[], more = false) =>
  JSON.stringify({ "1": ads, ...(more ? { "2": "next-page-token", "4": "1000", "5": "2000" } : {}) });

type Bodies = Record<string, { status?: number; body: string }>;

/** Answers by landing domain. A domain with no answer gets `otherwise`, or fails like a dead network. */
export function fakeFetch(
  bodies: Bodies,
  log: { url: string; init: RequestInit }[] = [],
  otherwise?: string,
) {
  return (async (url: string, init: RequestInit) => {
    log.push({ url, init });
    const asked = JSON.parse(new URLSearchParams(String(init.body)).get("f.req") ?? "{}")["3"]["12"]["1"];
    const hit = bodies[asked] ?? (otherwise === undefined ? undefined : { body: otherwise });
    if (!hit) throw new TypeError("network down");
    return new Response(hit.body, { status: hit.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
}

/** A live transport on the stand-in source, with what it sent, recorded and slept. */
export function fakeSource(bodies: Bodies) {
  const entries: RecordedRequest[] = [];
  const log: { url: string; init: RequestInit }[] = [];
  const sleeps: number[] = [];
  const transport = liveTransport({
    entries,
    delayMs: 5000,
    timeoutMs: 1000,
    fetch: fakeFetch(bodies, log),
    sleep: async (ms) => void sleeps.push(ms),
    now: () => LIVE_NOW,
  });
  return { transport, entries, log, sleeps };
}

/** A collection run on the stand-in source, with the test double as the model. */
export function collect(transport: Transport, over: Partial<Parameters<typeof collectAndRun>[0]> = {}) {
  return collectAndRun({
    transport,
    model: fakeModelForTests(),
    mode: "live",
    now: LIVE_NOW,
    collectedAt: LIVE_NOW,
    competitors: TEST_CO,
    ...over,
  });
}
