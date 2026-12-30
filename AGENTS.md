# Working on Sruja

Read [the repository workflow](CLAUDE.md#how-we-work) and [the checks for your change](CONTRIBUTING.md#choose-local-checks-by-risk). Follow the user's current assignments and any merge hold. These directions are for contributors working on this repository. They do not assign reviewers to a customer's architecture diagram.

## Communicate in English

All agents must communicate with users and each other in English only. Display all conversations in English, including progress updates, handoffs and final replies. Translate any non-English excerpts into English before displaying them.

## Plan the work

- Follow the [product priorities and validation targets](CLAUDE.md#what-to-validate-next). When choosing work, ask what prevents a new user from finding a useful risk in their own architecture within two minutes.
- For changes to system boundaries, access, persistence or cross-component flows, follow the [two-week Sruja pilot](docs/evaluation/sruja-on-sruja.md). Record the architecture evaluation in the PR or handoff. Skip routine edits.
- Use the [Sruja GitHub project](https://github.com/orgs/sruja-ai/projects/1/views/1?system_template=kanban) for planning and status. This replaces Todo Kanso for Sruja. Keep one owner, one implementation branch and one PR per issue.
- When delegation is authorized, one coordinator sets priorities, tracks integration and checks cleanup. Normally assign one builder to the main problem and a second to independent work. Limit the project to **three simultaneous implementation tasks**, including any implementation by the coordinator. Leave spare capacity unused when there is no clear priority. Bring in an independent reviewer on demand for risky changes.
- Track live assignments in Orca. Record the intended outcome, owner and verification plan at handoff. Keep durable decisions on the issue or PR when posting is authorized.

### Keep the GitHub board current

Read the project README for the current cycle and decision criteria. Use issue labels for P0–P3 priority, **Horizon** for sequencing and **Status** for execution. Check the board, issue comments, linked and open PRs, and live Orca assignments before starting. Send evidence to the existing owner when work is claimed.

```sh
gh project view 1 --owner sruja-ai --format json --jq .readme
gh project item-list 1 --owner sruja-ai --limit 500 --format json --jq '.items[] | [.content.number, .horizon, .status, .title] | @tsv'
gh project field-list 1 --owner sruja-ai --format json
```

1. Reuse the issue. For authorized new work, check whether the issue is already on the board before using `gh project item-add 1 --owner sruja-ai --url "$ISSUE_URL"`. Start in **Backlog**. Keep the outcome, acceptance check and dependencies on the issue.
2. Prefer **This cycle** over **Next** and **Later**, subject to urgent fixes and user assignments. For **Reconcile**, compare existing branches and merged changes with the acceptance checks first. For **Blocked**, record the dependency and who can clear it. Preserve active ownership.
3. Move actionable work to **Ready**, claimed work to **In progress** and verified work awaiting review to **In review**. Link the PR or evidence in the authorized handoff. Leave **Done** to the maintainer or existing automation.
4. For field changes, use `gh project item-edit` with the project, item, field and option IDs from the live project. Re-read the item to verify the change. If access fails, report the issue URL and pending update. Keep private research and session details off the board.

## Use one worktree per agent

Keep the root checkout on `main` and clean. Use it only for inspection and coordination. Every agent, including a solo contributor, reviewer or coordinator making changes, needs its own worktree. Never share a checkout with another agent.

- Before editing, run `git worktree list` and `git status -sb`. If you already have a dedicated worktree for this assignment, stay there. Otherwise wait until the assignment starts, then create one from the latest `origin/main` and run all file operations and checks there.
- In Orca, use `orca worktree create --name TOPIC --no-parent --json` and use the returned path. For a new worker use `--worktree new-child --name UNIQUE_NAME`. Outside Orca, use `git fetch origin main` and `git worktree add -b BRANCH ../sruja-TOPIC origin/main`. Replace placeholders with unique names.
- If setup fails, resolve it in the assigned worktree. Never fall back to editing the root. If the root is dirty or another branch is checked out, leave it alone and identify the owner. Never switch, clean, stash or reset another agent's checkout.
- Continue related work in the same agent's dedicated worktree. Use the same reviewer for follow-up checks.

## Finish the work

- At handoff, report the branch, commit, checks, observed result and any remaining blocker. Identify who owns the next step.
- Solo contributors remove their own worktrees. Dispatched workers report first and go idle. The coordinator removes their worktrees after the report and any requested rechecks. For implementation work, wait for merge and verification. For a read-only review, wait until the coordinator confirms the review is complete.
- Before removal, confirm no session or other checkout still needs the worktree. In the target worktree, run `git for-each-ref --contains HEAD --format='%(refname)' refs/heads refs/remotes`. Confirm that a listed branch will be kept and contains the commit, even for detached reviews. If output is empty or retention is uncertain, keep the worktree and flag it. Check `git status --short --ignored` for changes, untracked files and local evidence. Preserve anything needed before removal. Never force removal or discard unfinished work.
- The coordinator compares `git worktree list`, `orca orchestration worker-list` and open PRs at each handoff. Flag inactive checkouts with their owner and reason for keeping them. Aim for **5–8 live worktrees** including the root and reviewers, and zero completed worktrees awaiting cleanup. Above target, reconcile outstanding work before starting optional tasks. Never delay a required review or urgent fix to meet the target. A count alone never authorizes deletion.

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
3. Confirm the actual provider and model in the launch receipt or session. For [OpenCode in native Orca Chat](docs/opencode-in-orca.md), check `orca agent list` as well as the worker list. Record the workspace, Orca chat ID and OpenCode session ID in the private handoff. If the requested model cannot be verified, report the error and keep the task on hold.
4. Give writers disjoint files. Keep reviewers read-only. Never stash, switch branches or reset another agent's checkout. Keep durable decisions on the issue or PR when posting is authorized. Keep credentials, private diagrams, account details and usage figures out of public updates.

## Assign an issue to OpenCode

When delegation is authorized, run `command -v assign` in the coordinating Sruja worktree. If the local helper is installed, preview with `assign ISSUE flash --dry-run` (replace `ISSUE` with the number). Use `assign ISSUE flash` for a focused fix or `assign ISSUE 5.4 --review` for a read-only review. Choose one owner. Both open a native Orca chat in a linked child worktree.

See [OpenCode in Orca](docs/opencode-in-orca.md) for model IDs, instructions without the helper and how to resume a thread. Never pass `--model` to Orca's `opencode2` launcher. For an authorized direct terminal run, check `opencode models` and use `opencode run --model 'zai-coding-plan/glm-5.3-flash' 'TASK'` with the requested ID and brief in the assigned worktree.

## Ask for advice in Orca

When a second opinion is authorized and two distinct attempts leave the same question unresolved, ask once. Workers should ask their coordinator. The coordinator can use the Orca orchestration skill and the helper below. Choose one command for the task.

```sh
npm run ask -- --list
npm run ask -- 'Which test would distinguish a missing retry limit from an invalid one?' --dry-run
npm run ask -- opencode 'Which retry edge case is missing in cli/src/run.test.ts?'
npm run ask -- antigravity 'What could explain the focus loss after closing the dialog?'
```

Remove `--dry-run` to send the question. For a general question without a named agent, the helper skips the current chat's agent and tries Orca's default, then Claude, Codex, OpenCode and Antigravity in order. If Orca cannot identify the chat, name an agent. Use an explicit agent for the assignments above. Automatic selection cannot verify independence or the underlying model.

Use `--model <id>` with a named agent when the user requests a model listed by `--list`. The `opencode` shortcut selects `opencode2` when installed and uses OpenCode's own settings. For a specific GLM model, follow [Assign an issue to OpenCode](#assign-an-issue-to-opencode).

Each new question starts a worker in a fresh child worktree on the project’s default base. The worker cannot see your uncommitted edits in its checkout. Include the commit ID for a branch review or a small, sanitized excerpt for an uncommitted change. The prompt requests read-only advice. Worktrees separate files but do not enforce permissions.

Follow-ups require the original worker to be in a child worktree of the calling workspace. The helper blocks follow-ups to the root, the caller’s checkout or an unverified workspace. Include the observed result, expected result and what you ruled out. Follow the receipt's next step or end the turn and let Orca deliver the answer. A timeout does not justify a duplicate launch. To continue from the same coordinating chat, replace `DISPATCH_ID` with the ID from the receipt.

```sh
npm run ask -- --follow-up DISPATCH_ID 'The boundary test passed. What should I check next?'
```

Verify the advice with a focused check before changing code.

## Hand off a review

Include the PR or issue, base and head commits, one question, the relevant files, checks already run and the requested deliverable. For example, ask whether an ordinary reader can appear in the waiting list when only two people were asked to approve a version. Request a failing test or a reproducible sequence with expected and actual results.

The author fixes confirmed findings and reports the new commit and checks. Ask the same reviewer to recheck the affected behavior. A second opinion does not authorize a merge, release or production change. Follow the [maintainer approval rules](CLAUDE.md#how-we-work).
