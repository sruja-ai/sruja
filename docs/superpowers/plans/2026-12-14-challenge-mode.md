# Challenge Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add challenges: small starting diagrams with goals checked live against the rules, so a learner improves a design until its questions stop, then reads why.

**Architecture:** A challenge is plain data in `src/challenges/` (no React). Goals are pure functions over a model and its packs, reusing the rule engine and the rule conditions. A diagram names its challenge in a new optional model key, `challenge`, so saving, sharing and download need no change. The UI adds a **Challenges** page to the More sheet (beside Examples) and a **Challenge** tab in the right-hand panel; which challenges have been cleared is kept with the other preferences.

**Tech Stack:** React 19, zustand 5, TypeScript 7, Vitest 5, oxlint. No new dependencies.

**Spec:** `docs/spec/17-challenges.md`. Also read `docs/spec/README.md` (working agreements) and `CONTRIBUTING.md`.

## Global Constraints

- Never use the words compliant, pass, passes, passed, fail, fails, failed or failure in any source file outside `src/packs/core/` and `src/rules/`. `src/wording.test.ts` enforces this, and it covers challenge copy. Use **cleared**, **Done** and **Not yet**.
- Keep model, rule and challenge code free of React imports (`src/challenges/*.ts` except components).
- No new dependency.
- Every form field has an `id` or a `name` (`src/source.test.ts`).
- Challenges are drawn with core alone: `packs: [{ id: 'core', version: core.version }]`.
- `npm run check` (lint, type-check, tests, build) is green after every task.
- Commit messages follow the repository's style: `feat: …` / `fix: …` / `docs: …`, one sentence in plain words.

## Review Focus

1. **Putting a question aside does not count as answering it.** A model with the goal's finding in `dismissed` must show that goal as Not yet. Pinned in Task 1.
2. **Deleting what the challenge is about does not clear it.** Removing every block makes every Quiet goal Done, but the Has goals must then be Not yet. Each level's test deletes everything and checks the level is not cleared. Pinned in Task 2.
3. **Opening a challenge never overwrites the open diagram.** It goes through `openExample`'s rule: in place only of an empty, unnamed diagram. Pinned in Task 4.
4. **An unknown `challenge` id is harmless.** A file naming `"challenge": "from-the-future"` opens with no Challenge tab, no error, and the key kept in the model. Pinned in Tasks 3 and 5.
5. **Bad kept preferences don't break startup.** `cleared` read from storage as a non-array or holding non-strings becomes `[]` or is filtered. Pinned in Task 3.

---

### Task 1: Challenge types and goal checking

**Files:**
- Create: `src/challenges/types.ts`
- Create: `src/challenges/goals.ts`
- Test: `src/challenges/goals.test.ts`
- Modify: `src/rules/engine.ts` (export one helper)

**Interfaces:**
- Consumes: `runRules(model, packs, { includeDismissed })`, `Condition` and `test` from `src/rules/conditions.ts`, `isKindOf` from `src/packs/resolve.ts`.
- Produces:
  ```ts
  // src/challenges/types.ts
  export type Goal =
    | { kind: 'quiet'; label: string; ruleId: string }
    | { kind: 'hasBlock'; label: string; type: string; atLeast?: number; when?: Condition }
    | { kind: 'hasConnection'; label: string; from: string; to: string; when?: Condition }
  export type Challenge = {
    id: string; name: string; brief: string; learn: readonly string[]
    goals: readonly Goal[]; hints: readonly string[]; debrief: string
    start: () => Model
  }
  export type GoalState = { goal: Goal; met: boolean }
  // src/challenges/goals.ts
  export function checkGoals(challenge: Challenge, model: Model, packs: readonly PackManifest[]): GoalState[]
  export function allMet(states: readonly GoalState[]): boolean
  // src/rules/engine.ts
  export function matchingTargets(model: Model, packs: readonly PackManifest[], appliesTo: readonly string[], when?: Condition): Target[]
  ```

