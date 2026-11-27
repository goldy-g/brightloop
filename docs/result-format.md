# The result format

The result is strict JSON: `built_for`, `items`, `skipped` and `run`. The required fields are in the [README](../README.md#the-result). This page lists the rest.

## Extra fields on each item

| Field | Type | Meaning |
|---|---|---|
| `angle_id` | text | The id this angle keeps across runs. Made from the competitor's name and the angle's first ad. |
| `competitor` | text | The competitor, as the input names it. |
| `channel` | text | The ad channel or channels, as the input names them. |
| `angle` | text or `null` | One neutral sentence stating the angle. **Written by a model.** `null` when no model ran, or when the sentence failed a check and was withheld. |
| `ad_text` | text | The text of one ad of the angle: the one that ran longest on its own. This is the competitor's wording, not ours. |
| `text_source` | `"input"` or `"machine_read"` | Where `ad_text` came from. `"machine_read"` means a model read it from the ad's image, and it can contain mistakes. |
| `ads_in_angle` | number | How many ads the angle holds. |
| `ad_url` | link or `null` | The public page of the ad shown in `ad_text`. Open it to see the ad itself. |
| `ad_image_url` | link or `null` | The same ad as an image, when the source gives one. |
| `first_seen` | date | First sighting of the angle's earliest ad, `YYYY-MM-DD`. |
| `last_seen` | date | Last sighting of the angle's latest ad. |
| `days_running` | number | Whole days from `first_seen` to `last_seen`. Always 56 or more. |
| `ads` | list | Every ad of the angle, each as `{ id, words, url }`: its input id, its first words (at most 12) and its link at the source, or `null`. The same ids as `source_ids`, in the same order. |
| `expected_cpa` | always `null` | Not supplied. It is present so that nobody reads its absence as an oversight. |

## Confidence

**Confidence is trust in the evidence. It is not a forecast of how an ad or a brief will perform.** The app shows no predicted figure of any kind, and every item says in its `why` what the number is.

`confidence = the source's trust cap x the rule's strength`

- **The source's trust cap** says how far a claim from that kind of source can be trusted. An ad seen in an ad library has a cap of 0.8. The caps are judgment calls, not measurements (`src/core/trust.ts`).
- **The rule's strength** is fixed at 0.6. The ad library is a good source for the fact that an ad ran this long. The step from "it ran long" to "this angle is worth a brief" is a signal, not proof.

So every item has a confidence of 0.48, whether its angle ran for 56 days or 300. Daniel named a minimum, not a scale.

Confidence is computed in `src/core/result.ts`. The decide step returns a draft with no confidence field, and no input text and no model answer can set it.

## Extra blocks in `run`

A file run writes only `started_at`, `cost_usd` and `errors`. The other runs add blocks:

| Block | Written by | What it holds |
|---|---|---|
| `run.memory` | a file run with `--memory`, a live run, a replay | What the memory did: the outcome (`new_items` or `nothing_new`), the counts, and one plain sentence in `text`. |
| `run.collection` | a live run, a replay | `mode` (`live` or `replay`), when the data was collected, the requests sent, and what each question to the source returned. |
| `run.model` | a live run, a replay | The model id, the calls made, failed and missing, the prompt version, and the date of the price table. |
| `run.health` | a live run, a replay | `ok`, or `incomplete` with what could not be checked. An incomplete run with no items does not mean "nothing new": it means the run does not know. |

## Signals without an id

A signal with no usable id cannot be listed in `skipped`. It is reported in `run.errors` with its position in the input.

## Reasons for leaving an id out

Each `skipped` entry is `{ id, reason }`, as the brief asks. The reason is one plain sentence with plain dates, for example:

- "Too new to make a case: this ad has run 2 days, 17 to 19 October 2026. A case needs eight weeks (56 days)."
- "Already reported on 27 November 2026: this angle (5 ads) is not repeated. It has now run 160 days."
- "Not new: this angle (3 ads) had already run eight weeks when its competitor was first checked, on 27 November 2026. That check did not see it. It has now run 78 days."

A reason never quotes the ad or the model's line: input text stays out of reasons and errors. A live run writes a side file beside the result that names each ad for the pages; see [live-run.md](live-run.md#the-side-file-for-the-pages).
