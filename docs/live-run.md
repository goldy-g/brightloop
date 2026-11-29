# The live run

## The source

One source: Google's Ads Transparency Center. It needs no login and no key. The app sends the search request the public page sends when a visitor filters by landing domain and date (`src/collect/google.ts`).

- One request per landing domain, five seconds apart. The client name is generic and identifies no person.
- It asks for the ads that were already shown eight weeks before the collection day. The engine then applies the exact rule.
- It collects the first 100 ads per domain, in the source's order. When the source has more, `run.errors` says so.
- An ad that points to a competitor's domain but was placed by another company is skipped. The accepted company names are in `src/sources.ts`.
- A competitor with no ads under its own domains is reported as not covered. Nothing is guessed from a parent company.

Everything in an answer is untrusted data. Each value is checked before it is used.

## Recording and replay

A live run writes one file to `recordings/`. It holds every answer of the source and every answer of the model, exactly as received, and the memory the run started with. It holds no credential.

A replay runs the same code on that file:

```bash
./run replay --recording recordings/google-ads-transparency-2026-11-27T09-17-13Z.json --output replay.json
```

- It sends nothing and calls no model. Its result is labeled `replay`, with the time the data was really collected.
- `cost_usd` is the recorded cost of the original run, not a cost of the replay.
- A source answer or a model answer that the recording does not hold is reported as missing. Nothing is filled in, and the command ends with code 1.
- A model answer is found by the step, the model id, the prompt version and the exact input. Change a prompt and the old answers stop matching.
- `--cases <file>` writes the collected signals as a cases file. A file run on it gives the same items.

The first recording, `google-ads-transparency-2026-11-27T09-17-13Z.json`, is the live run of 27 November 2026, which started with an empty memory: 174 ads, 158 images read, 3 grouping calls, a metered cost of $0.040397. It gave 8 items and listed 19 angles as known. One of the "ads" the source gave was a picture of an error page; it is skipped with that reason. Every later live run adds its own recording.

A replay runs today's code on recorded answers, so it reproduces a run only for the code that made it. The runs of 27 November 10:54 and 11:34 were made before the first-check fix and now replay to 0 items. From 28 November, each recording and run log line names the code that made it (`code_version`).

## The memory

The engine keeps no state. It is handed the memory and hands back the updated one. The memory is one list with two kinds of entry: `reported` (an earlier run sent the angle as an item) and `known` (the angle had already run eight weeks when its competitor was first checked, and was never sent).

- **A live run** reads it from `state/memory.json` and writes it back, last of all its files. If the memory cannot be read in full, the run stops before collecting, logs a failed line and leaves the memory as it was: otherwise it would send again what was sent before. A run that could not check everything keeps only the angles it sent, not the ones it would list as known.
- **A file run** has none, so every angle that has run eight weeks is an item; the first-check rule and the limit per competitor are for a run that remembers. With `--memory <file>` it uses that file, and the rules of a live run apply.
- **A replay** uses the memory as it was when the run was recorded, and changes no state.

An angle is recognized again by its ads, never by the model's wording: the same competitor, and at least one ad with the same id or the same text. Only what actually left as an item is remembered as reported.

**The day a competitor was first checked** is the earliest `since` among its entries: a first check writes an entry for every angle of that competitor that has run eight weeks. An angle the memory does not hold is known, not new, when it had already run eight weeks on that day. This matters because the source gives only part of a competitor's ads each time (100 of Lovable's thousand or more), and a different part each run. Without it, an old angle that an earlier slice missed would come up as new.

## The daily run

`.github/workflows/daily-run.yml` starts a live run twice a day (03:17 and 15:17 UTC), and can be started by hand. GitHub can start a scheduled run hours late. One run:

1. Runs the checks (`npm run check`), so the key is spent only on code that passes them. Then collects, has the model read and group the ads, and decides (`./run collect`). The API key comes from a repository secret. No step prints it.
2. Builds the pages and publishes them.
3. Commits the run's record to the repository: the answers in `recordings/`, the latest result, its side file and the run log. The memory and the list of sent items are committed only when the pages were published, so an angle is never remembered as sent when no page showed it. The run starts from the tip of `main` and rebases before it pushes.

Every run adds one line to `state/run-log.jsonl`: when it started, whether the schedule or a person started it, how it ended, and the link to the run's own page on GitHub, where anyone can check what started it.

A run that could not check everything, or that broke, still leaves its line and still publishes the pages, which then say so. The run is marked as failed on GitHub.

One run is red on GitHub and has no line in the run log: a run started by hand on 28 November at 21:13 UTC published the pages, then failed in the step that saves its record. The run started three minutes later succeeded and is in the log.

Nothing alerts anyone when a scheduled run does not start: GitHub can start one hours late, and disables a schedule after 60 days without repository activity. The page shows an out-of-date notice once the result is 26 hours old; that notice is the only signal. A proper setup would add an external heartbeat check, which needs an account we did not create.

The run data is committed to `main`, beside the code, so that one clone holds everything needed to replay any run. The cost is a history with a bot commit per run; a separate data branch would keep the two apart.

## What was sent

Every item a live run sends is appended to `state/reported-items.jsonl`, as it was sent, with when it was reported and collected. The result page shows them under "Reported earlier", so a day with nothing new still shows the evidence behind what was sent, never as new. The file was started on 28 November from the three committed results that sent items (the runs of 27 November 09:17, 10:54 and 11:34: 8, 1 and 2 items), copied as they are.

## The side file for the pages

A live run writes `state/latest-details.json` beside `state/latest-result.json`. It is for the pages, so they can name each left-out ad to a person. The result file keeps the shape the brief asks for; nothing here is part of it.

```json
{
  "format": 1,
  "started_at": "2026-11-27T11:34:39Z",
  "ads": [
    { "id": "CR…", "competitor": "Lovable", "words": "Lovable | Go From Idea to Launch…", "url": "https://adstransparency.google.com/…",
      "image_url": "https://tpc.googlesyndication.com/…", "first_seen": "2026-09-10", "last_seen": "2026-11-27", "group": "lovable-1a2b3c4d" }
  ],
  "groups": [
    { "group": "lovable-1a2b3c4d", "competitor": "Lovable", "angle": "Cloud infrastructure for building apps.", "ids": ["CR…"],
      "first_seen": "2026-09-10", "last_seen": "2026-11-27", "days": 78, "outcome": "known", "on": "2026-11-27" }
  ],
  "skipped": [{ "id": "CR…", "code": "known", "group": "lovable-1a2b3c4d" }]
}
```

- `started_at` equals the result's `run.started_at`. A page uses the side file only when they match.
- `ads`: every ad in the input. `words` are its first words, and `null` when the ad was not used, so an ad that was rejected is never quoted. `group` is the angle it belongs to in this run.
- `groups`: one per angle or event of this run, with what happened to it as a whole: `"item"` or a code. `on` is the day it was reported (`already_reported`) or the day its competitor was first checked (`known`). All the ids of a group share one outcome, so a page can show one row per angle.
- `skipped`: one entry per id in the result's `skipped`, in the same order, with a stable code.

The codes: `outside_problem`, `unknown_type`, `malformed`, `conflicting_id`, `over_limit`, `placed_by_other`, `no_image`, `not_readable`, `model_refused`, `model_failed`, `model_unavailable`, `no_recording`, `addressed_to_ai`, `no_readable_text`, `error_page`, `hidden_text`, `not_running`, `not_started`, `too_new`, `already_reported`, `known`, `left_for_later`, `output_check`, `unaccounted`.
