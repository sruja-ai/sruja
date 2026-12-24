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
  changing the same thing.

## Every task

1. **Pick one.** Finish it before starting another.
2. **Plan it.** For a feature, post a short plan and the list of small PRs on the issue. The
   coordinator checks it, with a second agent's view when it is hard to undo or changes how
   people use Sruja. Bug fixes skip this step.
3. **Build small.** One PR does one thing. Stop at 300 changed lines outside tests. Going over
   400 needs a maintainer's yes for that PR.
4. **Test it.** For anything visible, use a real browser on desktop and phone. Test errors,
   reload, lost access and two people at once where they apply.
5. **Get it reviewed.** One full review, then one check of the fixes. The
   [review rules](docs/reviewer-rules.md) cover high-risk changes and what happens if a serious
   problem remains. The coordinator, never the writer, can record a small wording or styling
   change as CI-only, which needs no reviewer. Never review your own work.
6. **Merge and check.** Merge when you are allowed to, the review is clear, required CI is green
   on the exact commit and no thread is open. Then check main, and fix or revert it if it broke.

In the PR description, say in a few lines how steps 2 to 5 were done and what was not tested.

### Who decides

Agents make the everyday product, design and technical choices with the coordinator, and note
each one in a line on the issue or PR. Show maintainers finished work they can open and try.

Ask a maintainer before:

- deleting work or data that cannot be recovered, or changing saved data in a way existing
  diagrams would not survive
- taking over another active contributor's work
- publishing a release, or changing production, DNS or repository settings
- weakening security, privacy, access or required checks
- using new credentials or spending money
- skipping a required review or an acceptance criterion
- contacting people outside the project
- changing these rules

A general "do what is best" is not a yes to any of these.

This repository is public. Keep company systems, people's names, private diagrams and raw
feedback out of code, issues, PRs and commits.

## Guides

Implementation agents can start with the [one-task guide](docs/agent-start.md) for selection, ownership, verification and PR handoff. It also says [which rules apply](docs/agent-start.md#which-rules-apply) to maintainer-run agents and to everyone else.

These rules apply to every session that works in this repo. Where older documents in
`docs/` are written in a narrative voice, that voice is for the product's own words;
code, comments, commit messages and PRs follow the rules below, not the docs' style.

Use the [task workflow](docs/team-workflow.md) to claim scoped work and hand it off for review and integration.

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
- Choose [local checks by risk](CONTRIBUTING.md#choose-local-checks-by-risk). Required CI must pass before merge.
- Don't add `any`, `@ts-ignore`, lint-disable comments or `console.log`.

### AI-session artifacts stay out of git
- `docs/superpowers/` (plans, reviews, specs and screenshots from working sessions)
  is kept on disk but not tracked: never `git add` it, and put new working-session
  artifacts there rather than anywhere tracked.
