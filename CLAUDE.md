# Working rules for this repository

[Use one worktree per agent](AGENTS.md#use-one-worktree-per-agent) before starting work, including solo changes and reviews. Keep the root checkout clean on `main`.

## What we are building

Sruja lets a team draw, review and maintain its software architecture together.

- **Everyone can follow it.** One diagram serves engineers, product managers, researchers, clinicians,
  field staff and ethics reviewers. If a non-engineer cannot follow a screen, it is not finished.
- **Professional, clean and easy.** A new user gets a useful result in about two minutes.
- **Diagrams last.** From `1.0.0` onward, a change never breaks or loses a diagram saved by an earlier
  stable release. Before then, breaks need documentation and a recovery path, and edits are never
  lost silently.
- **Sruja owns the logic.** Comparison, comments, review and access rules belong to Sruja.
  Storage only keeps the data, so it can be replaced.
- **Only what is needed.** Reuse before adding. Leave out unused code, filler text and
  features nobody has asked for.
- **The backend works when things go wrong.** Test failures, lost access and two people
  changing the same thing in sharing and saving code.

## What to validate next

**Can a new user bring their architecture to Sruja and discover a useful risk within two minutes?**
Start the clock when they open Sruja. Stop when they can point to a finding on their own diagram
and explain why it matters. Opening the sample or displaying a warning alone does not count.

Use this split for the first two-week [outside testing](docs/evaluation/outside-testing.md) cycle.
Review the results with the owner at the end of the cycle before choosing the next priorities.

- **50%** on observing new users and improving import, drawing and the first review.
- **25%** on reliability, security and protecting saved work.
- **15%** on problems users demonstrate, including unclear findings and difficulty sharing a review.
- **10%** on tooling where we can measure time saved or repeated failures prevented.

Aim for 10 external engineers, starting with five. Target 80% completing a review unaided,
70% reporting a useful insight and 40% returning within a week. Record actual times and counts
with denominators. Count return visits only when a week has elapsed and follow-up is available.
Report missing evidence as unknown. Agent walkthroughs do not count as outside testing.
Keep observations private and share only anonymized patterns. The owner handles invitations.

## How we work

1. **Pick** from the [Sruja board](https://github.com/orgs/sruja-ai/projects/1/views/1?system_template=kanban).
   Follow the [GitHub project workflow](AGENTS.md#keep-the-github-board-current) and choose the
   highest priority item consistent with the user's assignment. Address confirmed
   security risks, lost work and broken core flows immediately. Otherwise start with the first
   review, then clarity and sharing. Batch minor fixes weekly. Defer portfolio, governance,
   capacity and automation expansions until there is evidence of demand or measurable savings.
   Name the user problem and how you will tell whether the change helped.
   During the [Sruja pilot](docs/evaluation/sruja-on-sruja.md), consult the model before changing
   system boundaries, access, persistence or cross-component flows. Keep findings advisory.
   Include the architecture evaluation in the PR or handoff.
2. **Build** on a branch from main. Follow the [assignment limits](AGENTS.md#plan-the-work).
   Add tests for logic that would be hard to notice breaking.
3. **Verify** with the [checks for the change](CONTRIBUTING.md#choose-local-checks-by-risk).
   Try UI changes in a real browser at desktop and phone widths. Report what changed for the user.
4. **Merge** when required CI is green and any review or maintainer hold is cleared.
5. **Check main.** Browser tests run after the merge, and sruja.ai is only updated when they pass.
   If main is red, fix it or revert before merging anything else.

Read [who to ask for a second opinion or review](AGENTS.md#who-to-ask) before assigning work.

**Review only risky changes:** who can open or change something, saved data, deletion and deployment.
Use one independent reviewer. Fix serious findings and ask the same reviewer to recheck those fixes.
Record lesser findings and follow the merge rules above.

**Protect user work.** Before the [first stable release](docs/RELEASING.md) (`1.0.0`), we may change
file formats and size limits without a migration. Document each breaking change in
[docs/diagram-file.md](docs/diagram-file.md) and the release notes, and offer a recovery path: at
minimum keep the original file untouched and explain how to recover or convert it. Never silently
discard edits or overwrite a file the app cannot read in full (a file refused as invalid, in an
unsupported format version, or over a size limit, or one opened with content left out or warnings).
Diagrams saved before `1.0.0` follow this pre-stable rule. From `1.0.0` onward, keep every diagram
saved by an earlier stable release readable. The [released examples](docs/RELEASING.md#preserve-the-released-examples)
stay frozen and readable losslessly in every later release.

**Ask a maintainer** before a release, spending money or using new credentials, changing production,
DNS or repository settings, or deleting data or work that cannot be recovered. Decide the rest yourself.

This repository is public. Keep company systems, people's names, private diagrams and raw
feedback out of code, issues, PRs and commits.

Follow the [worktree handoff and cleanup rules](AGENTS.md#finish-the-work) after verification.
[Testing tips](docs/testing-tips.md) lists known browser and CI problems.

**Keep the root checkout clean.** It stays on `main` with no edits, including when only one agent is
working or a coordinator is combining branches. Start every change in its own worktree, following the
[worktree setup rules](AGENTS.md#use-one-worktree-per-agent). Clean up worktrees under the
[cleanup rules](AGENTS.md#finish-the-work) after the merge and verification. If the root already has
uncommitted changes or another branch is checked out, leave it alone and identify its owner; never
switch, clean, stash or reset it.

## Code style

### Naming
- Names must make sense out of context and be easy to search for. Prefer
  `markShareRevoked` over `mark`, `removeDiagram` over `without`,
  `shareRefusalReason` over `whyNot`, `encryptShare` over `seal`.
- Name constants for what they hold: `WEBHOOK_URL_INVALID_MSG`, not `NOT_A_WEBHOOKS`.
- Don't rename imports to a different concept (`isBag as isRecord`). Pick one name
  and rename it at the source.

### Comments
- Use normal engineering vocabulary: function, state, request, cache, parent/child,
  invalid, returns, throws. Don't avoid technical terms to sound "plain".
- A doc comment says what the function returns and when it fails, in one or two
  direct sentences. Example:
  BAD:  "What came of making a link."
  GOOD: "Result of creating a share link: the URL and its expiry, or the refusal reason."
- Comment the *why* (a constraint, a gotcha, a non-obvious decision), not a retelling
  of the code.
- Don't comment every field of an obvious type.

### File size and structure
- Keep files under about 400 lines. Split before you grow one past that.
- React component files export only components. Async service calls and pure
  helpers go in a sibling `.ts` file (oxlint `only-export-components` enforces this).
- A zustand store owns one concern. Don't add unrelated actions to an existing store.

### Commits
- Conventional-commit style that states the change concretely:
  `fix(map): keep tree expandable when compact mode is on`.
  Not: "the map's narrow ask unlocks the tree even when compact is kept".

### Before finishing any task
- For code changes, run the affected tests and `npm run lint`. Run `npm run check` for shared or saved-data changes.
- Don't add `any`, `@ts-ignore`, lint-disable comments or `console.log`.

### AI-session artifacts stay out of git
- `docs/superpowers/` (plans, reviews, specs and screenshots from working sessions)
  is kept on disk but not tracked: never `git add` it, and put new working-session
  artifacts there rather than anywhere tracked.
