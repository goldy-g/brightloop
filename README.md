# brightloop-signals

Built for **Daniel**, Brightloop's paid ads manager. His ad briefs come back from approval when they lack a rationale. The rationale that gets one approved, in his words, is that a competitor has kept an angle running for at least eight weeks: a useful signal, not proof. (The interviews this rests on were simulated.)

So this tool collects competitor ads, finds the angles a competitor has kept running for eight weeks or more, and returns each such angle once, with the rationale written out. It does not produce more ideas.

## Quickstart

**Use it as Daniel.** Open <https://goldy-g.github.io/brightloop/> and open an angle. "Why this is a case" is the rationale for the brief; "Copy the rationale" puts it on the clipboard, and "Open the ad at its source" shows the ad itself. Add the expected CPA yourself: the tool has no cost data. On a day with nothing new, the angles sent earlier are under "Reported earlier".

**Run it yourself.** Needs Node.js 22.18 or newer. No key, no account and no network use for anything below.

```bash
npm ci
```

Run it on a cases file. This is the brief's sample:

```bash
./run --input test/fixtures/brightloop-cases-v4.page.json --output result.json
```

```text
Wrote result.json: 1 item(s), 7 skipped, 0 line(s) in run.errors.
```

The result goes where `--output` says: here `result.json` in the folder you run from.

Run it on real data: the recorded answers of a live run, replayed.

```bash
./run replay --recording recordings/google-ads-transparency-2026-11-27T09-17-13Z.json --output replay.json
```

This is the first live run, and its result in `replay.json` has 8 items.

Prove the whole thing in one command:

```bash
npm run proof
```

It runs the checks (types, lint, tests), then the commands above as separate processes with every key variable removed from their environment, and checks what they wrote. It ends with `PROOF PASSED. No key was given, and no command that uses the network was run.` and one line per check, or with `PROOF FAILED:` and the reason.

Exit codes: `0` the result was written; `1` it was written, but the input, the recording or the source could not be used (see `run.errors`), or a live run stopped and wrote no result (its line in the run log says why); `2` wrong arguments, or a file could not be written. `./run --help` lists every command.

## The result

Strict JSON. This is the sample's result, cut short: one of the seven skipped entries, and a few of the item's extra fields.

```json
{
  "built_for": "daniel",
  "items": [
    {
      "id": "item-1",
      "source_ids": ["ad-117"],
      "confidence": 0.48,
      "action": "Write the brief for this angle and use the reason given here as its rationale. Add the expected CPA yourself: this tool has no cost data and does not estimate one.",
      "why": "Lovable's ad on Meta has run for 78 days, more than 11 weeks: from 2 August to 19 October 2026. A case needs eight weeks (56 days). Staying power this long is a useful signal that the angle is worth a brief. It is not proof that the ad converts: no performance data for it is available here. The confidence number says how far this evidence can be trusted. It says nothing about how an ad will do.",
      "competitor": "Lovable",
      "ad_text": "Build an app in a weekend. No code.",
      "days_running": 78,
      "expected_cpa": null
    }
  ],
  "skipped": [
    {
      "id": "ad-118",
      "reason": "Too new to make a case: this ad has run 2 days, 17 to 19 October 2026. A case needs eight weeks (56 days)."
    }
  ],
  "run": { "started_at": "2026-11-26T12:21:42Z", "cost_usd": 0, "errors": [] }
}
```

| Field | Meaning |
|---|---|
| `built_for` | Always `"daniel"`. |
| `items[].id` | Our id for the item within this result. |
| `items[].source_ids` | Every input id the item is built from: every ad in the angle. |
| `items[].confidence` | 0 to 1. Trust in the evidence. It is not a forecast of how an ad will do. |
| `items[].action` | The next step for Daniel. Written by code. |
| `items[].why` | The rationale: competitor, channel, dates, length, and that longevity is a signal and not proof. Written by code. |
| `skipped[]` | One entry for each input id that did not become an item, with the reason. |
| `run.started_at` | When this run started, in UTC. |
| `run.cost_usd` | The metered cost of the run's model calls. `0` when no model was called. |
| `run.errors` | Every problem and every limit of this run, in plain words. |

Every input id ends up in exactly one place: one item's `source_ids`, or `skipped`. Each `skipped` reason is one plain sentence: what happened, with plain dates. An item carries more fields than shown here: the ad's link and image, its dates, the angle, and `ads`, every ad of the angle with its first words and link. They are listed in [docs/result-format.md](docs/result-format.md), with how confidence is computed.

## The rule

- **Ads only.** Pricing and launch signals are outside the chosen problem. They go to `skipped` with that reason.
- **The unit is the angle:** the ads of one competitor that make the same promise. It runs from the first sighting of its earliest ad to the last sighting of its latest.
- **Eight weeks.** An angle seen for 56 days or more, and still seen in the input week, becomes an item. A newer one is skipped, with how long it has run.
- **Without a memory** (a file run without `--memory`), every angle that has run eight weeks is an item.
- **With a memory** (the live app): the first time a competitor is checked, its three longest-running angles that have run eight weeks become items, and its other ones are listed as known, never queued. After that, an angle becomes an item only when it reaches eight weeks after that first check, even when a later run is the first to see it: the source gives a different slice of a competitor's ads each time. At most three new angles per competitor in one run; any beyond three wait for the next run.
- **Dates that cannot be true are no evidence.** An ad said to be seen after the run started is left out, and no length is worked out from it.
- **Once.** An angle that was reported, or listed as known, does not come up again. A run with nothing new says so.

