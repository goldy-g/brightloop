// The engine, as the "Run your own file" page loads it: the same `runEngine` as the command
// line, bundled into one script (engine.js) when the site is built.

import { runEngine, serializeResult } from "../core/engine.ts";

/** Cases text in, result JSON text out. Never throws. */
export function run(casesText: string): string {
  return serializeResult(runEngine(casesText, { now: new Date() }).result);
}
