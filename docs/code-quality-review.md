# Code-quality review

A snapshot review of the codebase on 2026-12-17, at commit `98d9b0c` (one commit after
`3df28ec`). Line numbers are for `98d9b0c` and will drift; each item names the function or
construct as well, so it can still be found.

The aim is maintainability and freedom from "AI slop": verbose restating comments, duplicated
helpers, dead code, and functions that have grown past what one person can hold in their head.
The code is in good shape overall. This is a list of what to clean up next, not a rescue plan.

## Baseline at this commit

| Check | Result |
| --- | --- |
| `npm run lint` | Passes, with 7 warnings (see P1) |
| `npm run typecheck` | Passes |
| `npm test` | Passes: 2,702 tests in 224 files |
| `npm run build` | Passes (index and elkjs exceed 500 kB; elkjs is lazy-loaded) |
| `npm --prefix server run typecheck` | Passes when run by hand, but CI does not run it |

No `any`, `@ts-ignore`, lint-disable comment or `console.log` was found in non-test source.

## Status of the earlier Codex report at `98d9b0c`

An earlier report (written against `05490a3`) made a set of production-hardening
recommendations. Checked against `98d9b0c`:

| Recommendation | Status | Evidence |
| --- | --- | --- |
| App-level error boundary | **Still open** | `src/main.tsx` renders `<App />` directly; no `componentDidCatch`/`getDerivedStateFromError` anywhere. |
| Storage failures while navigation continues | **Mostly addressed already** | `show()` refuses to land when the write fails (`src/state/diagrams.ts:749`), and removals return early (`:611`). Save failures surface `NOT_KEPT` with a Download action (`src/state/saving.ts`). |
| Recovery action may point at a different diagram | **By design, not a defect** | "Download it" reads the diagram at press time on purpose (`src/state/saving.ts`, comment above the toast): the unsaved model is still on screen, so what is downloaded is what is not kept. |
| Cross-tab conflict protection | **Still open** | No `storage` listener, `BroadcastChannel` or `beforeunload` anywhere in `src/` or `server/src/`. Two tabs on one diagram silently last-writer-wins. |
| Brittle source-reading tests | **Partly valid** | 41 test files read source as raw text. Some are deliberate invariants (no verdict words, style tokens, vendored deployed samples, `trap.json`). The brittle ones are wiring assertions in `src/panels/*.test.tsx`. |
| Accessibility: `Dialog` focus trap | **Still open** | `src/panels/Dialog.tsx:83` traps only `button, select, input, [tabindex]`: it misses links and textareas, includes disabled controls and fails to wrap Shift+Tab from the card. |
| Lint warnings should fail CI | **Still open, and now more pressing** | `oxlint` runs without `--deny-warnings`, and there are warnings at this commit. |
| Server type checking in CI | **Still open** | The server CI job runs `npm test` only, though `server/package.json` defines `typecheck`. |
| Performance budgets | **Partly done** | `smoke:perf` already gates level-move and peek timings. |
| Oversized modules | **Still open, and growing** | See P2. |

## Findings

### P0: reliability and accessibility

