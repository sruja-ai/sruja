# Complete one Sruja task

Give an implementation agent one of these prompts. In the assigned-task prompt, replace 385 with your issue number.

- **Next available task** — Read `docs/agent-start.md` and complete one ready task through PR handoff.
- **Assigned task** — Read `docs/agent-start.md` and work only on issue #385 through PR handoff.

## Choose one task

Read the [working rules](../CLAUDE.md), [task workflow](team-workflow.md) and [task index](https://github.com/sruja-ai/sruja/issues/389). Use authenticated `gh` for GitHub and Git for pushes. Fetch current main and use a clean checkout without disturbing other contributors’ work.

If assigned an issue, go straight to its context. Otherwise run `npm run --silent task -- next` and choose the first eligible task you can verify. If none is available, report that and stop.

Run `npm run --silent task -- context NUMBER` with the chosen number. Read the parent, relevant discussion, dependencies, scope and acceptance criteria. Keep the full backlog out of the conversation. Both commands are read-only.

## Claim before editing

Follow the [claim procedure](team-workflow.md#claim-a-task). Check the live main SHA, claims, blockers and open PRs for overlapping files or surfaces. Post your claim with a unique branch, base SHA, exact paths and acceptance checks. Mark the issue in progress, reread it and rerun the audit. The earliest active claim wins.

If you lose a race, release only your own claim. For an assigned task, report the conflict and stop. For automatic selection, try the next eligible task.

## Implement and verify

Use one isolated branch from the claimed main SHA. Stay within scope, add focused tests and recheck ownership if scope or base changes. Run `npm run check`, `npm run lines` and `npm run budget`. Verify the actual workflow, including desktop, phone, keyboard, recovery and reload for visible changes. For tooling, check the command and confirm the shipped app is unchanged.

## Hand off

Push the branch and open one PR to main. Link the issue without automatic closure. Record the tested SHA, results, evidence and remaining risks on the issue. Release your claim and mark the issue in review.

The planner is the person or session coordinating the work. For a delegated task, return the issue and PR links, tested SHA and risks to the planner. It receives the handoff, starts the independent review, records the findings, verdict and both SHAs on the issue, and coordinates integration, deployment and closure.

When you work standalone, you coordinate your own task, but the review rules do not change. Start a fresh read-only reviewer session, never resume or fork your own writer session: give it the issue, acceptance criteria, base and head SHAs and public evidence, without your implementation conversation. Record its findings, verdict and both SHAs on the issue. Fix what it finds and get a fresh review from a different reviewer after any head or base change before the merge is coordinated in #389.

Both paths follow the [review rules](reviewer-rules.md). The reviewer inspects the exact change proposed for merge and returns findings; it never edits, merges or approves as a human. A writer never reviews or approves their own work, an agent verdict is not a GitHub approval, and a stale review or unresolved finding holds the merge. Never approve or merge your own PR: leave approval, merge, deployment and closure to the planner for delegated work, or to a maintainer for standalone work.

If blocked after claiming, record the blocker and next action on the issue, release your claim and update the status. Keep private evidence local. Use GitHub Issues as the only tracker.
