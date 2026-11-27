// Shared by the tests that go through the command line.

import type { Io } from "../src/cli.ts";
import type { ModelClient } from "../src/model/types.ts";
import { fakeFetch, LIVE_NOW } from "./live-helpers.ts";

const mustNot = (what: string) => () => {
  throw new Error(`${what} must not be used here`);
};

/**
 * The command line's surroundings. Without `bodies` the network must not be used; without
 * `model` the live model must not be asked for. Lovable's domain answers; the others have no ads.
 */
export function testIo(
  lines: string[],
  options: {
    now?: Date;
    lovable?: string;
    model?: () => Promise<ModelClient>;
    fetch?: typeof globalThis.fetch;
  } = {},
): Io {
  return {
    out: (line) => void lines.push(line),
    err: (line) => void lines.push(line),
    now: () => options.now ?? LIVE_NOW,
    fetch:
      options.fetch ??
      (options.lovable === undefined
        ? (mustNot("the network") as unknown as typeof globalThis.fetch)
        : fakeFetch({ "lovable.dev": { body: options.lovable } }, [], "{}")),
    sleep: async () => {},
    liveModel: options.model ?? (mustNot("the live model") as () => Promise<ModelClient>),
  };
}
