# Team workflow

Use GitHub Issues as the sole tracker for ownership, status, dependencies and milestone decisions. Link pull requests and evidence from the relevant issue. Coordinate cross-team dependencies and merge order in [#389](https://github.com/sruja-ai/sruja/issues/389).

## Team boundaries

Assign a provider team a coherent area for the milestone. Its lead keeps related implementation and fixes together. A provider can cover several areas, each with its own base. Keep the team label stable when changing tools. The lead records any ownership transfer on the issue before a replacement starts. Do not fan the same implementation out to several providers.

| Team | Parent issue | Label | Responsibilities and shared boundaries |
| --- | --- | --- | --- |
| Editor | [#285](https://github.com/sruja-ai/sruja/issues/285) | `team: editor` | Canvas, Legend, normal zoom and diagram navigation. Agree on viewport changes with Playback. |
| Playback | [#392](https://github.com/sruja-ai/sruja/issues/392) | `team: playback` | Scenario controls, presentation camera and step visibility. Leave normal canvas fit to Editor. |
| Review | [#393](https://github.com/sruja-ai/sruja/issues/393) | `team: review` | Review UX, policy imports, rule semantics and extensions. Publish changes to shared evidence formats before implementation. |
| Workspace | [#236](https://github.com/sruja-ai/sruja/issues/236) | `team: workspace` | Sign-in, sharing, permissions and catalog. Coordinate changes to storage and identity with Distribution. |
| Integrations | [#303](https://github.com/sruja-ai/sruja/issues/303) | `team: integrations` | CLI, MCP, external links and change context. Agree on shared model fields with Review and Editor. |
| Distribution | [#286](https://github.com/sruja-ai/sruja/issues/286) | `team: distribution` | Offline packages, private hosting, upgrades and recovery. Coordinate build inputs with Delivery. |
| Adoption | [#394](https://github.com/sruja-ai/sruja/issues/394) | `team: adoption` | Onboarding, guides and participant evidence. Agree on shared review controls with Review. |
| Delivery | [#395](https://github.com/sruja-ai/sruja/issues/395) | `team: delivery` | CI, test infrastructure, release engineering and deployment workflows. Serialize edits to each workflow. |

Search open and closed issues first. Reuse an existing task or create a native GitHub sub-issue under the closest roadmap in the team tree. Use native blocked-by relationships to connect prerequisites. Each work item has one team label. Untriaged items stay queued without a status. Use only one status at a time.

| Status label | When to use it |
| --- | --- |
| `status: ready` | Scope and acceptance criteria are clear, and prerequisites are satisfied. |
| `status: in progress` | The owner has claimed the task or is addressing review feedback. |
| `status: in review` | The owner has handed off a PR head with evidence. |
| `status: blocked` | A dependency or decision prevents progress. Record what will unblock it in the issue. |

## Roles and handoffs

- **Planner** defines scope, dependencies and observable acceptance criteria on the task issue, then hands ready tasks to the team lead. Resolve changes to scope with the lead and record the decision on the issue.
- **Team lead** coordinates claims and shared files, maintains the team branch, and sequences task PRs. Agree on milestone scope with the planner on the team parent, then hand the reviewed milestone head and evidence to the integration/release lead.
- **Scoped writer** claims the task, edits within the agreed files, and records the PR, head SHA, checks and open questions on the task issue. Hand off to the UX and accessibility validator when the change affects user interaction, and to the independent reviewer.
- **UX and accessibility validator** exercises affected user flows in the browser and records results against acceptance criteria. Give the writer reproducible steps for any failure and pass the browser evidence to the reviewer.
- **Independent reviewer** checks the diff, scope, acceptance criteria and evidence at the named head SHA. Send findings to the writer and record a verdict for the reviewed SHA for the team lead or integration/release lead. The reviewer must be someone other than the author.
- **Integration/release lead** coordinates merge order in #389, verifies the milestone head and its approvals, then owns the merge to `main`, release verification and rollback.

## Prepare a leaf

Use the native **Feature** type for an outcome that needs several changes. Split it into native **Task** or **Bug** sub-issues. A writer reserves one independently verifiable leaf. Before applying `status: ready`, check that it has a parent, zero children, no open blockers, one team and at least one `surface:` label. Keep queued legacy issues without a status until triage.

A surface names behavior or a contract that can change across files. Reuse the same label (for example, `surface: viewport`) for all tasks changing that behavior. Include every affected surface. Ready items can overlap while they wait.

Use the issue forms or put `Touches:` and `Acceptance:` on separate lines in the body. In both the issue and claim, separate repository paths, directories or prefixes ending in `*` with commas. Each path must fit on one line and contain no whitespace. A space or line break alone cannot separate paths. Describe an observable result and how to verify it. Split work that requires another unfinished change or add a native blocked-by relationship and wait.

## Claim a task

1. Read the issue, dependencies, related claims and team base. Run `node scripts/audit-claims.mjs` from the checkout with authenticated GitHub CLI access. It reads paginated open issues and comments and exits nonzero on findings or API failure.
2. Post one plain-text comment using the format below. Copy the agreed scope and name the exact team base commit. Keep the ready label until the claim is visible, then replace it with in progress.
3. Before editing, reread the issue and comments, verify the base SHA is unchanged and rerun the audit. Verify that the audit completed and resolve findings affecting your leaf, files or surfaces with the team lead. Unrelated findings do not block work. The lead verifies disputed claims against team assignments before treating a comment as a reservation. The audit checks a snapshot and cannot lock issues. The earliest active comment wins on a leaf. Even writers sharing an account use distinct branches. Have the lead resolve duplicates and sequence shared files, directory prefixes and surfaces across teams.
4. Repeat these checks after any scope or base change. Pause if the issue, branch or competing claims changed. Agree on revised scope with the planner before releasing and reclaiming.

```text
Claimed by @koladilip
Team: delivery
Branch: task/401-claims
Base SHA: 2582d3a186e37d31475b4451f48d6dd6cbcd239c
Touches: docs/team-workflow.md, .github/ISSUE_TEMPLATE/, scripts/audit-claims*, .github/workflows/claims.yml
Acceptance: Validate forms, live read-only audit and synthetic conflicts, full project checks.
```

Keep the claim through active edits. On handoff, cancellation, blockage or loss of a duplicate claim, the claiming account posts the matching release as its own comment on that issue. Preserve earlier comments. For a transfer, record the last SHA, remaining work and incoming owner separately.

```text
Release: task/401-claims
```

If you omitted `Branch`, choose **Copy link** from the original claim comment’s menu. Use the digits after `#issuecomment-` in the link. From the same GitHub account, post a standalone comment on that issue such as `Release comment: 1234567890`. This releases only that earlier claim. Post the corrected claim in a new comment.

Move released work to review, ready or blocked as appropriate. In-progress work requires a claim. Reclaim before review fixes. The read-only **Audit claims** workflow checks issue and comment events, runs periodically to catch relationship changes and supports manual runs. Run `node --test scripts/audit-claims.test.mjs` offline to verify the rules.

## Branches and review

1. Use the active team base listed in #389, initially `team/<team>/wave-1`. Branch the task from the claimed base SHA and open its PR against the team branch only.
2. Test the combined heads early on a temporary branch. Combine the relevant team heads with current main in a disposable worktree and record the SHAs, results and any conflicts on the parent issue. Check the interactions even when Git merges cleanly. For example, verify normal zoom, Legend dismissal and presentation framing together. Resolve conflicts on the owning branch. Never deploy the rehearsal branch.
3. Refresh the team branch from `main` before milestone verification and after earlier milestones merge. Bring shared branches forward with merge commits and never force-push.
4. Run `npm run check`, `npm run lines` and `npm run budget` on the milestone head. Run the same checks on each task head before handoff. Record the commands, results and tested SHA with the issue.
5. For changes users can see or interact with, record browser and viewport, reproduction steps, and actual results. Cover the affected flows with relevant browser smoke runs and check keyboard access, focus visibility, accessible names and touch targets where applicable. Test mistakes, recovery and reload. Distinguish emulated touch from physical phones, and simulations from participant evidence. Keep private recordings and session material out of public issues.
6. Apply the [independent review rules](reviewer-rules.md) to task, milestone and release PRs. Record each reviewed base and head, verdict, findings and verification in the issue. Keep credentials, prompts, provider usage and local identifiers private.
7. Merge reviewed task PRs only into their team base. Link issues without automatic closure on task PRs. Leave integrated tasks in review until the milestone ships. Only independently reviewed milestone PRs, release automation PRs and reviewed recovery reverts may target `main`.

## Merge order

Independent teams can merge task PRs into **different team bases** in parallel. Each lead serializes merges to their own base. If the base changes, retest and review the next combined result before merging. Pause overlapping edits until both leads agree on who owns the shared contract.

Follow the [release conventions](RELEASING.md) for every PR. When squashing a milestone, preserve the highest release impact in the title and commit message. Mark breaking changes explicitly, use `feat` when shipping features and `fix` for fixes without features. Summarize each user-facing change and check the generated notes. A documentation-only batch uses `docs`. Retitle recovery PRs with `revert` as described in the release guide.

Only the integration lead grants a slot for **one merge to main at a time**, including release PRs. Record the candidate PR, reviewed base and head in [#389](https://github.com/sruja-ai/sruja/issues/389). Recheck that no previous slot is active. Hold the slot through main CI, applicable deployments, live checks and any release verification. Record success and release the slot in #389 before the next team proceeds. If a check fails, retain the slot through recovery.

## Release and rollback

Record milestone scope, the candidate SHA, the PR, evidence and rollback steps on the team parent. After merge, verify CI and deployment for the merged SHA and smoke-check the affected flows on the live site. For a tagged release, also verify the version, tag and GitHub Release against the [release guide](RELEASING.md). Record the outcome on the parent issue. Close each verified task and remove its active status. Keep incomplete work open with the remaining criteria. Retire clean worktrees and cut a fresh base from verified main for the next milestone.

If verification fails, pause later milestones in #389 and record the regression on the team parent. Coordinate recovery with the release owner. If reverting is appropriate, revert the offending merge through a reviewed PR, then verify CI, deployment and the affected flows again. Record the revert SHA and recovery result before resuming the merge order.
