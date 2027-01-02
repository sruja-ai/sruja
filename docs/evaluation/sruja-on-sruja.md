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
   bun run --silent cli questions architecture/system.json
   ```

2. Spend up to two minutes looking for one question that changes your plan.
   Check it against the implementation and a focused test. If the path is
   missing or the question adds nothing, record that and move on.
3. If the change alters a modeled boundary or flow, update the affected part
   of the same file and rerun the command. Leave unknowns unconfirmed. Avoid
   adding operational details or changing defaults just to quiet a warning.
4. At review, compare the model against the PR's merge base. Run this from
   the reviewed checkout with an up-to-date local reference to the base branch.

   ```sh
   base=$(git merge-base origin/main HEAD) &&
     bun run --silent cli diff --base "$base" architecture/system.json
   ```

   An unchanged drawing tells you only that the model stayed the same.
   Check the actual code path before concluding the architecture stayed the same.

## Read the CI report

Open the **Check** run summary on a PR. The advisory step reviews changes to
application, CLI and server source, the system model, package manifests and
locks, server infrastructure, Firebase configuration and the evaluation itself.
It skips changes limited to prose, styles or test files. This path filter is
deliberately broader than the ten-change pilot.

CI compares GitHub’s test merge with its first parent using the merged CLI
for both drawings. It lists current counts per diagram and up to ten questions
per change category. Question deltas cover matched diagrams. A rename appears
as a removal and addition in the model changes. A rule change can affect both sides equally. The report
cannot detect code drift by itself. If evaluation is unavailable, check the
step log and use the local commands above. The existing example gate is separate.

## Capture the architecture evaluation

The change owner includes this section in the PR description, updating it
after revisions. If someone else publishes the PR, supply it in the handoff.
The coordinator counts the final entry once per PR, even when nothing changed.
Keep a brief record of what the review added beyond the original plan.

```markdown
## Architecture evaluation

- Reviewed base and head commits, diagram and affected connection or flow
- Planned check and Sruja question or missing path
- Model changes and questions added, settled or still unverified
- Evidence from code or tests, decision and remaining uncertainty
- Outcome (changed decision, new test, duplicate, model gap or no help)
- Minutes spent reviewing and minutes spent maintaining the model
```

Use unknown for missing measurements. Keep private details out of the record.
These questions never block a merge or replace [required checks](../../CONTRIBUTING.md#choose-local-checks-by-risk)
or [independent review](../../CLAUDE.md#how-we-work).

## Architecture baseline on 28 December 2026

At `32f84f40`, the [system model](../../architecture/system.json) raised six
advisory questions and six grouped questions about evidence. The overview
asks about service availability, database failover, file recovery, timeouts,
read capacity and caller access. Only the timeout question was investigated
in this dry run. The other five remain open.

| Diagram | Advisory questions | Evidence questions | Unverified entries in JSON |
| --- | ---: | ---: | ---: |
| Overview (`home`) | 6 | 3 | 22 |
| Browser app (`browser`) | 0 | 1 | 11 |
| Share service (`sharing`) | 0 | 1 | 11 |
| Command line (`tools`) | 0 | 1 | 12 |
| **Total** | **6** | **6** | **56** |

Reproduce the table at that revision with the installed dependencies.

```sh
bun run --silent cli questions --json architecture/system.json
```

Count `questions` by `kind` and inspect the `blocking` array for each diagram.
All 56 entries have rule `core-unconfirmed-evidence` and outcome `unverified`.
The text report counts 58 individual findings. The [JSON formatter](../../src/io/reviewQuestions.ts)
groups repeated findings for the same key, including the overview's `team` and
`upload` targets. Neither count establishes a production defect. Compare the
same output format across revisions and record any changes to the rule packs.
This run used core 1.0.0 throughout and component-design 0.1.0 on the three
detail diagrams.

## Dry run on the Notices connection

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
