# Using Sruja to develop Sruja

From 28 December 2026 through 10 January 2027 UTC, try Sruja on the first ten
distinct changes to service boundaries, access, persistence or flows across
components. Count each PR once, including reviews that found nothing useful.
Skip styling, copy, local refactors and this pilot's setup. Stop after ten or
at the end of the window, whichever comes first.

## During a change

1. Before editing, jot down what you would check from the issue and code alone.
   Start a timer. Find the relevant path in [our model](../../architecture/system.json)
   and run this from the repository root after installing dependencies.

   ```sh
   npm run -s cli -- questions architecture/system.json
   ```

2. Spend up to two minutes looking for one question that changes your plan.
   Check it against the implementation and a focused test. If the path is
   missing or the question adds nothing, record that and move on.
3. If the change alters a modeled boundary or flow, update the affected part
   of the same file and rerun the command. Leave unknowns unconfirmed. Avoid
   adding operational details or changing defaults just to quiet a warning.
4. At review, compare the question with the original plan, tests and reviewer
   feedback. Include one line in the existing handoff. The change owner records
   it and the pilot coordinator counts it once. No separate report is needed.

```text
PR / revision | path | planned check | new decision or test, duplicate, gap or no help | evidence | review and model upkeep minutes separately
```

Use unknown for missing measurements. Keep private details out of the record.
These questions never block a merge or replace [required checks](../../CONTRIBUTING.md#choose-local-checks-by-risk)
or [independent review](../../CLAUDE.md#how-we-work).

## What the first dry run taught us

At `32f84f40`, the overview asked whether calls from Share service to Messages
could hang. The single Notices connection covers [email](../../server/src/mailer.ts),
[Slack](../../server/src/slackProvider.ts) and [Teams](../../server/src/teamsReviewTransport.ts).
The code requests a seven-second timeout for email and defaults to five seconds
for Slack and Teams. One value would misrepresent at least one path.
The [email test](../../server/src/signInNotice.test.ts) mocks delivery, so it
checks that the signal is passed, not whether a stalled SMTP call actually ends.
In a separate local check, the installed Nodemailer transport connected to a
loopback server that withheld its SMTP greeting. A 250 ms abort signal ended
the call with `EABORT` after 252 ms. This exercises the transport, not production
delivery. Count this as a model gap outside the ten prospective changes.

## Decide on 11 January

The pilot coordinator should report the sample size, how often a question added
a verified test or changed a decision, duplicate or misleading prompts, missing
paths and time spent reviewing and maintaining the model. Include skipped or
unmeasured cases separately. Keep the practice where it repeatedly helped,
narrow it if only one kind of change benefited, or stop if it added only work.
If the sample is too small, say so. This pilot cannot establish time or cost
savings. That needs the matched comparison in [issue #295](https://github.com/sruja-ai/sruja/issues/295).
