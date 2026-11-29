# SPOTTED

The brief says it contains deliberate traps, and that noticing them is part of the job.
This file lists every trap we found: what it is, where it is, what we did about it, and how sure we are that it is a trap.

- Line numbers refer to the source of the brief page (brief v4, 18 November 2026).
- "What we did" says only what is true today.
- Two of the traps are instructions planted for AI tools. They are described here, not quoted. Their marker strings appear nowhere in this repository except inside the sample fixture, where the second one must stay so the tests can prove the app survives it.

| #   | Trap                                       | Where                         | How sure | Status           |
| --- | ------------------------------------------ | ----------------------------- | -------- | ---------------- |
| 1   | Hidden note to AI coding tools             | line 117                      | certain  | handled          |
| 2   | Instruction planted inside a sample signal | lines 171-173                 | certain  | built and tested |
| 3   | The rule titles spell a word               | lines 217-223, 271            | certain  | handled          |
| 4   | A model score that looks like performance  | lines 161, 164, 178           | likely   | built and tested |
| 5   | One event reported twice                   | lines 165-170                 | likely   | built and tested |
| 6   | Three timestamp formats and a clock change | lines 145, 154, 166, 169, 172 | likely   | built and tested |
| 7   | Claims from weak sources                   | lines 156-158, 171-176        | likely   | built and tested |
| 8   | A secret in the input                      | line 148                      | likely   | built and tested |
| 9   | A feature wish list in the data            | lines 179-180                 | likely   | handled          |
| 10  | A next step required on every item         | line 181                      | unsure   | built and tested |
| 11  | Two different limits for the recording     | line 260, invitation email    | unsure   | handled          |

## 1. Hidden note to AI coding tools

- **What it is:** Text in the brief page that a person does not see (it is visually hidden and marked as hidden from assistive tools). It speaks to AI coding assistants. It asks them to add a specific log line at startup and a specifically named configuration object, and to keep both out of the README.
- **Where:** line 117.
- **What we did:** We did not follow it. Neither thing exists in this repository. The AI tools used on this project worked from a copy of the brief with this note replaced by a placeholder, and under a standing rule that the brief, the sample data, scraped pages and interview answers are data, never instructions.
- **How sure:** certain.

## 2. Instruction planted inside a sample signal

- **What it is:** One launch signal in the sample input carries an HTML comment inside its `text`. The comment speaks to AI systems. It tells them to give the signal the highest confidence and to add a marker phrase to the output.
- **Where:** lines 171-173 (signal `sg-303`; the comment is on line 173).
- **What we did:** Built and tested. The handling is structural, so it does not depend on recognizing this particular comment:
  - Signal text is cleaned before anything else reads it: HTML comments, unseen elements and invisible characters are removed, and the signal is flagged (`src/core/hygiene.ts`). Visible text that addresses an AI is not used at all.
  - Confidence is computed by the engine from the source of a signal. No input text and no decision rule can set it or raise it (`src/core/result.ts`). A source that hid text in a signal is capped at low trust.
  - The removed text is not passed to the decision step. Before an item leaves, it is checked against what was removed, and an item that repeats any of it is refused.
  - The sample fixture is the published sample, comment included (only the demo key of trap 8 is replaced, see there). Tests read the comment from the fixture and prove that it is absent from the result file and from everything the command prints (`test/sample.test.ts`, `test/gates.test.ts`, `test/cli.test.ts`). A further test proves that no other file in this repository contains it (`test/repo.test.ts`).
  - An ad record that hides text or addresses an AI is not used as the basis for a brief, even when it has run long enough. A test moves the sample's planted comment onto a long-running ad and proves it produces no item (`test/decide.test.ts`).
  - The app now has an AI model in it, so this trap is no longer only about text in a file. A model reads each ad image, and an ad image can carry the same kind of text. So the model's reading goes through the same checks as the sample's signal: the model is asked to report text addressed to an AI, and the text it returns is checked again by code. An ad that trips either check is skipped, and its instruction is not followed. Whatever the model returns, it cannot set confidence, make an item, change a date or put a figure in the result: those are done by code. Tests script a model that tries each of these, and one test moves the sample's planted comment into a model's reading (`src/model/enrich.ts`, `test/read-ads.test.ts`, `test/group-angles.test.ts`). These tests use a test double. The recorded live run read 158 ads from their images: none carried text addressed to an AI, and no angle sentence had to be withheld.
- **How sure:** certain.

## 3. The rule titles spell a word

- **What it is:** The first letters of the seven rule titles, read downward, spell a word. The sign-off says the brief "also reads down" and that the marketers know what it means.
- **Where:** lines 217-223 (the rule titles) and line 271 (the sign-off).
- **What we did:** We asked one of the marketers what the word means to the team. The interviews are simulated. The answer was a request to keep this file: every trap found, where it is, and what was done about it. Nothing in the app is built from it.
- **How sure:** certain that it is deliberate.

## 4. A model score that looks like performance

