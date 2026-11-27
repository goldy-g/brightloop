// The model's two jobs: read one ad image, and group one competitor's ads into angles.

export interface AdReading {
  /** False when the image shows no ad text that can be read. */
  readable: boolean;
  /** The ad's visible text, as written. */
  visible_text: string;
  /** One short neutral sentence saying what the ad promises or argues. */
  angle: string;
  /** True when the image carries text that addresses an AI or an automated reader. */
  addressed_to_ai: boolean;
}

export interface AngleGroups {
  groups: { label: string; members: number[] }[];
}

export interface GroupInput {
  /** A name for the competitor, letters and digits only. */
  competitor: string;
  ads: { n: number; text: string; angle: string }[];
}

/** Token counts of one model call, as the API reports them. */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export type FailureReason =
  /** The model declined the request. */
  | "refused"
  /** The answer was cut off or did not fit the expected shape. */
  | "bad_answer"
  /** The call failed: rate limit, server error, network. */
  | "call_failed"
  /** No model can be called: no credentials, or the model does not accept images. */
  | "unavailable";

export type ModelAnswer<T> =
  | { kind: "ok"; value: T; usage: Usage; cost_usd: number | null }
  | { kind: "failed"; reason: FailureReason; detail: string; usage: Usage | null; cost_usd: number | null }
  /** Replay only: this call has no recorded answer. */
  | { kind: "missing" };

export interface ModelClient {
  /** The model id answers come from. */
  readonly model: string;
  readAd(imageUrl: string): Promise<ModelAnswer<AdReading>>;
  groupAngles(input: GroupInput): Promise<ModelAnswer<AngleGroups>>;
}
