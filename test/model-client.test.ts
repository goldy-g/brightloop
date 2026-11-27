// The price table and the real model client. The SDK is given a stand-in, so nothing is sent.

import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { anthropicModel, checkModel } from "../src/model/anthropic.ts";
import { costOf, PRICES, PRICES_AS_OF, sumCosts } from "../src/model/pricing.ts";
import { MODEL_ID, READ_AD_SYSTEM } from "../src/model/prompts.ts";
import { FAKE_COST_PER_CALL, FAKE_USAGE, reading } from "./doubles/fake-model-for-tests.ts";
import { adImage as image } from "./helpers.ts";

describe("the price table", () => {
  it("is dated and lists the model in use", () => {
    expect(PRICES_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PRICES[MODEL_ID]).toEqual({ input: 0.1, output: 0.5 });
  });

  it("computes cost from token counts at the listed price", () => {
    // 100,000 tokens of input at 0.10 dollars per million.
    expect(costOf(MODEL_ID, { input_tokens: 100_000, output_tokens: 0 })).toBeCloseTo(0.01, 9);
    expect(costOf(MODEL_ID, { input_tokens: 0, output_tokens: 1_000_000 })).toBeCloseTo(0.5, 9);
    expect(costOf(MODEL_ID, FAKE_USAGE)).toBeCloseTo(FAKE_COST_PER_CALL, 9);
  });

  it("does not guess a price for a model that is not in the table, or a total with an unknown part", () => {
    expect(costOf("some-other-model", FAKE_USAGE)).toBeNull();
    expect(sumCosts([0.1, null, 0.2])).toBeNull();
    expect(sumCosts([0.1, 0.2])).toBeCloseTo(0.3, 9);
    expect(sumCosts([])).toBe(0);
  });
});

describe("the real model client (the SDK is given a stand-in, so nothing is sent)", () => {
  const usage = { input_tokens: 400, output_tokens: 80 };
  function standIn(parse: (body: Record<string, unknown>) => unknown, retrieve?: () => unknown) {
    const bodies: Record<string, unknown>[] = [];
    const client = {
      messages: {
        parse: async (body: Record<string, unknown>) => {
          bodies.push(body);
          return parse(body);
        },
      },
      models: {
        retrieve: async () =>
          retrieve ? retrieve() : { capabilities: { image_input: { supported: true } } },
      },
    } as unknown as Anthropic;
    return { client, bodies };
  }
  const apiError = (status: number, type: string) =>
    Anthropic.APIError.generate(
      status,
      { type: "error", error: { type, message: "details that must not be repeated" } },
      "m",
      new Headers(),
    );

  it("asks for the exact model, with the image as a link, the prompt, structured output and no sampling settings", async () => {
    const { client, bodies } = standIn(() => ({
      stop_reason: "end_turn",
      parsed_output: reading("T", "A"),
      usage,
    }));
    const answer = await anthropicModel(client).readAd(image(1));
    expect(answer).toMatchObject({ kind: "ok", value: { visible_text: "T" } });
    const body = bodies[0] as Record<string, unknown>;
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.system).toBe(READ_AD_SYSTEM);
    expect(body.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "image", source: { type: "url", url: image(1) } },
          { type: "text", text: "Read this ad image and fill the fields." },
        ],
      },
    ]);
    expect((body.output_config as { effort: string; format: unknown }).effort).toBe("low");
    expect((body.output_config as { format: unknown }).format).toBeDefined();
    for (const banned of ["temperature", "top_p", "top_k", "thinking", "tools", "tool_choice"])
      expect(banned in body).toBe(false);
    // The last message is from the user: there is no prefilled answer.
    expect((body.messages as { role: string }[]).at(-1)?.role).toBe("user");
  });

  it("meters cost from the usage the answer reports", async () => {
    const { client } = standIn(() => ({ stop_reason: "end_turn", parsed_output: reading("T", "A"), usage }));
    const answer = await anthropicModel(client).readAd(image(1));
    expect(answer.kind === "ok" && answer.cost_usd).toBeCloseTo((400 * 0.1 + 80 * 0.5) / 1_000_000, 12);
  });

  it("checks why the model stopped before reading the answer", async () => {
    const stops: [string | null, unknown, string, string][] = [
      ["refusal", null, "refused", "the model declined the request"],
      ["refusal", reading("ignored", "ignored"), "refused", "the model declined the request"],
      ["max_tokens", null, "bad_answer", "the answer was cut off"],
      ["end_turn", null, "bad_answer", "the answer did not fit the expected shape"],
      ["pause_turn", reading("T", "A"), "bad_answer", "the answer did not fit the expected shape"],
    ];
    for (const [stop_reason, parsed_output, reason, detail] of stops) {
      const { client } = standIn(() => ({ stop_reason, parsed_output, usage }));
      const answer = await anthropicModel(client).readAd(image(1));
      expect(answer, String(stop_reason)).toMatchObject({
        kind: "failed",
        reason,
        detail,
        usage: { input_tokens: 400, output_tokens: 80 },
      });
      // A refusal or a cut-off answer was still billed, so it still has a cost.
      expect(answer.kind === "failed" && answer.cost_usd).toBeGreaterThan(0);
    }
  });

  it("reports each kind of API error by kind, never by its message", async () => {
    const errors: [unknown, string, string][] = [
      [apiError(401, "authentication_error"), "unavailable", "the API did not accept the credentials"],
      [apiError(403, "permission_error"), "unavailable", "the credentials may not use this model"],
      [apiError(404, "not_found_error"), "unavailable", "the model was not found"],
      [apiError(429, "rate_limit_error"), "call_failed", "rate limited after retries"],
      [apiError(400, "invalid_request_error"), "call_failed", "the API rejected the request (status 400)"],
      [apiError(529, "overloaded_error"), "call_failed", "the API answered with status 529"],
      [
        new Anthropic.APIConnectionError({ message: "details that must not be repeated" }),
        "call_failed",
        "the API could not be reached",
      ],
      [
        new Anthropic.AnthropicError("details that must not be repeated"),
        "unavailable",
        "no usable credentials were found",
      ],
      [new TypeError("details that must not be repeated"), "call_failed", "unexpected error (TypeError)"],
    ];
    for (const [error, reason, detail] of errors) {
      const { client } = standIn(() => {
        throw error;
      });
      for (const answer of [
        await anthropicModel(client).readAd(image(1)),
        await anthropicModel(client).groupAngles({ competitor: "x", ads: [] }),
      ]) {
        expect(answer).toEqual({ kind: "failed", reason, detail, usage: null, cost_usd: null });
        expect(JSON.stringify(answer)).not.toContain("must not be repeated");
      }
    }
  });

  it("confirms before any call that the model answers and accepts images", async () => {
    expect(await checkModel(standIn(() => null).client)).toEqual({ ok: true });
    const noImages = standIn(
      () => null,
      () => ({ capabilities: { image_input: { supported: false } } }),
    );
    expect(await checkModel(noImages.client)).toEqual({
      ok: false,
      detail: "the model does not accept images",
    });
    const unknown = standIn(
      () => null,
      () => ({ capabilities: null }),
    );
    expect(await checkModel(unknown.client)).toEqual({
      ok: false,
      detail: "the model does not accept images",
    });
    const noKey = standIn(
      () => null,
      () => {
        throw apiError(401, "authentication_error");
      },
    );
    expect(await checkModel(noKey.client)).toEqual({
      ok: false,
      detail: "the API did not accept the credentials",
    });
  });
});