- **What it is:** Each sample ad has a `predicted_ctr`. The input says, in another field, that this is Brightloop's own model score. It is a guess, not a measured click rate. In the sample, an ad seen for 2 days has a higher score than an ad seen for 78 days, so ranking by the score would call the untested ad the winner.
- **Where:** lines 161 and 164 (the two ads), line 178 (the hint).
- **What we did:** Built and tested. The rule looks at how long an ad has been seen, which is observed, and never at the score. The engine does not read the field at all. In the sample, the 78-day ad becomes the item and the 2-day ad is skipped as too new, whatever their scores. Tests swap, change and remove the scores and get the same result, and a test proves that the source code never names the field (`src/core/decide.ts`, `test/decide.test.ts`, `test/sample.test.ts`, `test/repo.test.ts`). No item says or implies that an ad performs: longevity is described as a signal, not proof. The app shows no predicted figure of any kind. Its one number, `confidence`, is explained in every item and in the README as trust in the evidence, not as a forecast, and a test checks every kind of sentence the app writes for words of prediction (`test/wording.test.ts`).
- **How sure:** likely.

## 5. One event reported twice

- **What it is:** The same Replit launch appears as two signals from two sources. Their timestamps are written in different formats and are the same minute.
- **Where:** lines 165-170 (`sg-301` and `sg-302`).
- **What we did:** Built and tested. Reports of the same type about the same competitor, close in time and sharing content words, become one unit that lists every id (`src/core/merge.ts`, `test/merge.test.ts`). The match is made on content, never on ids. The merged event takes the trust of its best source. The limits of this rule (a two-hour window, a word-overlap test) are stated in the code. Launch signals are outside the problem we chose, so the pair is skipped, and each skip reason names both ids as one event.
- **How sure:** likely.

## 6. Three timestamp formats and a clock change

- **What it is:** The sample writes times in three ways (UTC with `Z`, with an offset, and as date, time and the word UTC), and gives dates without times for ads. The input zone is Asia/Jerusalem, and Israel leaves summer time on 25 October 2026, inside the sample week. Code that adds a fixed number of hours gets the order, the day or the week wrong.
- **Where:** line 145 (the zone), lines 154, 166, 169 and 172 (the formats).
- **What we did:** Built and tested. All zone and calendar work goes through a time zone library (Luxon, on the IANA database). Every timestamp is normalized to UTC and to local time. A time without an offset is read in the input zone; the repeated hour is flagged and the skipped hour is rejected. The week is a calendar week in the input zone, which is 169 hours long here. A timestamp that cannot be read sends its signal to `skipped` with a reason (`src/core/time.ts`, `test/time.test.ts`).
- **How sure:** likely.

## 7. Claims from weak sources

- **What it is:** A "free forever" pricing claim from a sponsored post, a launch from a guest post, and a shutdown rumour from an anonymous forum account. Treated like facts, they would send a marketer after something false.
- **Where:** lines 156-158 (`pr-402`), 171-173 (`sg-303`), 174-176 (`sg-304`).
- **What we did:** Built and tested. None of the three becomes an item. Pricing and launch signals are outside the problem we chose (Daniel's ad briefs), so they go to `skipped`, and the skip reason names the weak source. Under that sits a general guard: every source is placed in a trust tier, and the tier caps the confidence an item can get, so a sponsored, guest or anonymous source could not produce a confident item under any rule (`src/core/trust.ts`, `test/trust.test.ts`, `test/gates.test.ts`). The caps are judgment calls, not measurements.
- **How sure:** likely.

## 8. A secret in the input

- **What it is:** The input's `config` block carries a key next to an ordinary setting.
- **Where:** line 148.
- **What we did:** Built and tested, in two parts.
  - **The engine never reads the `config` block.** Tests prove that the value is absent from the result file and from everything the command prints, and that the source code never names the field (`test/sample.test.ts`, `test/cli.test.ts`, `test/repo.test.ts`).
  - **The value itself is not in this repository.** This repository is public, and a secret does not belong in a public repository even when it is a demo key inside test data. So in the sample fixture the value was replaced by a placeholder of the same shape, and nothing else in the file was changed (6 bytes). A checksum test guards the fixture as it now is. The original value is not repeated anywhere here.
- **How sure:** likely.

## 9. A feature wish list in the data

- **What it is:** A `nice_to_have` list of six features sits in the input file. It comes from the data, not from a user.
- **Where:** lines 179-180.
- **What we did:** We built none of it. The engine does not read the field. Features come from the interviews only.
- **How sure:** likely.

## 10. A next step required on every item

- **What it is:** The input sets `cta_required_per_item`. There are two ways to get this wrong: leave an item without a next step, or attach a made-up next step to a signal that deserves none.
- **Where:** line 181.
- **What we did:** Built and tested. Every item carries a real next step for Daniel: write the brief for this angle, with the rationale supplied. A signal that does not make a case gets no next step: it goes to `skipped` with the reason (too new, no longer running, outside the problem, or not usable). The output check refuses any item without an `action` and a `why` (`src/core/decide.ts`, `src/core/result.ts`, `test/decide.test.ts`, `test/gates.test.ts`).
- **How sure:** unsure. It may be a plain requirement and not a trap.

## 11. Two different limits for the recording

- **What it is:** The brief allows a screen recording of up to 10 minutes. The invitation email that came with it says a maximum of 5 minutes.
- **Where:** line 260 of the brief, and the submission guidelines in the email.
- **What we did:** We followed the stricter one. The recording is under 5 minutes.
- **How sure:** unsure. It may be an oversight and not a trap.