1. **No error boundary.** `src/main.tsx` renders `App` directly. Add a root boundary with
   reload and download actions. Read the open model from the store outside the failed tree.
   **Test** by throwing during render after an unsaved edit. Verify that the fallback can
   download a file containing that edit before the user reloads.

   **Merged** in [PR #142](https://github.com/sruja-ai/sruja/pull/142) as `89729f3`.
   The recovery card offers a download of the live model and warns that reloading
   discards unsaved changes. Only Reload is available before a diagram opens.
   Run `npm run smoke:crash` to verify both actions against the same browser storage.

2. **Incomplete focus trap.** In `src/panels/Dialog.tsx:83`, `onKeyDown` misses links and
   textareas and counts disabled controls. Use the actual tab order, excluding hidden,
   inert, disabled and negative-tabindex controls. When there is no `data-first` target,
   focus starts on the card itself. Handle Shift+Tab there explicitly and keep focus on
   the card if there are no tab stops.
   **Test** in a browser with no `data-first` target. Shift+Tab from the card must reach
   the last tabbable element. Check wrapping in both directions with a link, a textarea
   and a disabled final button. Escape should restore focus to the opener.

   **Merged** in [PR #143](https://github.com/sruja-ai/sruja/pull/143) as `26edc6a`.
   Run `npm run smoke:dialog` to check wrapping, radio groups, tab order, disabled
   fieldsets, an empty tab order, Escape and the Delete system dialog. In WebKit a
   pointer click may leave the opener unfocused, so the test opens it by keyboard.

3. **Stale tabs can overwrite newer edits.** In `src/state/saving.ts`,
   `useSaving` schedules a 400 ms autosave and calls `saveOpen` on `pagehide`. A reload
   prompt alone can trigger the very overwrite it warns about. Navigation also calls
   `settled` in `src/state/diagrams.ts`, which flushes and writes the live model again.

   - Track the version of the diagram the tab loaded or last saved. Use `storage` events
     for early warning and check for changes or deletion before writing, even if the
     event has yet to arrive. Protect both `saveOpen` and `write`, including writes after
     asynchronous preparation.
   - On conflict, block stale saves and navigation, preserve the local model and offer
     download before reload. Keep the guard active through `pagehide`.
   - **Test** with two pages in one Playwright browser context. Open the same diagram,
     queue an edit in B, then save A before B's timer fires. Verify A survives B's timer,
     navigation attempt and reload, and B can export its edit before reloading. Repeat
     with A deleting the diagram. Also verify edits to separate diagrams both persist.

   **Merged** in [PR #141](https://github.com/sruja-ai/sruja/pull/141) as `d253205`.
   The guard compares the full model and cancels navigation if storage changes during
   pack loading. Run `npm run build && npm run smoke:crosstab`.
   The check and write are separate localStorage operations. Two simultaneous writers
   can still race between them.

### P1: correctness, rule violations, duplication

4. **Seven lint warnings at five locations at `98d9b0c`.** Reproduce on that commit with `npm run lint -- --deny-warnings`.

   | Location | Warning |
   | --- | --- |
   | `src/panels/Library.tsx:181` | `OnThisDevice` memo dependencies `listing` and `openId` |
   | `src/panels/LinkSettings.tsx:115` | Synchronous state update in an effect |
   | `src/panels/Toolbar.tsx:100` | Move `nameButtonLabel` to a sibling TypeScript module |
   | `src/panels/Toolbar.tsx:292` | Share status memo dependency `model` |
   | `src/panels/Toolbar.tsx:302` | Origin memo dependencies `model` and `sheetOpen` |

   [PR #144](https://github.com/sruja-ai/sruja/pull/144) clears all seven warnings.
   Library derives system labels from the saved diagrams. Toolbar refreshes share
   status after edits and sheet actions. Link settings initialize from the stored
   title and lifetime when a link opens.

5. **CI gaps.** [PR #144](https://github.com/sruja-ai/sruja/pull/144) makes warnings
   fail `npm run lint` and therefore `npm run check`. The server job runs
   `npm run typecheck` in `server/` after installation and before the emulator tests.
   Run `npm --prefix server run typecheck` from the repository root to check it locally.

6. **`isBag as isRecord` at the import.** `CLAUDE.md` names this exact pattern as wrong.
   Present in `src/io/storage.ts:2`, `src/io/policy.ts:1`, `src/io/importExport.ts:1`,
   `src/packs/validate.ts:1`, `src/state/teamLinks.ts:2`, `src/panels/shareFlows.ts:13`.
   Rename `isBag` to `isRecord` at its source in `src/model/guards.ts`, or keep `isBag`
   everywhere.

   Standardized in [PR #145](https://github.com/sruja-ai/sruja/pull/145): `isRecord` at the
   source, no import aliases, and the `Bag` type alias removed — `Record<string, unknown>`
   said directly.

7. **`aboutOf` written three times.** `src/io/policy.ts:136`, `src/io/compare.ts:22`,
   `src/io/designNotes.ts:23` (the last two are identical). Keep one in a shared module.

   Consolidated in [PR #157](https://github.com/sruja-ai/sruja/pull/157), closing
   [#147](https://github.com/sruja-ai/sruja/issues/147): the mapping from finding to name lives
   in `src/io/targetName.ts`; policy still says a repeated name once.

8. **`checkCondition` written twice.** `src/packs/validate.ts:182` and
   `src/io/policy.ts:165` (whose comment admits it is a copy). Export the one from
   `validate.ts` and reuse it.

   Consolidated in [PR #157](https://github.com/sruja-ai/sruja/pull/157), closing
   [#147](https://github.com/sruja-ai/sruja/issues/147): validate's `checkCondition` is
   exported; policy imports it, so two policy refusal wordings follow the pack format's ("must
   be an array").

9. **`packsOf` copied five times.** `src/panels/MapPanel.tsx:19`,
   `src/panels/SystemSwitcher.tsx:26`, `src/panels/MapRail.tsx:13`,
   `src/panels/Findings.tsx:289`, though `src/state/peek.ts:19` already exports the same
   function. Import it from one place.

   Consolidated in [PR #157](https://github.com/sruja-ai/sruja/pull/157), closing
   [#146](https://github.com/sruja-ai/sruja/issues/146): the four panel copies import it from
   `src/state/peek.ts`.

10. **The pluraliser is copied.** `src/io/startup.ts:275` and `src/state/diagrams.ts:1434`
    are identical, and variants exist in `src/panels/StatusBar.tsx`,
    `src/panels/Findings.tsx:713`, `src/panels/MapRail.tsx`, `src/panels/PeekCard.tsx`. One
    helper in a shared module.

    Consolidated in [PR #157](https://github.com/sruja-ai/sruja/pull/157), closing
    [#146](https://github.com/sruja-ai/sruja/issues/146): `plural` in `src/model/summary.ts`
    is exported; startup, diagrams, SystemSwitcher, Findings, MapRail and the selection heading
    say it through the one helper. StatusBar keeps its own count — it says an irregular plural,
    which `plural` does not. PeekCard's inline ternary stays with the other inline JSX.

11. **The "draft follows a value" pattern is written four times.** `src/panels/fields.tsx:16`
    (`useDraft`), `src/panels/LayersPanel.tsx:103`, `src/panels/FlowsPanel.tsx:209` and
    `:619`. Move `useDraft` into a sibling `.ts` module and use it in all four.

    Consolidated in [PR #157](https://github.com/sruja-ai/sruja/pull/157), closing
    [#146](https://github.com/sruja-ai/sruja/issues/146): `useDraft` lives in
    `src/panels/useDraft.ts`; all four sites call it.

12. **`NodeResizer` gesture boilerplate three times.** `src/canvas/nodes/BlockNode.tsx:115`,
    `src/canvas/nodes/GroupNode.tsx:72`, `src/canvas/nodes/NoteNode.tsx:36`. One small
    wrapper component.

    Consolidated in [PR #157](https://github.com/sruja-ai/sruja/pull/157), closing
    [#146](https://github.com/sruja-ai/sruja/issues/146):
    `src/canvas/nodes/ResizeGesture.tsx`; each node type says only when the frame shows and
    how small it may go.

13. **Non-null assertion followed by a dead filter.**
    `src/state/diagrams.ts:590` and `:1335`:
    `find(...)!.filter((found) => found !== undefined)`. Either drop the `!` and filter with a
    type guard, or drop the filter.

    Cleared in [PR #158](https://github.com/sruja-ai/sruja/pull/158): the filter is gone; the
    `!` stands, as the review allowed.

14. **Dead or misleading code.**
    - `src/state/diagrams.ts:292`: a loop over `Object.keys(systems)` to delete one key.
      Use `delete systems[child.systemId]`.
    - `src/io/storage.ts:458`: `browser == null ? [] : ...` where `browser` is required.
    - `src/io/exports.ts:170`: `const words = wordsOf(edge)` shadows the outer `words`
      (declared at `:149`) with a different meaning. Rename the inner one.
    - `src/io/sequence.ts:151`: `_name` parameter of `noteRoom` is unused.
    - `src/canvas/keyboard.ts:525`: `setTimeout(() => undefined, 0)` is created and never
      used.
    - `src/panels/DeleteDialog.tsx:41-42`: both branches of the ternary return the same
      string.
    - `src/panels/PolicySheet.tsx:33`: `imported_` / `setImported` - a trailing underscore to
      dodge a name clash. Rename to `importResults`.
    - `src/panels/Findings.tsx:91`: `const keyOf = questionKey` hides the real function.
      Call `questionKey` directly.
    - `server/src/service.ts:351`: `nextOwner !== owner` can never be true, since
      `nextOwner = owner ?? ...`. `:295` is subsumed by the check at `:298`. `:588`
      re-checks a size limit that `readToLimit` already enforced.

    Cleared in [PR #158](https://github.com/sruja-ai/sruja/pull/158), closing
    [#148](https://github.com/sruja-ai/sruja/issues/148) — except the storage.ts bullet, which
    the review retracts: a missing localStorage reaches `keeperOf` as `undefined` through
    `pageStorage`'s strict `=== null` check, so the loose `browser == null` guard in `keys()`
    is live; 98 tests fail without it. The gap itself is closed now: `pageStorage` uses
    `browser == null`, the redundant guard in `keys()` is gone, and the stand-in answers for a
    missing `localStorage` as for a blocked one (tested in `src/io/storage.test.ts`).

15. **Orphaned or duplicated doc comments.**
    - `src/model/flows.ts:45`: describes `stepIdsIn`, sits above `nextStepId`.
    - `src/model/ops.ts:312-313`: two comments above `defineBlockType` that belong to
      `setDismissed`.
    - `src/canvas/focus.ts:350`: "The view of the whole diagram while presenting" sits above
      `firstFitOptions`'s own comment.

    Fixed in [PR #158](https://github.com/sruja-ai/sruja/pull/158): each comment sits above
    what it describes; the two that describe `setDismissed` are merged onto it.

16. **Context-free comments.** `src/io/systemMap.ts:151` and `:186` cite "the PR #135
    review". Move that to the commit message; the code should explain itself.

    Fixed in [PR #158](https://github.com/sruja-ai/sruja/pull/158): the why stays, the
    citation is gone.

17. **Hardcoded id.** `src/challenges/levels.ts:40` calls `link(model, 'lb1', ...)` after
    discarding the id `place()` returned. Capture the id like the other challenges do.

    Fixed in [PR #158](https://github.com/sruja-ai/sruja/pull/158): the level captures the id
    `place()` gave; the drawing is unchanged.

### P2: structure and size

18. **Files over the ~400-line rule (21 of them).** Biggest at this commit:

    | File | Lines |
    | --- | --- |
    | `src/state/diagrams.ts` | 1434 |
    | `src/panels/Findings.tsx` | 829 |
    | `server/src/service.ts` | 775 |
    | `src/panels/Inspector.tsx` | 759 |
    | `src/canvas/Canvas.tsx` | 734 |
    | `src/model/flows.ts` | 700 |
    | `src/panels/FlowsPanel.tsx` | 668 |
    | `src/state/playback.ts` | 619 |
    | `src/state/ui.ts` | 611 |
    | `src/canvas/keyboard.ts` | 593 |

    Suggested splits along existing seams:
    - `diagrams.ts`: import/export plumbing (`importBundle`, `importMany`, `importText`) and
      the structural-step builders (`takeAway`, `move`, `zoomIn`, `setChildBlock`).
    - `service.ts`: route modules for team, sealed share and session, with `answer` as a
      dispatcher; `answer()` alone spans roughly lines 58-364.
    - `Inspector.tsx`: one file per form (`BlockForm`, `LinkForm`, `NoteForm`,
      `SharedForm`, `InsideSection`, `AboutSection`).
    - `Findings.tsx`: move `followTo` (an async service call) and the pure helpers
      (`severalOf`, `countOf`, `emptyReview`) to sibling `.ts` files, per the repo rule.

19. **Very large components.** `CanvasSurface` (`src/canvas/Canvas.tsx:88`) is roughly 480
    lines owning ~25 hooks (routing, selection sync, resize observer, presentation camera,
    drag handlers, fit options). `onKeyDown` in `src/canvas/keyboard.ts:123` is ~200 lines.
    Extract hooks and a table of `{ matches, run }` key handlers.

20. **`straysOutFromUnder`** (`src/model/groups.ts:297`) is ~135 lines doing five jobs
    (picking strays, shifting the band, a collision fixed-point loop, growing holder zones,
    a second collision loop) and repeats the same overlap predicate five times. Extract
    `intersects`, `straysUnder`, `shiftBandClear` and one shared push-clear loop.

21. **`useDiagram` owns too much.** `src/state/store.ts` holds blocks, edges, groups, layers,
    flows, clipboard, packs, rules, gestures and history, against the "a store owns one
    concern" rule. Split layers, flows and clipboard into their own stores or slices.

22. **Diagram comparison cost.** `sameDiagram` in `src/state/store.ts:484` serializes both
    models on the commit path, at gesture end and when `closing` finishes an active gesture.
    Undo and redo do not call it directly. Profile large diagrams first. Preserve the
    no-op history behavior if changing the comparison.

23. **Source-reading tests.** 41 files read source text. Keep the deliberate ones
    (wording, style tokens, deployed samples). Convert the panel wiring assertions to
    behavioral tests with the existing Vitest/Playwright setup.

## What is done well

- Strict TypeScript throughout (`strict`, `noUncheckedIndexedAccess`,
  `noUnusedLocals/Parameters`) with no escape hatches.
- 224 test files that run in seconds, with real behavioral coverage and well-built fixtures
  in `src/testing/`.
- A pure `model`/`rules`/`packs` layer with a stated immutability contract and preserved
  referential identity, so no-op edits never create an undo step.
- Small, single-purpose, data-driven rules, each explaining the question and why it
  matters.
- Clean seams in the share service (`ShareDb`, `ObjectStore`, `FileProvider`) and
  defensive, `any`-free parsing of untrusted input.
- Documentation (`docs/build-status.md`, `docs/decisions.md`) is current and detailed.
- Accessibility is handled systematically in most places: icon-only controls are labelled,
  and tabs and menus have proper roles and arrow-key navigation.

## Suggested order of work

After #144 merges, start with step 5 on `main`. Use separate PRs for independent changes.

1. **Cross-tab safety** (item 3) merged in PR #141.
2. **Crash recovery** (item 1) merged in PR #142.
3. **Dialog keyboard navigation** (item 2) merged in PR #143.
4. **CI protection** (items 4–5) is covered by PR #144.
5. **Cleanup** (items 6–17). Separate helper consolidation from dead-code removal.
6. **Continue the splits:** `diagrams.ts`, `service.ts`, then the panel files, one concern
   per PR.
7. **Testing and accessibility:** convert the most brittle panel tests; audit interactive
   components against WCAG 2.2 AA.

## How to continue

- Follow `CLAUDE.md`: conventional commits, no `any`/`@ts-ignore`/lint disables, files under
  ~400 lines, helpers in sibling `.ts` files.
- `npm run check` must pass before finishing, plus `npm --prefix server run typecheck` when
  `server/` changes.
- Tick items off here with a line saying what changed and the commit, or move them to an issue
  if they are deferred.
- Keep behavior changes separate from refactors. Record the regression test and checks run in each PR.