- [ ] **Step 1: Write the failing tests** in `src/challenges/goals.test.ts`, building models with `model`, `node` and `edge` from `src/testing/fixtures.ts` and `core` from `src/packs/core/manifest.ts`:
  - `quiet goal is met when the rule asks nothing`: a `service` with `{ instances: 2 }` called by a `loadBalancer` → the `core-single-instance-service` goal is `met: true`; with `{ instances: 1 }` → `false`.
  - `a question put aside is not an answer`: the `instances: 1` model with `dismissed: ['core-single-instance-service:<service id>']` → `met: false`.
  - `hasBlock counts kinds and conditions`: two `cache` blocks, goal `{ type: 'cache', atLeast: 2 }` → true; `atLeast: 3` → false; `when: { prop: 'ttlSeconds', isSet: true }` with one cache given `ttlSeconds: 60` and `atLeast: 2` → false.
  - `hasConnection checks the block types at both ends`: `service → externalSystem` with `{ retries: 3 }` meets `{ from: 'service', to: 'externalSystem', when: { prop: 'retries', gte: 1 } }`; the same edge reversed, or with `retries: 0`, does not.
  - `a note is not a block`: a `note` node never counts towards `hasBlock { type: 'note' }` (the engine's shared context leaves notes out; the test proves `matchingTargets` keeps that).
  - `allMet` is true when every state is `met`, and false when any is not or when the list is empty.
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run src/challenges/goals.test.ts`. Expected: FAIL, the module cannot be found.
- [ ] **Step 3: Add `matchingTargets` to `src/rules/engine.ts`**: build the shared context with `sharedContext(model, packs)` plus a `raise` that is never used (`() => []`), then return `ruleTargets({ appliesTo } as ConditionRule, packs, context)` filtered by `when === undefined || test(when, target, context)`. Do not change `runRules`.
- [ ] **Step 4: Write `src/challenges/types.ts` and `checkGoals` / `allMet` in `src/challenges/goals.ts`.** `quiet`: run `runRules(model, packs, { includeDismissed: true })` once per call and look for any finding with that `ruleId`. `hasBlock`: `matchingTargets(model, packs, [goal.type], goal.when).length >= (goal.atLeast ?? 1)`. `hasConnection`: `matchingTargets(model, packs, ['edge'], goal.when)`, keeping edges whose `from` node `isKindOf(packs, node.type, goal.from)` and whose `to` node `isKindOf(…, goal.to)`.
- [ ] **Step 5: Run the tests.** Run: `npx vitest run src/challenges/goals.test.ts src/rules`. Expected: PASS.
- [ ] **Step 6: Commit.**
  ```bash
  git add src/challenges src/rules/engine.ts
  git commit -m "feat: a challenge's goals are checked against the rules, and a question put aside is not an answer"
  ```

### Task 2: The first five challenges

**Files:**
- Create: `src/challenges/levels.ts`
- Test: `src/challenges/levels.test.ts`
- Modify: `src/io/example.ts` (export `place`)

**Interfaces:**
- Consumes: `Challenge`, `checkGoals`, `allMet` (Task 1); `place(model, type, name, props, at, packs): [Model, string]` from `src/io/example.ts`; `emptyModel`, `nextId` from `src/model/defaults.ts`; `parseModel` from `src/model/validate.ts`.
- Produces:
  ```ts
  export const CHALLENGES: readonly Challenge[]   // in the order of the table in the spec
  export function challengeById(id: string | undefined): Challenge | undefined
  export function nextChallenge(id: string): Challenge | undefined
  ```

- [ ] **Step 1: Write the failing tests** in `src/challenges/levels.test.ts`:
  - `there are five, with unique ids, in the spec's order`: `CHALLENGES.map((c) => c.id)` equals `['one-of-everything', 'ten-times-the-reads', 'charged-twice', 'the-queue-that-stops', 'a-bad-night']`.
  - For each challenge (`describe.each`):
    - `its start is a valid diagram with core alone`: `await parseModel(challenge.start(), [core])` is `ok: true` with no warnings; `start().packs` equals `[{ id: 'core', version: core.version }]`; `start().challenge === challenge.id`.
    - `it starts not cleared`: `allMet(checkGoals(challenge, challenge.start(), [core]))` is false, and every `quiet` goal is not met at the start.
    - `it can be cleared`: a solution made by a function in the test file (one per id, changing only props and adding blocks and connections through plain object edits) makes `allMet` true. Solutions: `one-of-everything` sets the load balancer and service to `instances: 2` and the service→database `timeoutMs: 500`; `ten-times-the-reads` adds a `cache` with `{ instances: 2, ttlSeconds: 300 }` read by the service (`interaction: 'reads', timeoutMs: 100`); `charged-twice` sets the provider call to `timeoutMs: 2000, idempotent: true, circuitBreaker: true` and keeps `retries: 3`; `the-queue-that-stops` sets the queue to `{ consumers: 2, deadLetter: true }`; `a-bad-night` sets the database to `{ replicas: 2, backups: true }`.
    - `taking everything away does not clear it`: the start model with `nodes: [], edges: [], layout: {}` gives `allMet` false.
    - `its words are short`: the brief has at most 3 sentences; `learn` and `hints` have 1 to 3 items each; there are 2 or 3 Quiet goals and at least 1 Has goal.
  - `challengeById` returns `undefined` for `undefined` and for `'from-the-future'`; `nextChallenge('a-bad-night')` is `undefined`; `nextChallenge('one-of-everything')?.id` is `'ten-times-the-reads'`.
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run src/challenges/levels.test.ts`. Expected: FAIL, the module cannot be found.
- [ ] **Step 3: Export `place` from `src/io/example.ts`** (add `export`, no other change).
- [ ] **Step 4: Write `src/challenges/levels.ts`.** Each `start()` builds its model the way `exampleModel` does (with `place` and edges whose ids come from `nextId(model, 'e')`), sets `challenge: <id>`, and sets every connection's props explicitly. The starting diagrams and goals, from the spec's table:
  - `one-of-everything`: `loadBalancer` "Load balancer" `{ instances: 1 }` → `service` "Shop API" `{ instances: 1 }` → `database` "Shop DB" `{ replicas: 2, backups: true }` (`interaction: 'read-write', timeoutMs: null`). Goals: the three Quiet goals, plus Has a connection `loadBalancer → service` and `service → database`.
  - `ten-times-the-reads`: `service` "Catalogue API" `{ instances: 2 }` → `database` "Products DB" `{ replicas: 2, backups: true }` (`read-write, timeoutMs: 300`). Goals: the three Quiet goals, Has a block `cache`, Has a connection `service → cache`, Has a connection `service → database`.
  - `charged-twice`: `service` "Checkout" `{ instances: 2 }` → `externalSystem` "Payment provider" (`call: 'sync', retries: 3, timeoutMs: 0, idempotent: false, circuitBreaker: false`). Goals: the three Quiet goals, Has a connection `service → externalSystem` with `when: { prop: 'retries', gte: 1 }`.
  - `the-queue-that-stops`: `service` "Orders API" `{ instances: 2 }` → `queue` "Order events" `{ consumers: 1, deadLetter: false }` (`async, sends`) → `service` "Email worker" `{ instances: 2 }` (`async, takes`). Goals: the two Quiet goals, Has a connection `queue → service` with `when: { prop: 'interaction', eq: 'takes' }`.
  - `a-bad-night`: `service` "Accounts API" `{ instances: 2 }` → `database` "Accounts DB" `{ replicas: 1, backups: false }` (`interaction: 'writes', timeoutMs: 500`). Goals: the two Quiet goals, Has a connection `service → database`.

  Write the brief, `learn`, hints and debrief in the app's plain voice (read a few `why` lines in `src/packs/core/rules/` first). Each debrief says what the change costs as well as what it buys: for example, a second copy of a service costs money and needs the service to keep no state of its own. Each goal's `label` is a short statement of the end state, such as "The Shop API runs as more than one copy".
- [ ] **Step 5: Run the tests, including the wording test.** Run: `npx vitest run src/challenges src/wording.test.ts src/io`. Expected: PASS. If a solution does not clear its level, fix the starting diagram or the goals, not the solution. Each solution is the lesson.
- [ ] **Step 6: Commit.**
  ```bash
  git add src/challenges src/io/example.ts
  git commit -m "feat: five challenges, each drawn small, with goals, hints and a debrief"
  ```

### Task 3: A diagram names its challenge, and the browser remembers which are cleared

**Files:**
- Modify: `src/model/types.ts`, `src/io/storage.ts`, `src/state/ui.ts`, `src/state/prefs.ts`
- Test: `src/state/prefs.test.ts`, `src/model/validate.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `Model.challenge?: string`: the id of the challenge the diagram was opened from.
  - `Prefs.cleared?: string[]`.
  - `UiState.cleared: string[]` and `UiState.markCleared: (id: string) => boolean`, which returns true only when the id was not already there.

- [ ] **Step 1: Write the failing tests.**
  - In `src/model/validate.test.ts`: `keeps the challenge a diagram names, known or not`. `parseModel` of a model with `challenge: 'from-the-future'` is `ok` and its `model.challenge` is `'from-the-future'`.
  - In `src/state/prefs.test.ts`: `cleared` round-trips through `prefsOf` / `uiPrefsOf`; `uiPrefsOf({ cleared: 'oops' as never }).cleared` is `[]`; `uiPrefsOf({ cleared: ['a', 3, 'b'] as never }).cleared` is `['a', 'b']`; `markCleared('a')` returns true once and then false, and `cleared` holds `'a'` once.
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run src/state/prefs.test.ts src/model/validate.test.ts`. Expected: FAIL on `cleared` and `markCleared`. The validate test may already pass, because the schema allows extra top-level keys. Keep it as a guard.
- [ ] **Step 3: Add the fields.** Add `challenge?: string` to `Model`, `cleared?: string[]` to `Prefs`, and `cleared` and `markCleared` to `UiState` and its store (initial `[]`). Include `cleared` in `prefsOf` and `uiPrefsOf`, filtering to strings as the tests say. If `src/model/schema.ts` lists top-level properties, add `challenge: { type: 'string' }` there and run `npm run schema`.
- [ ] **Step 4: Run the tests.** Run: `npx vitest run src/state src/model`. Expected: PASS.
- [ ] **Step 5: Commit.**
  ```bash
  git add src/model src/io/storage.ts src/state
  git commit -m "feat: a diagram names the challenge it was opened from, and the browser remembers which were cleared"
  ```

### Task 4: Opening a challenge from the More sheet

**Files:**
- Create: `src/challenges/open.ts`, `src/panels/ChallengeList.tsx`
- Modify: `src/state/ui.ts` (`MorePage` gains `'challenges'`, `Tab` gains `'challenge'`), `src/state/examples.ts`, `src/panels/more.ts`, `src/panels/MoreMenu.tsx`
- Test: `src/challenges/open.test.ts`, `src/panels/more.test.ts`

**Interfaces:**
- Consumes: `CHALLENGES`, `challengeById` (Task 2); `Sample` and `openExample` from `src/state/examples.ts`; `openSample(sample, flow)` from `src/canvas/focus.ts`; `UiState.cleared` (Task 3).
- Produces:
  ```ts
  // src/challenges/open.ts
  export function challengeSample(challenge: Challenge): Sample   // packId 'core', packName 'Challenges', name = challenge.name, model = challenge.start()
  // src/panels/ChallengeList.tsx
  export function ChallengeList(props: { cleared: readonly string[]; onOpen: (challenge: Challenge) => void }): JSX.Element
  ```

- [ ] **Step 1: Write the failing tests.**
  - `src/challenges/open.test.ts`, using `createInitialState` / `createDiagramsState` as `src/panels/more.test.ts` does:
    - `opens in place of an empty, unnamed diagram`: `await openExample(challengeSample(CHALLENGES[0]))` returns `'in place'`, the diagram's `model.challenge` is `'one-of-everything'`, its name is `'One of everything'`, and `useUi.getState().tab` is `'challenge'`.
    - `opens beside a diagram that has something in it`: with one block in the open diagram it returns `'new'`, the diagram that was open still has that block (read it back with `useDiagrams.getState().open(<its id>)`), and the tab is `'challenge'`.
    - `an example still opens on the Review tab`: opening `examplesFor([core])[0]` leaves the tab at `'review'`.
  - `src/panels/more.test.ts`: update `holds everything that was taken off the top bar` so `'Challenges'` comes right after `'Examples'`, and add that `carryOut('challenges')` sets `morePage` to `'challenges'`.
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run src/challenges/open.test.ts src/panels/more.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Write `challengeSample`. Add the `'challenges'` row and action in `src/panels/more.ts` next to `'examples'`. In `MoreMenu.tsx`, add `challenges: 'Challenges'` to `PAGE_NAMES` and a page built like the Examples page: a back button, the title, one line ("Fix a small system until the review has nothing left to ask, then read why it matters."), and a `ChallengeList` whose `onOpen` calls `openSample(challengeSample(challenge), flow)` and then `setPage(null)`. `openSample` does not wait for the diagram to open, so choose the tab inside `openExample` in `src/state/examples.ts`. On both branches, after the diagram is open, call `setTab(sample.model.challenge ? 'challenge' : 'review')`. Add `'challenge'` to `Tab` in `src/state/ui.ts` in this task. Build `ChallengeList` like `SampleList`, with the same class names: number and name, the `learn` items joined with " · ", and "Cleared" after the name when the id is in `cleared`.
- [ ] **Step 4: Run the tests.** Run: `npx vitest run src/challenges src/panels`. Expected: PASS.
- [ ] **Step 5: Commit.**
  ```bash
  git add src/challenges src/panels src/state/ui.ts
  git commit -m "feat: the More sheet lists the challenges, and one opens as an example does"
  ```

### Task 5: The Challenge tab

**Files:**
- Create: `src/panels/ChallengePanel.tsx`
- Modify: `src/panels/Inspector.tsx`, `src/panels/panels.css`
- Test: `src/panels/ChallengePanel.test.tsx`

**Interfaces:**
- Consumes: `challengeById`, `nextChallenge` (Task 2); `checkGoals`, `allMet` (Task 1); `useDiagram` (`model`, `packs`); `useUi` (`cleared`, `markCleared`, `toast`, `setTab`); `openSample` / `challengeSample` (Task 4).
- Produces: `export function ChallengePanel(): JSX.Element | null`. Also `export function useChallengeProgress(): { challenge: Challenge; states: GoalState[] } | null`, which the Inspector uses for the tab and its badge.

- [ ] **Step 1: Write the failing tests** in `src/panels/ChallengePanel.test.tsx`. Mock `zustand` with `drawnOnce` and `@xyflow/react` as `src/panels/Findings.test.tsx` does, and draw with `renderToStaticMarkup`:
  - `shows the brief, and each goal as Not yet at the start`: the diagram is `CHALLENGES[0].start()`. The markup holds the brief, each goal's `label`, and "Not yet" three times or more, and does not hold "Challenge cleared".
  - `says Challenge cleared, with the debrief and the next challenge, when every goal is met`: the diagram is the solved model (export the solutions from `levels.test.ts` into `src/challenges/solutions.testing.ts` so both tests share them). The markup holds "Challenge cleared", the debrief and "Next: Ten times the reads".
  - `draws nothing for a challenge this version does not know`: `model.challenge = 'from-the-future'` gives `''`, and `Inspector`'s markup has no `tab-challenge`.
  - `the Inspector lists the Challenge tab first, with the goals left as its badge`: for `CHALLENGES[0].start()`, the first `role="tab"` in the Inspector's markup has id `tab-challenge`, and its badge is the number of goals not met.
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run src/panels/ChallengePanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `useChallengeProgress` memoizes `checkGoals` on `[model, packs]`.
  - `ChallengePanel` shows: the name as a heading; the brief; "You'll learn" with the `learn` items; a goals list (`<ul>`) with a lucide `CircleCheck` icon and "Done", or a `Circle` icon and "Not yet", beside each label; a "Show a hint" button that shows the next hint each time it is pressed (local `useState`, reset when the challenge changes); and when `allMet`, a block with "Challenge cleared", the debrief, and a "Next: <name>" button that opens the next challenge the way Task 4 does.
  - A `useEffect` on `allMet` calls `markCleared(id)` and, only when that returns true, `toast('success', 'Challenge cleared: <name>.')`.
  - In `Inspector.tsx`, put `{ id: 'challenge', label: 'Challenge', badge: <goals not met> }` first in `tabs` when `useChallengeProgress()` is not null, and draw `<ChallengePanel />` for that tab. If the tab is `'challenge'` and there is no challenge, draw `Findings`, as for `'review'`.
  - Add styles in `panels.css` using only the existing tokens in `src/styles/tokens.css`. `src/styles/tokens.test.ts` checks for raw colours.
- [ ] **Step 4: Run the whole suite.** Run: `npm run check`. Expected: lint, type-check, tests and build all green.
- [ ] **Step 5: Commit.**
  ```bash
  git add src/panels src/state/ui.ts src/challenges
  git commit -m "feat: a Challenge tab shows the goals as they are met, and says when the challenge is cleared"
  ```

### Task 6: Try it in the browser, and write it down

**Files:**
- Modify: `README.md` (a row in "Use it"), `docs/build-status.md` (a row), `docs/decisions.md` (a section "Challenges"), `docs/spec/README.md` (index row for `17-challenges.md`, marked built), `docs/diagram-file.md` (the optional top-level `challenge` key)

- [ ] **Step 1: Run the app** with `npm run dev` and work through all five challenges in a browser at 1440×900 and at 1024×768, in the light and projector themes. For each one: open it from More → Challenges, confirm the Challenge tab opens first, clear it by making the change in its solution through the inspector, and check that the toast shows once. Then undo once and check the goal shows Not yet, and that the challenge stays marked Cleared under More → Challenges. Reload the page and check that the tab and goals come back. Download the file, upload it again, and check that the tab comes back.
- [ ] **Step 2: Fix what the browser shows**, each fix with its own test and commit (`fix: …`).
- [ ] **Step 3: Write the docs.** In `docs/decisions.md`, record why goals are checked with questions put aside still counting, why Has goals exist, and why progress lives in preferences rather than in the diagram. In `docs/diagram-file.md`, document `challenge` as optional: a string naming the challenge the diagram was opened from, kept as it is when the version does not know it. Add one row to the README's "Use it" table: "Learn by fixing a design | More → Challenges. Change the diagram until every goal says Done, then read why it matters."
- [ ] **Step 4: Run the checks.** Run: `npm run check`. Expected: green.
- [ ] **Step 5: Commit.**
  ```bash
  git add README.md docs
  git commit -m "docs: challenges, how they are used and why they work as they do"
  ```