What the rule never does:

- It does not use `predicted_ctr`, and it shows no predicted figure of its own. The code never reads that field.
- It does not say that an ad performs or converts. Longevity is a signal, not proof, and every item says so.
- It does not supply an expected CPA. The input has no cost data, so any figure would be invented.

## Three ways to run one engine

| Command | Where the signals come from | Needs |
|---|---|---|
| `./run --input … --output …` | a cases file | nothing |
| `./run replay --recording … --output …` | the recorded answers of a live run | nothing |
| `./run collect --output …` | Google's Ads Transparency Center, live | network, and `ANTHROPIC_API_KEY` |

All three call the same function, `runEngine` in `src/core/engine.ts`. Only the source of the signals differs. A replay sends nothing and labels its result as a replay; an answer the recording does not hold is reported as missing, never filled in.

The live run is started twice a day by `.github/workflows/daily-run.yml` (GitHub can start a scheduled run hours late). It records every answer in `recordings/`, keeps its state in `state/` (the memory, the latest result and its side file, every item it sent, one line per run in the run log), and publishes the pages to <https://goldy-g.github.io/brightloop/>. `./run site --out <folder>` builds the same pages locally; it uses esbuild, a dev dependency that `npm ci` installs. More in [docs/live-run.md](docs/live-run.md) and [docs/pages.md](docs/pages.md).

## Where the model is, and where it is not

A live run uses Claude Haiku 5.5 for two steps only:

1. **Read an ad.** The source gives ads as images, so the model reads each image and returns its text.
2. **Group ads into angles.** The model sorts one competitor's ads by the promise they make.

Everything else is plain code: the eight-week rule, what becomes an item, confidence, the dates, and every check on what the model returned. The model cannot set confidence, make an item, change a date or supply a figure. Text inside an ad is data: an ad whose image addresses an AI is skipped.

A file run and a replay call no model. The key is read by the SDK from the environment (or a git-ignored `.env`); the app never prints or stores it. `run.cost_usd` is computed from the token counts each answer reports and the dated price table in `src/model/pricing.ts`.

## How it is built

The engine is pure: no files, no network, no clock, no model.

1. **Scan ids** (`core/scan.ts`). Find every id first, so nothing can be lost later.
2. **Validate and normalize** (`core/parse.ts`, `signal.ts`, `time.ts`, `hygiene.ts`). Bad input becomes a skip with a reason, never a crash. Hidden text is removed.
3. **Merge** (`core/merge.ts`). The ads of one angle become one unit. So do two reports of one event.
4. **Decide** (`core/decide.ts`). The rule above. The only place for product rules.
5. **Build and check** (`core/result.ts`). Confidence is computed here. An item that repeats removed text, or uses a banned word, is not sent.
6. **Account** (`core/account.ts`). A final gate enforces the id rule on every result.
7. **Remember** (`core/memory.ts`). Only what left as an item is added to the memory.

| Folder | What it holds |
|---|---|
| `src/core/` | the engine |
| `src/model/` | the two model steps, the real client, replay of model answers, the price table |
| `src/collect/` | the source adapter and the collection run |
| `src/site/` | the pages |
| `src/cli.ts`, `src/cli-collect.ts` | the commands |
| `test/` | the tests; `test/fixtures/` holds the brief's sample |
| `recordings/`, `state/` | what the live runs recorded and kept |

## Limits

- **Longevity is all the rule looks at.** A competitor can keep a weak angle running. The item says it is a signal, not proof.
- **Reading and grouping by the model were not measured.** Each item shows the ad's image and link next to what the model read, so a mistake can be seen.
- **One source.** Only Google's Ads Transparency Center, and only the first 100 ads per landing domain. v0 has no ads under its own domains there, so it is not covered.
- **Expected CPA is not supplied.** Maya asks for it, and there is no cost data to base one on.
- **The grouping can differ between runs.** The memory recognizes an angle by its ads, not by the model's wording, but an angle whose ads were all replaced can be reported again.

The full list, and the choices behind the rule, are in [docs/decisions-and-limits.md](docs/decisions-and-limits.md).

## More

- [DECISION-LOG.md](DECISION-LOG.md): the decision log, by the brief's five prompts.
- [SPOTTED.md](SPOTTED.md): the traps we found in the brief, and what we did about each.
- [docs/result-format.md](docs/result-format.md): every field, and confidence.
- [docs/live-run.md](docs/live-run.md): the source, recording and replay, the memory, the daily run.
- [docs/pages.md](docs/pages.md): the pages, and what the recipient sees when things go wrong.
- [docs/decisions-and-limits.md](docs/decisions-and-limits.md): the choices we made, and the limits.
