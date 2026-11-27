// The real model client: two plain calls to the Claude API through the official SDK. The SDK
// resolves the credentials from the environment; this file never reads or stores a key.

import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { errorName } from "../core/util.ts";
import { costOf } from "./pricing.ts";
import { GROUP_ANGLES_SYSTEM, groupAnglesUser, MODEL_ID, READ_AD_SYSTEM, READ_AD_USER } from "./prompts.ts";
import type {
  AdReading,
  AngleGroups,
  FailureReason,
  GroupInput,
  ModelAnswer,
  ModelClient,
  Usage,
} from "./types.ts";
import { unavailableModel } from "./unavailable.ts";

const AdReadingSchema = z.object({
  readable: z.boolean(),
  visible_text: z.string(),
  angle: z.string(),
  addressed_to_ai: z.boolean(),
});

const AngleGroupsSchema = z.object({
  groups: z.array(z.object({ label: z.string(), members: z.array(z.number()) })),
});

/**
 * The model a live run uses. Credentials come from the environment, or from a local .env file.
 * When the model cannot be used, the run still completes: the stand-in returned here makes
 * every ad that needed the model end in `skipped` with the reason.
 */
export async function liveModel(): Promise<ModelClient> {
  try {
    if (existsSync(".env")) process.loadEnvFile(".env");
  } catch {
    // An unreadable .env is the same as none.
  }
  try {
    const client = new Anthropic();
    const available = await checkModel(client);
    return available.ok ? anthropicModel(client) : unavailableModel(MODEL_ID, available.detail);
  } catch {
    return unavailableModel(MODEL_ID, "no usable credentials were found");
  }
}

/**
 * Checks, before any ad is read, that the model can be reached with the credentials at hand
 * and that it accepts images. One call to the Models API. It costs nothing.
 */
export async function checkModel(
  client: Anthropic,
  model: string = MODEL_ID,
): Promise<{ ok: true } | { ok: false; detail: string }> {
  try {
    const info = await client.models.retrieve(model);
    if (info.capabilities?.image_input.supported !== true) {
      return { ok: false, detail: "the model does not accept images" };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, detail: describe(error).detail };
  }
}

export function anthropicModel(client: Anthropic, model: string = MODEL_ID): ModelClient {
  return {
    model,

    async readAd(imageUrl) {
      return call<AdReading>(model, () =>
        client.messages.parse({
          model,
          max_tokens: 4096,
          system: READ_AD_SYSTEM,
          messages: [
            {
              role: "user",
              content: [
                { type: "image", source: { type: "url", url: imageUrl } },
                { type: "text", text: READ_AD_USER },
              ],
            },
          ],
          output_config: { effort: "low", format: zodOutputFormat(AdReadingSchema) },
        }),
      );
    },

    async groupAngles(input: GroupInput) {
      return call<AngleGroups>(model, () =>
        client.messages.parse({
          model,
          max_tokens: 16000,
          system: GROUP_ANGLES_SYSTEM,
          messages: [{ role: "user", content: groupAnglesUser(input.ads) }],
          output_config: { effort: "medium", format: zodOutputFormat(AngleGroupsSchema) },
        }),
      );
    },
  };
}

interface Parsed<T> {
  stop_reason: string | null;
  parsed_output: T | null;
  usage: Usage;
}

async function call<T>(model: string, send: () => Promise<Parsed<T>>): Promise<ModelAnswer<T>> {
  let response: Parsed<T>;
  try {
    response = await send();
  } catch (error) {
    return { kind: "failed", ...describe(error), usage: null, cost_usd: null };
  }
  const { input_tokens, output_tokens } = response.usage;
  const usage: Usage = { input_tokens, output_tokens };
  const cost_usd = costOf(model, usage);
  // Check why the model stopped before reading what it wrote. A refusal has no usable content,
  // and this model has no server-side fallback, so the ad is simply reported as not read.
  if (response.stop_reason === "refusal") {
    return { kind: "failed", reason: "refused", detail: "the model declined the request", usage, cost_usd };
  }
  if (response.stop_reason !== "end_turn" || response.parsed_output === null) {
    const detail =
      response.stop_reason === "max_tokens"
        ? "the answer was cut off"
        : "the answer did not fit the expected shape";
    return { kind: "failed", reason: "bad_answer", detail, usage, cost_usd };
  }
  return { kind: "ok", value: response.parsed_output, usage, cost_usd };
}

// Most specific first. Only the kind of failure is reported: an error's own message can
// carry request details, so it is never passed on.
function describe(error: unknown): { reason: FailureReason; detail: string } {
  if (error instanceof Anthropic.AuthenticationError) {
    return { reason: "unavailable", detail: "the API did not accept the credentials" };
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return { reason: "unavailable", detail: "the credentials may not use this model" };
  }
  if (error instanceof Anthropic.NotFoundError) {
    return { reason: "unavailable", detail: "the model was not found" };
  }
  if (error instanceof Anthropic.RateLimitError) {
    return { reason: "call_failed", detail: "rate limited after retries" };
  }
  if (error instanceof Anthropic.BadRequestError) {
    return { reason: "call_failed", detail: "the API rejected the request (status 400)" };
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return { reason: "call_failed", detail: "the API could not be reached" };
  }
  if (error instanceof Anthropic.APIError) {
    return { reason: "call_failed", detail: `the API answered with status ${error.status ?? "unknown"}` };
  }
  // Thrown by the SDK itself, before any request, when no credentials can be found.
  if (error instanceof Anthropic.AnthropicError) {
    return { reason: "unavailable", detail: "no usable credentials were found" };
  }
  return { reason: "call_failed", detail: `unexpected error (${errorName(error)})` };
}
