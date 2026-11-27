// Controlled examples of the result page when nothing is new and when things go wrong. They
// are not real runs and each page says so at the top. Each is made by the real engine or the
// real collector from a prepared input, and none of it touches the state or the recordings.

import { collectAndRun } from "../collect/collect.ts";
import type { Transport } from "../collect/transport.ts";
import { type EngineOutput, runEngine } from "../core/engine.ts";
import { toUtcIso } from "../core/time.ts";
import { MODEL_ID } from "../model/prompts.ts";
import { unavailableModel } from "../model/unavailable.ts";
import type { PageLogLine, PageResult } from "./view.ts";

export interface Example {
  file: string;
  title: string;
  shows: string;
  madeFrom: string;
  result: PageResult;
  log: PageLogLine[];
  /** The side file of the run, as a live run would leave it. */
  details?: unknown;
}

// A prepared cases file. The competitor and the ads are invented and named as examples.
const PREPARED_CASES = JSON.stringify({
  week: "2026-W43",
  timezone: "Asia/Jerusalem",
  signals: [
    {
      id: "example-ad-1",
      type: "ad",
      competitor: "Example Competitor",
      channel: "example channel",
      first_seen: "2026-08-02",
      last_seen: "2026-10-19",
      text: "Example ad text: build an app in a weekend.",
    },
    {
      id: "example-ad-2",
      type: "ad",
      competitor: "Example Competitor",
      channel: "example channel",
      first_seen: "2026-10-12",
      last_seen: "2026-10-19",
      text: "Example ad text: ship before Monday.",
    },
  ],
});
const PREPARED = "Made from a prepared cases file with two invented ads of an invented competitor.";

const hoursBefore = (now: Date, hours: number) => new Date(now.getTime() - hours * 3_600_000);

/** An engine result, shown the way the page shows a live result collected at the given time. */
function shownAsLive(run: EngineOutput, collectedAt: Date): PageResult {
  return {
    ...run.result,
    run: {
      ...run.result.run,
      memory: run.summary,
      collection: { mode: "live", collected_at: toUtcIso(collectedAt), note: "", asked: [] },
    },
  };
}

function logLine(
  startedAt: Date,
  outcome: PageLogLine["outcome"],
  summary: string,
  items?: number,
): PageLogLine {
  return {
    started_at: toUtcIso(startedAt),
    trigger: "schedule",
    outcome,
    summary,
    items,
    problems: [],
    cost_usd: 0,
  };
}

/** Builds the examples. `now` is the time the site is built: "fresh" examples are dated just before it. */
export async function buildExamples(now: Date): Promise<Example[]> {
  const firstRunAt = hoursBefore(now, 25);
  const secondRunAt = hoursBefore(now, 2);
  const longAgo = hoursBefore(now, 9 * 24);

  // The same prepared input, run twice, the second time with the memory of the first.
  const first = runEngine(PREPARED_CASES, { now: firstRunAt });
  const second = runEngine(PREPARED_CASES, { now: secondRunAt, memory: first.memory });
  const firstLine = logLine(firstRunAt, "new_items", first.summary.text, 1);

  // The real collector, with a connection that always fails and no model.
  const noConnection: Transport = async () => ({
    kind: "response",
    response: { status: 0, fetched_at: toUtcIso(secondRunAt), body: "", failure: "example: no connection" },
    replayed: false,
  });
  const unreachable = await collectAndRun({
    transport: noConnection,
    model: unavailableModel(MODEL_ID, "example: no model in a controlled example"),
    mode: "live",
    now: secondRunAt,
    collectedAt: secondRunAt,
  });

  return [
    {
      file: "nothing-new.html",
      title: "Nothing new in this run",
      shows:
        "No angle reached eight weeks since the run before. The angle reported earlier is not shown again as new.",
      madeFrom: `${PREPARED} The engine ran on it twice. The second run was given the memory of the first.`,
      result: shownAsLive(second, secondRunAt),
      details: second.details,
      log: [logLine(secondRunAt, "nothing_new", second.summary.text, 0), firstLine],
    },
    {
      file: "source-unavailable.html",
      title: "The source cannot be reached",
      shows:
        "No question to the source got an answer. The page does not say nothing is new: it says the run does not know.",
      madeFrom:
        "Made by the real collector, with a connection that was set to fail every time and with no model. The competitors named are the real list; no data about them was collected.",
      result: unreachable.result,
      details: unreachable.details,
      log: [
        {
          ...logLine(secondRunAt, "incomplete", "This run could not check everything.", 0),
          problems: unreachable.result.run.health.problems,
        },
      ],
    },
    {
      file: "failed-run.html",
      title: "The latest run failed",
      shows:
        "The newest run did not finish. The page says so first, then shows the last result that did, with its date.",
      madeFrom: `${PREPARED} The older result is from the engine. The failed run is one prepared line in a prepared run log.`,
      result: shownAsLive(first, firstRunAt),
      details: first.details,
      log: [
        logLine(
          secondRunAt,
          "failed",
          "The run stopped before it could finish (example). No result was written.",
        ),
        firstLine,
      ],
    },
    {
      file: "out-of-date.html",
      title: "The result is out of date",
      shows: "No run has finished for nine days. Your browser adds the notice, from your own clock.",
      madeFrom: `${PREPARED} It is shown as if it had been collected nine days before this site was built.`,
      result: shownAsLive(first, longAgo),
      details: first.details,
      log: [logLine(longAgo, "new_items", first.summary.text, 1)],
    },
  ];
}
