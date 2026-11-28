// Builds the site: a folder of plain files that any static host can serve. It reads the
// state folder and changes nothing in it. The site needs no server and holds no secret.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { LATEST_DETAILS_FILE, LATEST_RESULT_FILE, REPORTED_ITEMS_FILE, RUN_LOG_FILE } from "../state.ts";
import { buildExamples } from "./examples.ts";
import { renderExamplesPage, renderFilesPage, renderLogPage, renderTryPage } from "./pages.ts";
import { renderResultPage } from "./result-page.ts";
import {
  type PageDetails,
  type PageLogLine,
  type PageResult,
  readDetails,
  readLog,
  readReported,
  readResult,
} from "./view.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = ["style.css", "page.js", "try.js", "icon.svg", "icon-32.png", "apple-touch-icon.png"];

export async function buildSite(options: { stateDir: string; outDir: string; now: Date }): Promise<{
  files: string[];
  /** Whether the state folder held a result of a live run. */
  hasResult: boolean;
  runs: number;
  /** Problems reading the state. The pages still build. */
  errors: string[];
}> {
  const { stateDir, outDir, now } = options;
  const errors: string[] = [];
  const files: string[] = [];
  const put = (name: string, content: string | Uint8Array) => {
    const path = join(outDir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    files.push(name);
  };
  const read = (file: string, what: string): string | null => {
    const path = join(stateDir, file);
    if (!existsSync(path)) return null;
    try {
      return readFileSync(path, "utf8");
    } catch {
      errors.push(`${what} could not be read`);
      return null;
    }
  };

  const resultText = read(LATEST_RESULT_FILE, "the latest result file");
  let result: PageResult | null = null;
  if (resultText !== null) {
    try {
      result = readResult(JSON.parse(resultText));
    } catch {
      // Not JSON: reported below.
    }
    if (result === null) errors.push("the latest result file is not a result; the page shows no result");
  }
  const logText = read(RUN_LOG_FILE, "the run log") ?? "";
  const log: PageLogLine[] = readLog(logText);

  // The side file names each left-out ad. It is used only when it belongs to the result shown;
  // without it the page shows the reasons as they are.
  let details: PageDetails | null = null;
  try {
    details = readDetails(JSON.parse(read(LATEST_DETAILS_FILE, "the side file") ?? "null"), result);
  } catch {
    // Not JSON: the page falls back to the reasons.
  }

  const reported = readReported(read(REPORTED_ITEMS_FILE, "the reported items") ?? "");
  put("index.html", renderResultPage(result, log, { root: "", details, reported }));
  put("log.html", renderLogPage(log, { root: "" }));
  put("try.html", renderTryPage({ root: "" }));
  put("files.html", renderFilesPage(result !== null ? resultText : null, logText, { root: "" }));

  const examples = await buildExamples(now);
  put("examples/index.html", renderExamplesPage(examples, { root: "../" }));
  for (const example of examples) {
    const { title, shows, madeFrom } = example;
    const details = readDetails(example.details, example.result);
    const ctx = { root: "../", example: { title, shows, madeFrom }, details };
    put(`examples/${example.file}`, renderResultPage(example.result, example.log, ctx));
  }

  // The data, as files.
  put(
    LATEST_RESULT_FILE,
    result !== null && resultText !== null
      ? resultText
      : `${JSON.stringify({ no_result: "No live run has finished yet." }, null, 2)}\n`,
  );
  put(RUN_LOG_FILE, logText);
  for (const asset of ASSETS) put(asset, readFileSync(join(HERE, "assets", asset)));

  // The engine for the "Run your own file" page: the same source as the command-line run,
  // bundled into one script.
  const bundle = await build({
    entryPoints: [join(HERE, "browser-entry.ts")],
    bundle: true,
    format: "iife",
    globalName: "BrightloopEngine",
    platform: "browser",
    target: ["es2022"],
    legalComments: "none",
    minify: true,
    write: false,
    logLevel: "silent",
  });
  put("engine.js", (bundle.outputFiles[0] as { contents: Uint8Array }).contents);

  return { files, hasResult: result !== null, runs: log.length, errors };
}
