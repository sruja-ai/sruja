# Working on Sruja

Read [the repository workflow](CLAUDE.md#how-we-work) and [the checks for your change](CONTRIBUTING.md#choose-local-checks-by-risk). Follow the user's current assignments and any merge hold. These directions are for contributors working on this repository. They do not assign reviewers to a customer's architecture diagram.

## Who to ask

When the user has authorized delegation, the coordinator chooses one person or agent for each question. Check the issue, PR reviews and live Orca assignments first. If someone already owns the review, send new evidence to that reviewer.

| Need | First choice | What to ask for |
| --- | --- | --- |
| Independent PR review | Claude when another agent authored the change. If Claude authored it, use Codex or an independent GLM 5.4 session. | Review the exact base and head for access, saved data, deletion or deployment risks. Reproduce the most serious failure. |
| A second opinion on a specific technical decision | GLM 5.4 via OpenCode on Z.ai Coding Plan (`zai-coding-plan/glm-5.4`) | Give it the disputed assumption and ask for a counterexample or a test that distinguishes the options. |
| Browser behavior, reproduction or a bounded fix | Antigravity | Give it one workflow, viewport or failing test. Ask for before and after evidence. |
| Focused tests, fixture work, small edits or tracing callers | GLM 5.3 Flash via OpenCode (`zai-coding-plan/glm-5.3-flash`) | Name the allowed files and the focused check. Escalate a specific unresolved question if needed. |

ZCode is another option for GLM tasks when its provider is configured and the requested model is available. These are defaults. A reviewer must be independent of the work they review. If the first choice is unavailable, pick an available independent agent with the relevant skills. If none is available, report the missing review. A worker who wrote a fix can verify it, but the independent reviewer should assess any remaining risk.

## Coordinate before launching

1. Check the active Orca run with `orca orchestration worker-list`. Use `orca agent models` to check supported launch choices. Check current usage and reset times in Orca before allocating longer jobs. Model availability alone does not establish remaining quota.
2. Prefer Orca for dispatch and tracking. Reuse a worker for a related follow-up. Keep one GLM 5.4 task active at a time by default. Use Flash for parallel narrow tasks and Antigravity for substantial, separate work when it has headroom. Recheck usage before adding capacity. Never assume a previous reset time still applies.
3. Confirm the actual provider and model in the launch receipt or session. If a launcher cannot select the requested model, say so. When direct OpenCode use is authorized, check `opencode models` and specify the exact model with `opencode run --model`. Record the direct session in the coordinator's handoff so nobody starts a duplicate.
4. Give each writer a separate worktree and disjoint files. Keep reviewers read-only. Never stash, switch branches or reset another agent's checkout. Keep durable decisions on the issue or PR when posting is authorized. Keep credentials, private diagrams, account details and usage figures out of public updates.

## Ask for advice in Orca

When a second opinion is authorized and two distinct attempts leave the same question unresolved, ask once. Workers should ask their coordinator. The coordinator can use the Orca orchestration skill and the helper below. Choose one command for the task.

```sh
npm run ask -- --list
npm run ask -- 'Which test would distinguish a missing retry limit from an invalid one?' --dry-run
npm run ask -- opencode 'Which retry edge case is missing in cli/src/run.test.ts?'
npm run ask -- antigravity 'What could explain the focus loss after closing the dialog?'
```

Remove `--dry-run` to send the question. For a general question without a named agent, the helper skips the current chat's agent and tries Orca's default, then Claude, Codex, OpenCode and Antigravity in order. If Orca cannot identify the chat, name an agent. Use an explicit agent for the assignments above. Automatic selection cannot verify independence or the underlying model.

Use `--model <id>` with a named agent when the user requests a model listed by `--list`. The `opencode` shortcut selects `opencode2` when installed. This launcher uses OpenCode's own settings and currently cannot pin GLM at launch.

The helper asks for read-only advice in the current worktree. It does not enforce permissions. Include the observed result, expected result and what you ruled out. Follow the receipt's next step or end the turn and let Orca deliver the answer. A timeout does not justify a duplicate launch. To continue from the same coordinating chat, replace `DISPATCH_ID` with the ID from the receipt.

```sh
npm run ask -- --follow-up DISPATCH_ID 'The boundary test passed. What should I check next?'
```

Verify the advice with a focused check before changing code.

## Hand off a review

Include the PR or issue, base and head commits, one question, the relevant files, checks already run and the requested deliverable. For example, ask whether an ordinary reader can appear in the waiting list when only two people were asked to approve a version. Request a failing test or a reproducible sequence with expected and actual results.

The author fixes confirmed findings and reports the new commit and checks. Ask the same reviewer to recheck the affected behavior. A second opinion does not authorize a merge, release or production change. Follow the [maintainer approval rules](CLAUDE.md#how-we-work).
