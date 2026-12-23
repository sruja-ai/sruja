# Pick and ship a task

Maintainer-run agents follow their project rules where they differ from this page. See [which rules apply](agent-start.md#which-rules-apply).

Handle urgent incidents first. Before taking new work, finish merge-ready PRs when authorized or route them to the decision owner, then unblock existing PRs through approved reviews and fixes. Skip work waiting on external decisions.

Anyone can pick a [ready issue](https://github.com/sruja-ai/sruja/issues?q=is%3Aissue+is%3Aopen+label%3A%22status%3A+ready%22). With authenticated GitHub CLI access, run `npm run --silent task -- next` for up to three eligible tasks ranked by priority within each group. P0 and P1 come first. Routine tasks labeled only with CI or coordination surfaces that unblock nothing come last. All other tasks form the middle group. Ties favor tasks that unblock more issues, then lower issue numbers. It also excludes paths changed by open PRs. Run `npm run --silent task -- context 385` with your chosen number to read the issue, parent link, open blockers and active claims. Both commands are read-only. Check the discussion and follow the claim steps below before editing. For the full audit shortlist use `node scripts/audit-claims.mjs --ready`. Pick a task you can verify. Prefer urgent fixes and work that unblocks others.

Use GitHub Issues for ownership, decisions and evidence. Check [#389](https://github.com/sruja-ai/sruja/issues/389) for deployment coordination. Search open and closed issues before filing a new one. Use a single status at a time.

| Status label | When to use it |
| --- | --- |
| `status: ready` | Scope and acceptance criteria are clear, and prerequisites are satisfied. |
| `status: in progress` | The owner has claimed the task or is addressing review feedback. |
| `status: in review` | The owner has handed off a PR head with evidence. |
| `status: blocked` | A dependency or decision prevents progress. Record what will unblock it in the issue. |

## Coordinate a small queue

For the one-week trial in [#295](https://github.com/sruja-ai/sruja/issues/295), one planner
keeps three to five claimable product tasks prepared and coordinates at most two concurrent
writers on independent changes. Count existing contributors first. Keep a single writer
when changes interact. Agree on merge order in #389 before requesting final reviews.
Keep at most three agents active across the project: up to two writers and one reviewer.
The planner does not count. A required specialist review still happens and waits for a free slot.
Follow the [review rules](reviewer-rules.md): small, safe changes can be CI-only, other PRs get
one independent review, and high-risk changes also need a separate specialist.

When the shortlist is unexpectedly short, run `node scripts/audit-claims.mjs --explain`.
It reports one conflicting path or surface per reservation and possible stale reservations
among up to 100 merged PRs targeting main (including matches by task number for
unclaimed work in review). Forks are excluded. Check open PRs separately. A hint never releases a claim.
Verify the branch, owner, merged scope and any remaining work before acting.

Prefer exact files and narrow prefixes. If the scope is too broad, ask the owner to narrow
it on the issue and refresh the claim before parallel work starts. Keep shared surfaces
reserved while changes interact. Never edit someone else's claim to free a task.

## Prepare a leaf

Use the native **Feature** type for an outcome that needs several changes. Split it into native **Task** or **Bug** sub-issues. A writer reserves one independently verifiable leaf. Before applying `status: ready`, check that it has a parent, zero children, no open blockers and at least one `surface:` label. Keep queued legacy issues without a status until triage.

A surface names behavior or a contract that can change across files. Reuse the same label (for example, `surface: viewport`) for all tasks changing that behavior. Include every affected surface. Ready items can overlap while they wait.

Use the issue forms or put `Touches:` and `Acceptance:` on separate lines in the body. In both the issue and claim, separate repository paths, directories or prefixes ending in `*` with commas. Each path must fit on one line and contain no whitespace. A space or line break alone cannot separate paths. Describe an observable result and how to verify it. Split work that requires another unfinished change or add a native blocked-by relationship and wait.

## Claim a task

1. Read the issue, dependencies, related claims, open PRs and current main. Run `node scripts/audit-claims.mjs` from the checkout with authenticated GitHub CLI access. It reads paginated open issues and comments and exits nonzero on findings or API failure.
2. Post one plain-text comment using the format below. Copy the agreed scope and name the exact main commit. Keep the ready label until the claim is visible, then replace it with in progress.
3. Before editing, reread the issue and comments, verify the base SHA is unchanged and rerun the audit. Verify that the audit completed and resolve findings affecting your leaf, files or surfaces with the other contributors. Unrelated findings do not block work. The audit checks a snapshot and cannot lock issues. The earliest active comment wins on a leaf. Even writers sharing an account use distinct branches. Resolve duplicates on the issue and sequence shared files, directory prefixes and surfaces across tasks.
4. Repeat these checks after any scope or base change. Pause if the issue, branch or competing claims changed. Agree on revised scope on the issue before releasing and reclaiming.

```text
Claimed by @koladilip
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

## One task, one pull request

1. Branch from the claimed `main` commit in an isolated checkout. Keep one writer per scope. Coordinate shared interfaces and test interacting changes together before merging.
2. Choose [local checks by risk](../CONTRIBUTING.md#choose-local-checks-by-risk). Record the tested SHA and results on the issue. For visible changes, test desktop, phone, keyboard, visible focus, accessible names, touch targets, mistakes, recovery and reload. Distinguish touch emulation from physical devices and simulation from participant evidence.
3. Open one PR directly against `main`. One writer can group related wording, label and visual fixes into one PR. Claim and link every issue it covers. Keep behavior changes and high-risk work separate. Follow the [release conventions](RELEASING.md). Link the issue without automatic closure and mark it in review. Keep private evidence, credentials and local identifiers out of public records.
4. Follow the [risk-based review rules](reviewer-rules.md). The planner coordinates delegated work. For standalone work the contributor coordinates review. Wait for passing required CI and check the issue record and PR for existing reviews before assigning one independent reviewer and, for high-risk work, a separate specialist. A PR recorded as CI-only needs no reviewer. Record scope, evidence, verdicts and both SHAs on the issue.
   Batch fixes and request verification of the affected changes after retesting. When only main moved and nothing overlaps, record in one line why the clearance still applies. Reassess expanded or uncertain scope in full. After two rounds without clearance, block and escalate to a maintainer.
5. Coordinate one merge at a time in #389. Check the live base and head before merging. Verify main CI, publication, the affected workflows and any release before releasing the slot. Close verified issues with a link to the merged change and remove the status. Keep unmet criteria open.
   After a verified merge, check for leftover claims and have the claimant release the exact
   comment. When a follow-up prevents closure, move the original issue from review to blocked,
   link the prerequisite with a native blocked-by dependency and record the remaining check.
   This frees the merged scope without closing unfinished work.
6. If verification fails, hold the slot and record the failure and recovery plan. Use a reviewed revert if needed and verify the result before resuming.
