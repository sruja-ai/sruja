# Evaluation with real systems

Status: E.1 and E.2 have run — twenty real systems drawn, three passes of fixes recorded in
[the evaluation folder](../evaluation/SUMMARY.md). E.3, the testing by engineers who did not build
it, has not run. Run the loop as the tool grows, and whenever a story in `07-linked-diagrams.md` is finished.

## Purpose

Find out, by drawing real systems, whether the tool is quick to use, whether its questions are useful, and whether its presentations make sense to someone who did not build the system. The tool is judged by what happens when people use it, not by its own tests.

## Systems to draw

Draw each as a saved example diagram. Reuse what already exists: the order example and the data lake sample.

1. GCP data lake (context and platform levels linked)
2. E-commerce checkout and orders
3. Ride-hailing (dispatch, location, payments)
4. Healthcare appointment booking (uses the healthcare pack)
5. Order saga with compensation steps
6. Video streaming (upload, transcode, deliver)
7. Multi-tenant SaaS
8. ML platform (features, training, serving)
9. Legacy batch ETL
10. Notification fan-out
11. A stress workspace of 120 or more blocks across linked diagrams

## What to record for each

| Measure | How |
| --- | --- |
| Time to draw | Minutes from empty to a diagram you would show |
| Missing blocks | Blocks you needed and the palette lacked |
| Questions asked | Count, and how many were useful, noise, or wrong |
| Questions missing | Review questions a person would ask that no rule did |
| Flow | Could you record and present a flow in under five minutes |
| Dive | Whether going into a diagram that a block opens made a big diagram easier to present |
| Rough edges | Overlaps, jumps, unreadable labels, slow moments |

Write one short report per system in `docs/evaluation/<system>.md`: what was drawn, the table above filled in, a screenshot at presentation size, and a list of fixes. Keep `docs/evaluation/SUMMARY.md` as a table across all systems.

## Outputs

- `examples/` holds each system as a diagram file, and a test loads every one and checks it parses, validates and evaluates without errors. This runs in `npm run check` and in CI.
- `docs/evaluation/` holds the reports and the summary.

## The loop

1. Draw a system. 2. Note every stumble as it happens. 3. Fix the most common stumbles in the tool or in a pack. 4. Redraw the same system and compare. Stop a system when a redraw has no new stumbles worth fixing. Do not tune a rule to one example; a rule change must make sense for at least two systems.

## Honesty rules

- Report what happened, including systems the tool handled badly.
- Rule noise counts against the rule. Do not hide it by raising the bar after the fact.
- Findings are guidance only. Reports never say a system is compliant, passes, or fails.
- A report written by the builder says so. A person who did not build the tool should draw at least two systems and fill in the observation sheet below.

## Stories

### E.1 Draw and report
Given the list above, when each system is drawn, then each has a diagram file in `examples/`, a report, and a row in the summary.

### E.2 Fix what the drawing shows
Given the reports, when the most common stumbles are fixed, then the affected systems are redrawn and the summary shows the change.

### E.3 Someone else draws
Given a person who did not build the tool, when they draw two systems from a one-line brief each, then their sheet is added to the reports and its findings are triaged.

## Human observation sheet

Name and role. System drawn. Minutes to first diagram worth showing. Where did you stop and look for something. What did you expect to be there. Which question helped. Which was noise. Would you show this to your team. What would you change first.
