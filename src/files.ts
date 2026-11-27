// Reading and writing files for the command line. A problem is reported by its kind, never
// by an error's message.

import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { errorName } from "./core/util.ts";

export const MAX_INPUT_BYTES = 20 * 1024 * 1024;

export function readText(path: string, what: string): { text: string; problem: string | null } {
  try {
    if (statSync(path).size > MAX_INPUT_BYTES) {
      return { text: "", problem: `${what} is larger than 20 MB; nothing could be read` };
    }
    return { text: readFileSync(path, "utf8"), problem: null };
  } catch {
    return { text: "", problem: `${what} could not be opened; nothing could be read` };
  }
}

/** Writes or appends a file, creating its folder. Returns false, and says so, when it cannot. */
export function writeText(
  path: string,
  text: string,
  report: (line: string) => void,
  how: "replace" | "append" = "replace",
): boolean {
  try {
    mkdirSync(dirname(resolve(path)), { recursive: true });
    (how === "append" ? appendFileSync : writeFileSync)(resolve(path), text, "utf8");
    return true;
  } catch (error) {
    report(`Could not write ${path} (${errorName(error)}).`);
    return false;
  }
}

export function writeJson(path: string, value: unknown, report: (line: string) => void): boolean {
  return writeText(path, `${JSON.stringify(value, null, 2)}\n`, report);
}
