# The pages

`./run site --out <folder>` builds a folder of plain files from the state a live run left. It needs no server, holds no secret and changes nothing in the state.

| Page | What it shows |
|---|---|
| Angles | One status line (new angles, when the data was collected; earlier counts behind "Details"). Then one card per angle: competitor and channel, the angle, how long it has run, first and last seen, number of ads, the ad's image and the next step with a Copy button for the rationale. The rationale, the ad's own words, the confidence and the ad ids are folded under short labels. Then, folded: what was left out and why (grouped by reason), what the run checked, and its notes. |
| Run log | Every live run, newest first: when it started, by schedule or by hand, the outcome, the number of angles, the model cost and a link to the run. |
| Run a file | Runs a cases file in the browser, with the same engine as the command line, and offers the result as a file. The file is not sent anywhere. |
| Examples | Controlled examples of the states below. |

## What the recipient sees when things are wrong

| State | What the page says |
|---|---|
| Nothing new | That no angle crossed the bar since the last run, and that there is nothing to do. |
| The run could not check everything | That the run does not know whether anything is new, what was missing, and what to do. It is never shown as "nothing new". |
| The latest run failed | That first. Then the last result that did finish, with its date. |
| The result is old | A notice, once the result is more than 26 hours old, to check each ad's link before using it. |
| A replay | A notice saying the page was made from recorded answers. |

The controlled examples are not real runs, and each says so at the top. Each is made by the real engine or the real collector from a prepared input. None of them touches the state or the recordings.

Each card says once, in a small "Read by AI" tag that opens to the full note, which words an AI model wrote or read. The Copy button appears only when scripts run; if the clipboard is refused it opens and selects the rationale instead.

The colours follow the system setting: a dark theme (warm black, warm off-white text, faint gold hairlines) and a cream light counterpart. Gold is kept for small labels, lines and the one filled button; status colours (emerald, amber, red, mauve, rose) are muted and kept apart from it. Headings use a system serif; no font is downloaded. The ad image is a framed, slightly dimmed thumbnail that opens, by click or key, to the image as the source shows it.

## What the pages cannot do

- **Nothing can be written through them.** There is no form and no request. Every page carries a policy that allows only the site's own scripts and the ad images.
- **Untrusted text cannot become markup.** Ad text, angle sentences and reasons are escaped everywhere. A link is written only when it is a plain https link, and an image only when it comes from the ad source's image host.
- **The pages make no decision.** They show what the result and the run log say.

## Limits of the pages

- A page is a plain file, so it cannot know that a run is missing, only that the result is old. It compares the collection time with the reader's clock.
- The ad images are loaded from the ad source's image host when the page is opened. If the source removes an image, the page shows the ad's words and the link without it.
