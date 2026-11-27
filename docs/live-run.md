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

The recording in this repository is the live run of 27 November 2026, which started with an empty memory: 174 ads, 158 images read, 3 grouping calls, a metered cost of $0.040397. It gave 8 items and listed 19 angles as known. One of the "ads" the source gave was a picture of an error page; it is skipped with that reason.

## The memory

The engine keeps no state. It is handed the memory and hands back the updated one. The memory is one list with two kinds of entry: `reported` (an earlier run sent the angle as an item) and `known` (the angle had already run eight weeks when its competitor was first checked, and was never sent).

- **A live run** reads it from `state/memory.json` and writes it back.
- **A file run** has none, so every competitor is checked for the first time: its three longest-running angles are items and the rest are skipped as known. With `--memory <file>` it uses that file.
- **A replay** uses the memory as it was when the run was recorded, and changes no state.

An angle is recognized again by its ads, never by the model's wording: the same competitor, and at least one ad with the same id or the same text. Only what actually left as an item is remembered as reported.

**The day a competitor was first checked** is the earliest `since` among its entries: a first check writes an entry for every angle of that competitor that has run eight weeks. An angle the memory does not hold is known, not new, when it had already run eight weeks on that day. This matters because the source gives only part of a competitor's ads each time (100 of Lovable's thousand or more), and a different part each run. Without it, an old angle that an earlier slice missed would come up as new.

## The daily run

`.github/workflows/daily-run.yml` starts a live run on a schedule, and can be started by hand. One run:

1. Collects, has the model read and group the ads, and decides (`./run collect`). The API key comes from a repository secret. No step prints it.
2. Commits the run's record to the repository: the answers in `recordings/`, and the state in `state/`: the memory, the latest result, its side file and the run log.
3. Builds the pages from that state and publishes them.

Every run adds one line to `state/run-log.jsonl`: when it started, whether the schedule or a person started it, how it ended, and the link to the run's own page on GitHub, where anyone can check what started it.

A run that could not check everything, or that broke, still leaves its line and still publishes the pages, which then say so. The run is marked as failed on GitHub.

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
