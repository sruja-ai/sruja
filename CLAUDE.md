# Working rules for this repository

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
