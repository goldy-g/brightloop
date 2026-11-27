// Recording and replay of model answers. A recorded answer is found by the step, the model id,
// the prompt version and the exact input: change any of them and the old answer no longer matches.

import { toUtcIso } from "../core/time.ts";
import { isObject, stableJson } from "../core/util.ts";
import type { RecordedModelCall } from "../recording.ts";
import { PROMPT_VERSION } from "./prompts.ts";
import type { ModelAnswer, ModelClient } from "./types.ts";

type Step = RecordedModelCall["step"];

/** Wraps a real model client and appends every answer, exactly as received, to `calls`. */
export function recordingModel(inner: ModelClient, calls: RecordedModelCall[], now: () => Date): ModelClient {
  const keep = <T>(step: Step, input: unknown, answer: ModelAnswer<T>): ModelAnswer<T> => {
    calls.push({
      step,
      model: inner.model,
      prompt_version: PROMPT_VERSION,
      input,
      answer,
      answered_at: toUtcIso(now()),
    });
    return answer;
  };
  return {
    model: inner.model,
    readAd: async (imageUrl) => keep("read_ad", { image_url: imageUrl }, await inner.readAd(imageUrl)),
    groupAngles: async (input) => keep("group_angles", input, await inner.groupAngles(input)),
  };
}

/** Calls no model. A call with no recorded answer is "missing", and the caller reports it. */
export function replayModel(model: string, calls: RecordedModelCall[]): ModelClient {
  const byKey = new Map<string, unknown>();
  for (const call of calls)
    byKey.set(callKey(call.step, call.model, call.prompt_version, call.input), call.answer);
  const find = <T>(step: Step, input: unknown): ModelAnswer<T> => {
    const answer = byKey.get(callKey(step, model, PROMPT_VERSION, input));
    return isObject(answer) && (answer.kind === "ok" || answer.kind === "failed")
      ? (answer as ModelAnswer<T>)
      : { kind: "missing" };
  };
  return {
    model,
    readAd: async (imageUrl) => find("read_ad", { image_url: imageUrl }),
    groupAngles: async (input) => find("group_angles", input),
  };
}

function callKey(step: string, model: string, promptVersion: string, input: unknown): string {
  return [step, model, promptVersion, stableJson(input)].join("\n");
}
