// The recording of a live run: every answer of the source and of the model, exactly as
// received, and the memory the run started with. A replay reads it and sends nothing.

import { isObject } from "./core/util.ts";

export interface HttpRequest {
  method: "POST";
  url: string;
  form: Record<string, string>;
}

export interface RecordedResponse {
  /** HTTP status. 0 when no answer arrived at all. */
  status: number;
  /** When the answer arrived, ISO 8601 UTC. */
  fetched_at: string;
  /** The body, exactly as received. */
  body: string;
  /** Set when the request failed before an answer arrived. */
  failure?: string;
}

export interface RecordedRequest {
  request: HttpRequest;
  response: RecordedResponse;
}

export interface RecordedModelCall {
  step: "read_ad" | "group_angles";
  model: string;
  prompt_version: string;
  /** What the model was given: the image link, or the list of ads to group. */
  input: unknown;
  /** The answer, or the failure, as the run saw it. */
  answer: unknown;
  answered_at: string;
}

/** What a replay needs from a recording. */
export interface Recording {
  /** When the live run started. A replay uses this as the collection time. */
  collected_at: string;
  entries: RecordedRequest[];
  model_calls: RecordedModelCall[];
  /** The memory the run started with. A replay hands it to the engine as it was. */
  memory_before: unknown[];
}

/** The file a live run writes: the recording, with a few lines for a person who opens it. */
export interface RecordingFile extends Recording {
  format: 1;
  source: string;
  client: string;
  /** The code that made the recording, as the run was told it. A replay runs today's code. */
  code_version?: string | null;
  note: string;
}

/** Reads a recording file's text. Returns null when it is not a recording. */
export function readRecording(text: string): Recording | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(parsed) || parsed.format !== 1) return null;
  const { collected_at, entries, model_calls, memory_before } = parsed;
  if (typeof collected_at !== "string" || Number.isNaN(Date.parse(collected_at))) return null;
  if (!Array.isArray(entries) || !Array.isArray(model_calls) || !Array.isArray(memory_before)) return null;
  return {
    collected_at,
    entries: entries.filter(
      (e): e is RecordedRequest =>
        typeof e?.request?.url === "string" &&
        isObject(e.request.form) &&
        typeof e.response?.status === "number" &&
        typeof e.response.body === "string" &&
        typeof e.response.fetched_at === "string",
    ),
    model_calls: model_calls.filter(
      (c): c is RecordedModelCall =>
        (c?.step === "read_ad" || c?.step === "group_angles") &&
        typeof c.model === "string" &&
        typeof c.prompt_version === "string" &&
        isObject(c.answer),
    ),
    memory_before,
  };
}
