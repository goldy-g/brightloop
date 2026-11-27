// Stands in when no model can be called. Every answer says so; nothing is made up.

import type { ModelAnswer, ModelClient } from "./types.ts";

export function unavailableModel(model: string, detail: string): ModelClient {
  const answer = async (): Promise<ModelAnswer<never>> => ({
    kind: "failed",
    reason: "unavailable",
    detail,
    usage: null,
    cost_usd: null,
  });
  return { model, readAd: answer, groupAngles: answer };
}
