# Decision log

Built from scratch for this assignment, with Claude Code. The app itself calls Claude Haiku 5.5 for two steps only: reading ad images and grouping ads into angles. The decisions were mine: to build for Daniel and for approvals, against his stated request; to take the eight-week rule from his own words; to show no predicted figure; to collect from one source whose terms allow it. The rules I gave the tools are in [CLAUDE.md](CLAUDE.md), the traps I found are in [SPOTTED.md](SPOTTED.md), and the screen recording is a scripted capture of the live app, narrated by a synthetic voice reading my script. Every marketer quote below is from the simulated interviews.

## What happened to the user?

- Daniel, the paid ads manager, first asked for volume: "Give me more ad ideas; I'm always short of fresh angles."
- Then the real episode (simulated): "Ideas aren't the bottleneck; approvals are. I have 30 ideas in a doc, and four got approved last month. Briefs come back from Maya two or three times when they lack a rationale and an expected CPA."
- What gets one approved: "The rationale that gets a brief approved is that a competitor has been running the angle for at least eight weeks. I treat longevity as a useful signal, not proof of conversions; a brand-new ad hasn't shown that staying power."
- Maya, who approves his briefs: "Daniel's ad ideas are volume for volume's sake." Asked again at the end what to build, Daniel repeated his first request.

## Why this problem and this scope?

- **Problem:** his briefs come back for lack of a rationale. His own numbers and both colleagues point at approvals, not ideas.
- **Expected benefit, not measured:** a brief that arrives with its rationale should come back less often for that reason. It does nothing for the missing expected CPA.
- **Scope:** ads only. Each angle a competitor has run for eight weeks or more reaches Daniel once, with the rationale and the next step.
- **Access constraints:** Meta and LinkedIn forbid or block automated collection, so there is one source, Google's Ads Transparency Center. There is no cost data, so the app never estimates an expected CPA. I used 24 of 60 questions; how a CPA is worked out, what Maya accepts, and where and how often Daniel wants the result were asked and not answered, so delivery on the site is my choice.
- **Not pursued:** Noa's request to know what competitors ship "before Twitter does". Maya called it "nice reading, zero impact", and Noa gave no example.

## What else could solve the need?

- **A. Generate more ad ideas with a model.** His literal request, and easy to build.
- **B, chosen. Bring evidence for an angle.** A fixed rule in plain code decides; the model only reads images and groups ads.
- **The trade-off:** A adds volume, which Maya and Noa call the problem, and gives Maya no reason to approve. B gives few angles, each with the rationale Daniel named. Its cost is coverage: an idea no competitor has run for eight weeks gets no support.
- **Ruled out:** ranking ads by predicted performance. Daniel: "It ranked a two-day-old ad as the best one, and that ad died a week later. I don't trust predicted anything."

## What assumption could make this fail?

- **The riskiest:** Maya accepts eight weeks of longevity as a rationale while the brief still has no expected CPA. This rests on Daniel's account alone.
- **Test 1, NOT RUN:** Daniel writes his next five briefs from the app's angles. Success: three or more are approved without coming back for their rationale. Failure: one or none. Two: run five more. On failure, ask Maya what she accepts before changing the rule.
- **Test 2, NOT RUN:** a person checks 20 ads, picked in advance from the run of 27 November, against the model's angles. Success: 18 or more agree. Failure: 15 or fewer; the rule then judges each ad on its own.

## What remains unproven?

- **Observed:** the brief's sample gives one angle (`ad-117`, 78 days) and seven ids left out with reasons, and the proof passes on a fresh clone with no keys. Live runs are on record since 27 November, some started by the schedule, at about four cents each. The source returns a different 100 of Lovable's ads each time; that made two runs report old angles as new, fixed on 27 November.
- **Assumed:** Maya accepts the rationale. Approved ads bring trial starts (my reasoning). A page refreshed by a scheduled run suits Daniel. Google's library is useful to him although he browses LinkedIn. Three angles per competitor per run is the right amount. The model groups ads well enough: checked by eye, not measured.
- **Manual work:** Daniel writes the brief, adds the expected CPA, and still checks LinkedIn by hand.
- **Checking effort:** per angle, open the ad at its source and confirm the words read from it and that the angle's ads make the same promise. Not timed.
- **Operational limit:** about 100 ads per run out of more than 1,000 for Lovable, so an angle can be missed for several runs or look younger than it is.
- **Not measured:** adoption, approvals, time saved.

## Decided where nothing was given

- **First check of a competitor:** its three longest-running angles are sent; the others already past eight weeks are listed as known.
- **v0:** no ads under its own addresses, so it is reported as not covered, never guessed from its parent company.
- **An ad that stopped before the input week** is left out: Daniel said "has been running".
- **The sample:** taken from the brief page. Its download link did not open, so the file behind it was never compared.
