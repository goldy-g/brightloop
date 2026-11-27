// The price table: the only place that knows a price. A run's cost is computed from the token
// counts each answer reports, never estimated. A model with no entry here is not used.

import type { Usage } from "./types.ts";

/** The day these prices were checked against https://platform.claude.com/docs/en/about-claude/pricing */
export const PRICES_AS_OF = "2026-11-26";

// US dollars per one million tokens. Images are billed as input tokens. These rates hold for
// prompts of up to 100,000 tokens; this app's prompts are one image, or at most 200 short ad texts.
export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

/** The cost of one call in US dollars, or null when the model has no price here. */
export function costOf(model: string, usage: Usage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const cost = (usage.input_tokens * price.input + usage.output_tokens * price.output) / 1_000_000;
  return Math.round(cost * 1e8) / 1e8;
}

/** Sums costs. Returns null when any part is unknown: an unknown total is not a small total. */
export function sumCosts(costs: (number | null)[]): number | null {
  let total = 0;
  for (const cost of costs) {
    if (cost === null) return null;
    total += cost;
  }
  return Math.round(total * 1_000_000) / 1_000_000;
}
