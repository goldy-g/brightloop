// Shared by the tests of the two model steps.

import { enrichSignals } from "../src/model/enrich.ts";
import type { ModelClient } from "../src/model/types.ts";
import { cases, engine } from "./helpers.ts";

/** The two model steps, then the engine: what a live run does after collecting. */
export async function pipeline(signals: unknown[], model: ModelClient, extra: Record<string, unknown> = {}) {
  const enriched = await enrichSignals(signals, model);
  const { result } = engine(cases(enriched.signals, extra), { now: new Date("2026-11-26T13:00:00Z") });
  return { enriched, result, signals: enriched.signals as Record<string, unknown>[] };
}
