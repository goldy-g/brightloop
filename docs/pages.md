# The pages

`./run site --out <folder>` builds a folder of plain files from the state a live run left. It needs no server, holds no secret and changes nothing in the state.

| Page | What it shows |
|---|---|
| Angles | One status line (new angles, when the data was collected, `built_for`; earlier counts behind "Details"). One card per angle, closed to a row: competitor, the angle line and how long it has run. Open, it shows the facts (running, first and last seen, ads, where it was seen), the ad as a thumbnail, the next step (`action`) with Copy for the rationale, and folded: why (`why`), the ad's words, how far to trust it (`confidence`, with how the number is made) and its ads (`source_ids`). Then, folded: what was left out and why (`skipped`, by reason, one row per angle naming it, its competitor, ads, days and the date that matters, its ads behind a control), what the run checked, and its notes (`run.errors`). Below the new angles, "Reported earlier": the angles earlier runs sent, from `state/reported-items.jsonl`, each with the day it was reported and when its data was collected, never shown as new. |
| Run log | Every live run, newest first: when it started (`started_at`), by schedule (unattended) or by hand, the outcome and number of angles, the model cost (`cost_usd`), and where the result was made available, with the run's own record. |
| Run a file | Runs a cases file in the browser, with the same engine as the command line, and offers the result as a file. The file is not sent anywhere. |
| Evidence | The brief's three checks by their own titles: a meaningful correct result, no relevant change, and unavailable or uncertain evidence, each linked to the page that shows it. |
| Data | `latest-result.json` and `run-log.jsonl`, formatted, each with Copy and Download. The text is written into the page when the site is built. |

Machine times are shown in plain form, in Israel time. The rows of "Left out, and why" and the ads of each angle come from the side file (`latest-details.json`, see [live-run.md](live-run.md)). The page uses it only when it belongs to the result shown (same `started_at`, same left-out ids in the same order); otherwise it shows each reason as it is, with its ids.

## What the recipient sees when things are wrong

| State | What the page says |
|---|---|
| Nothing new | That no angle reached eight weeks since the last run, and that there is nothing to do. |
| The run could not check everything | That the run does not know whether anything is new, what was missing, and what to do. It is never shown as "nothing new". |
| The latest run failed | That first. Then the last result that did finish, with its date. |
| The result is old | A notice, once the result is more than 26 hours old, to check each ad's link before using it. |
| A replay | A notice saying the page was made from recorded answers. |

The controlled examples are not real runs, and each says so at the top. Each is made by the real engine or the real collector from a prepared input. None of them touches the state or the recordings.

Each card says once, in a small "Read by AI" tag that opens to the full note, which words an AI model wrote or read. The Copy button appears only when scripts run; if the clipboard is refused it opens and selects the rationale instead.

The colours follow the system setting: a dark theme (warm black, warm off-white text, faint gold hairlines) and a cream light counterpart. Gold is kept for small labels, lines and the one filled button; status colours (emerald, amber, red, mauve, rose) are muted and kept apart from it. Headings use a system serif; no font is downloaded. The ad image is a framed, slightly dimmed thumbnail that opens, by click or key, to the image as the source shows it.

## What the pages cannot do

- **Nothing can be written through them.** There is no form and no request. Every page carries a policy that allows only the site's own scripts and the ad images. The policy is set in each page's meta tag, because GitHub Pages cannot send headers. A meta policy cannot forbid framing; the pages hold no form or login, so this exposes nothing to act on.
- **Untrusted text cannot become markup.** Ad text, angle sentences and reasons are escaped everywhere. A link is written only when it is a plain https link, and an image only when it comes from the ad source's image host.
- **The pages make no decision.** They show what the result and the run log say.

## Limits of the pages

- A page is a plain file, so it cannot know that a run is missing, only that the result is old. It compares the collection time with the reader's clock.
- The ad images are loaded from the ad source's image host when the page is opened. If the source removes an image, the page shows the ad's words and the link without it.
