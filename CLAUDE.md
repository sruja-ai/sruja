# Working rules for this repository

## What we are building

Sruja lets a team draw, review and maintain its software architecture together.

- **Everyone can follow it.** One diagram serves engineers, product managers, researchers, clinicians,
  field staff and ethics reviewers. If a non-engineer cannot follow a screen, it is not finished.
- **Professional, clean and easy.** A new user gets a useful result in about two minutes.
- **Diagrams last.** A change never breaks or loses an existing diagram.
- **Sruja owns the logic.** Comparison, comments, review and access rules belong to Sruja.
  Storage only keeps the data, so it can be replaced.
- **Only what is needed.** Reuse before adding. Leave out unused code, filler text and
  features nobody has asked for.
- **The backend works when things go wrong.** Test failures, lost access and two people
  changing the same thing in sharing and saving code.

## How we work

Sruja has no outside users yet. Ship useful features, look at them in the browser, and fix what breaks.

1. **Pick** the most useful thing. Features come first. Fix a bug straight away only if it loses
   work, shows data to the wrong person or breaks a main flow. Batch the rest once a week.
2. **Build** it on a branch from main. One PR per feature or fix, whatever its size. Add tests for
   logic that would be hard to notice breaking.
3. **Try it** in a real browser, at desktop and phone width.
4. **Merge** when required CI is green and any review or maintainer hold is cleared.
5. **Check main.** Browser tests run after the merge, and sruja.ai is only updated when they pass.
   If main is red, fix it or revert before merging anything else.

Read [who to ask for a second opinion or review](AGENTS.md#who-to-ask) before assigning work.

**Review only risky changes:** who can open or change something, saved data, deletion and deployment.
One reviewer who did not write the change looks once. Fix serious findings, note the rest and merge.

**Old diagrams always open.** Never merge a change that loses or cannot read an existing diagram.
Anything else can change without a migration.

**Ask a maintainer** before a release, spending money or using new credentials, changing production,
DNS or repository settings, or deleting data or work that cannot be recovered. Decide the rest yourself.

This repository is public. Keep company systems, people's names, private diagrams and raw
feedback out of code, issues, PRs and commits.

When several agents work at once, one coordinator hands out the work. Use up to three workers, each
in its own worktree on different files, with at least two on features. Use Orca to coordinate live work and keep durable decisions on issues and PRs. [Testing tips](docs/testing-tips.md) lists the browser and CI problems already met.

**Keep the root checkout clean.** It stays on main with no edits, including when only one agent is
working or a coordinator is combining branches. Start every change with
`git worktree add ../sruja-<topic> -b <branch> origin/main`, and remove the worktree after the merge.
If the root already has uncommitted changes, find their owner before cleaning it.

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
- Run the affected tests and `npm run lint`. Run `npm run check` for shared or saved-data changes.
- Don't add `any`, `@ts-ignore`, lint-disable comments or `console.log`.

### AI-session artifacts stay out of git
- `docs/superpowers/` (plans, reviews, specs and screenshots from working sessions)
  is kept on disk but not tracked: never `git add` it, and put new working-session
  artifacts there rather than anywhere tracked.
