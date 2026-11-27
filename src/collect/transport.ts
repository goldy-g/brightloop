// How the collector talks to the source. Live: real requests, sent slowly, every answer
// recorded exactly as received. Replay: nothing is sent, and a request with no recorded
// answer is reported as missing.

import { toUtcIso } from "../core/time.ts";
import { errorName } from "../core/util.ts";
import type { HttpRequest, RecordedRequest, RecordedResponse } from "../recording.ts";

/** The name this client gives itself. Generic on purpose: it identifies no person and no project. */
export const CLIENT_NAME = "ads-research-script/0.1";

export type Transport = (
  request: HttpRequest,
) => Promise<{ kind: "response"; response: RecordedResponse; replayed: boolean } | { kind: "missing" }>;

/** Two requests are the same when method, address and form fields are the same. */
export function requestKey(request: HttpRequest): string {
  const fields = Object.keys(request.form)
    .sort()
    .map((name) => `${name}=${request.form[name]}`);
  return [request.method, request.url, ...fields].join("\n");
}

export function liveTransport(options: {
  /** Every answer is appended here. */
  entries: RecordedRequest[];
  /** Pause before every request after the first. */
  delayMs: number;
  timeoutMs: number;
  fetch: typeof globalThis.fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
}): Transport {
  let sent = 0;
  return async (request) => {
    if (sent > 0) await options.sleep(options.delayMs);
    sent++;
    let response: RecordedResponse;
    try {
      const answer = await options.fetch(request.url, {
        method: request.method,
        headers: {
          "user-agent": CLIENT_NAME,
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: new URLSearchParams(request.form).toString(),
        redirect: "error",
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      response = { status: answer.status, fetched_at: toUtcIso(options.now()), body: await answer.text() };
    } catch (error) {
      response = { status: 0, fetched_at: toUtcIso(options.now()), body: "", failure: errorName(error) };
    }
    options.entries.push({ request, response });
    return { kind: "response", response, replayed: false };
  };
}

export function replayTransport(entries: RecordedRequest[]): Transport {
  const byKey = new Map<string, RecordedResponse>();
  for (const entry of entries) byKey.set(requestKey(entry.request), entry.response);
  return async (request) => {
    const response = byKey.get(requestKey(request));
    return response ? { kind: "response", response, replayed: true } : { kind: "missing" };
  };
}
