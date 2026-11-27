// A TEST DOUBLE. This is not a model and it calls no model. It returns scripted answers, so
// the code around the model can be tested with no key, no network and no cost. Nothing it
// returns is real model output, and none of it is ever written into the repository's recordings.

import type {
  AdReading,
  AngleGroups,
  GroupInput,
  ModelAnswer,
  ModelClient,
  Usage,
} from "../../src/model/types.ts";

/** Token counts the double reports for every scripted answer: 0.0001 dollars at the listed price. */
export const FAKE_USAGE: Usage = { input_tokens: 500, output_tokens: 100 };
export const FAKE_COST_PER_CALL = 0.0001;

type Scripted<T> = ModelAnswer<T> | T;

export interface FakeModel extends ModelClient {
  readCalls: string[];
  groupCalls: GroupInput[];
}

export function fakeModelForTests(
  script: {
    read?: (imageUrl: string, callNumber: number) => Scripted<AdReading> | Record<string, unknown>;
    group?: (input: GroupInput) => Scripted<AngleGroups> | Record<string, unknown>;
    model?: string;
  } = {},
): FakeModel {
  const readCalls: string[] = [];
  const groupCalls: GroupInput[] = [];
  const wrap = <T>(value: unknown): ModelAnswer<T> => {
    const kind = (value as { kind?: unknown } | null)?.kind;
    if (kind === "ok" || kind === "failed" || kind === "missing") return value as ModelAnswer<T>;
    return { kind: "ok", value: value as T, usage: FAKE_USAGE, cost_usd: FAKE_COST_PER_CALL };
  };
  return {
    model: script.model ?? "claude-haiku-5-5",
    readCalls,
    groupCalls,
    async readAd(imageUrl) {
      readCalls.push(imageUrl);
      const scripted = script.read
        ? script.read(imageUrl, readCalls.length)
        : reading(`Scripted ad text ${imageUrl.split("/").at(-1)}`, "A scripted angle statement.");
      return wrap<AdReading>(scripted);
    },
    async groupAngles(input) {
      groupCalls.push(input);
      // Default script: every ad is its own group.
      const scripted = script.group
        ? script.group(input)
        : { groups: input.ads.map((ad) => ({ label: `Scripted angle ${ad.n}.`, members: [ad.n] })) };
      return wrap<AngleGroups>(scripted);
    },
  };
}

export function reading(visible_text: string, angle: string, over: Partial<AdReading> = {}): AdReading {
  return { readable: true, visible_text, angle, addressed_to_ai: false, ...over };
}

export function failed(
  reason: "refused" | "bad_answer" | "call_failed" | "unavailable",
  billed = false,
): ModelAnswer<never> {
  return {
    kind: "failed",
    reason,
    detail: `scripted ${reason}`,
    usage: billed ? FAKE_USAGE : null,
    cost_usd: billed ? FAKE_COST_PER_CALL : null,
  };
}
