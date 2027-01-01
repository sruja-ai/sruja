# Can a new engineer explain a useful risk in two minutes?

**External result pending.** No participant observations were collected in this rehearsal.
The [early sketch trial](https://github.com/sruja-ai/sruja/issues/1148) measures an
explanation on the engineer's own design. Keep it separate from [longer sessions and
imports](outside-testing.md), prepared examples and scripted browser runs.

## Run the trial

The maintainer invites five consenting outside engineers who each have an unresolved
design choice. Use sanitized names and a fresh editor. Keep raw notes and diagrams private.
Record the build, available features, device and browser. Before opening Sruja ask how
their last design began. Give only this task.

> Sketch a real unresolved design choice in three to five blocks. Show me anything you
> think could go wrong and explain why it matters.

Start at opening. Give no hints or time warnings. Stop when they point to a finding
on their sketch and explain a consequence in their own words. Keep timing past 120 seconds.
A warning read aloud is insufficient. Note when a request for help occurs and any help given.
No explanation is a miss. Missing timing is unknown. Preserve late and assisted results.

After timing, ask what else they considered and what would change their mind. Observe
whether they change their drawing or record a rejected option and why. Separate spontaneous
actions from prompted ones. A facilitator note or a plan to investigate is not a design change.
Have them expand a block and return. Ask which values were assumed and where they would
check them. Revisit one assumption when new evidence arrives and see whether they can find
the affected decision or question.

### Private observation sheet

Copy the following into private notes for each participant. Leave identifying details out.

| Observation | Record |
| --- | --- |
| Session | Anonymous number, build, features, browser, viewport, how the design began |
| Timed result | Own sketch, finding and consequence, elapsed seconds, unaided yes/no/unknown |
| Friction | First hesitation, help requested/given, distraction, failure, context lost on return |
| Decision | Action and rationale, who recorded it, spontaneous or prompted |
| Evidence | Default or supplied value, source found, remaining unknowns, effect of new evidence |

For the [first three findings study](https://github.com/sruja-ai/sruja/issues/1219),
silently capture the initial **Start here** order before answers or dismissals. Note diagram
or system scope and any filter. Do not substitute Overview order. After timing ask which,
if any, influenced the decision. Compare with the full list. Ask what was missed or buried
and whether they could find supporting evidence and every blocker.

| Rank | Rule or not shown | Changed decision, useful check, duplicate, irrelevant, unclear, none or unknown | Evidence found |
| --- | --- | --- | --- |
| 1 | | | |
| 2 | | | |
| 3 | | | |

Report anonymized counts with denominators by build, rank and rule. Separate absent ranks
and unknown results. Report timing summaries without publishing individual notes. The proposed
targets are **4 of 5** unaided explanations within 120 seconds and **3 of 5** personally
changing a design or recording a rejected alternative with reasons. If either falls short,
identify the observed obstacle and retest that step before expanding scope.

## Scripted rehearsal

Run `npm run smoke:first-review` with local Playwright Chromium installed. It builds the editor
and starts each route in a fresh browser context. These timings measure preselected UI actions
from navigation, including scrolling. They exclude discovery, thought and explanation.

One local run of the editor at `00525161` produced these cumulative times in seconds.

| Route | Viewport | Question | Consequence | Default | Suggested action |
| --- | --- | ---: | ---: | ---: | ---: |
| Blank sketch | 1440 × 900 | 0.98 | 1.08 | 1.11 | 1.15 |
| Blank sketch | 390 × 844 | 1.73 | 1.85 | 1.88 | 1.92 |

The sketch connected Checkout → Orders → Ledger. Review identified Orders. On the phone,
drawing required **More → Edit diagram**. Both layouts required **Why this question**.

| Prepared Sruja example | Overview prompt | Explanation, default and suggestion reached | Returned from properties |
| --- | ---: | ---: | ---: |
| 1440 × 900 | 0.99 | 1.32 | 1.41 |
| 390 × 844 | 0.94 | 1.32 | 1.45 |
| 320 × 640 | 0.93 | 1.34 | 1.49 |

On both phones **Review now** focused the block. Reopening the review and scrolling
were needed to see the default. The drawing stayed unchanged. The first three diagram
advisories concerned Share service instance loss, Team versions primary failure and
Shared copies storage loss. Their usefulness to outside engineers remains unknown.

### What the example supports

If the only serving instance fails, callers can see errors during replacement.
[Share service](../../architecture/system.json) has inferred provenance and no supplied
instance count. One instance is a model default. The [deployment workflow](../../.github/workflows/deploy-share.yml)
requests a minimum of zero and maximum of five. Neither source establishes the live count
or availability. Check the required recovery time, actual scaling settings and observed
failure behavior before deciding whether to keep two instances ready.

### Visual friction to retest

At the rehearsal build, the Coding agent → Share service label measured 378 CSS
pixels wide at 65% zoom and crossed Command line, Web app and Local link. Uploads also
overlapped Ask, draft or revise. The [router](../../src/canvas/routing.ts) now tries
narrower lines when a steep connection has no clear space. A desktop recheck at
1440 × 900 found both labels clear of the blocks and each other. A long label may end
with an ellipsis. Hover over it for the full text or inspect the connection's properties.

Check whether engineers can trace these connections at normal zoom and whether they
mistake the default instance count for an observed value.
