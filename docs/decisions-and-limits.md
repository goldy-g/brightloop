# Choices and limits

The marketer, the problem and the rule were decided by the product owner after the interviews. The interviews were simulated.

## Why this problem

- Daniel first asked for more ad ideas. He has thirty in a document; four were approved last month. Ideas are not the bottleneck: approvals are.
- His briefs come back when they lack a rationale. The rationale he named is a competitor running the angle for at least eight weeks.
- So the tool builds that rationale. It returns few items, each with a case, and it sends everything else to `skipped` with a reason.

## Choices we made

Each can be changed in one place.

1. **The angle must be seen in the input week.** "Has been running" means it still is. When the input has no usable week, the check cannot be applied, and `run.errors` says so.
2. **Strength is fixed at 0.6**, so confidence is 0.48 for every item. See [result-format.md](result-format.md#confidence).
3. **The first check and the backlog.** The first time a competitor is checked, its three longest-running angles that have run eight weeks become items (`MAX_ITEMS_PER_COMPETITOR` in `src/core/decide.ts`). Its other angles that have run eight weeks are listed as known and never queued. After that, an angle becomes an item only when it reaches eight weeks after the day of that first check, at most three per competitor in one run; any beyond three wait for the next run. An angle that had run eight weeks by that day is known, even when a later run is the first to see it. A competitor counts as checked for the first time while nothing of it is remembered.
4. **An angle is recognized again by its ads**, not by the model's wording.
5. **Only what left as an item is remembered as reported.** An angle listed as known is remembered as known.
6. **An ad record that hides text, or addresses an AI, is skipped.** A stray invisible character alone does not count.
7. **Only the competitor's own company's ads count.** Names are compared without case or punctuation.
8. **Brand voice.** `action`, `why` and the model's angle sentence are checked against the input's `banned_words`. The check does not apply to `ad_text`, `competitor` or `channel`, because those quote the source.
9. **The model gets the image as a link.** The app does not download ad images.
10. **A file run uses no model**, and there is no option that makes it.
11. **A model that cannot be metered is not used.**
12. **Expected CPA is never supplied.** There is no cost data in the input, and a model score is not a cost.

## What we did not build

- More ad ideas. It was the first request, and not the problem.
- A competitor digest of launches and prices.
- Anything from the `nice_to_have` list in the sample data. It is data, not a request from a marketer.
- A ranking by `predicted_ctr`. It is a model's guess, and Daniel does not trust predicted figures.

## Limits

- **Longevity is all the rule looks at.** A competitor can keep a weak angle running.
- **Reading and grouping were looked at by eye on one real run, not measured.** The tests of the model steps use a test double. They prove the code around the model, not how well the model reads or groups.
- **The source can give something that is not an ad.** Error-page images are caught by a text check. Another kind of non-ad would get through until it is noticed.
- **The grouping is not stable by itself.** The model groups from scratch in every run. A regrouping can move an ad into an angle that then looks new, when it shares no ad and no text with anything reported.
- **An angle can be reported again when all its ads have been replaced** by ads with new ids and new texts.
- **A first run sends three angles per competitor and no more.** Its other angles that had already run eight weeks never come up as new. They are in `skipped` with that reason, and the result page lists them.
- **One page per landing domain.** The source gives 100 of a competitor's ads per run, and a different 100 each time when it has more. An angle's earliest ad can be outside them, which makes the angle look younger than it is. And an angle that reaches eight weeks can be missed by every slice for a while; it is reported the first time a slice includes it.
- **The meaning of the source's fields is our reading of real answers.** The source documents no API. If its format changes, a run reports that the answer could not be read and collects nothing.
- **`first_seen` and `last_seen` are taken as given.** They do not prove an ad ran on every day in between.
- **A company that changes its name** has its ads skipped until the new name is added to the list. Each such skip is visible.
- **v0 is not covered.** No ads were found under its own domains.
- **A banned word in our own wording blocks the item.** There is no second wording.
- **The patterns that spot text addressed to an AI, and claims about results, are tripwires** and will miss some wording. The protection does not rest on them: nothing an input or a model writes can set confidence, make an item or change a date.
- **Days are counted in the marketers' zone (Asia/Jerusalem).** The source's own day count for an ad can differ by a day or two.
- **Large inputs.** A run handles 5,000 signals; the rest are skipped with a reason. A file larger than 20 MB is not read.
