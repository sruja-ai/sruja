# System Tree Phase 3 (Creating, Linking and Lifecycle) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make "draw a block → zoom into it → design its internals → return to the parent" the only way diagrams come into being and go away: one Zoom in action everywhere, an "Inside this block" Properties section, no disconnected diagram creation, cascading deletion behind confirmations, New/Rename/Delete system, and a session-level structural undo that restores whole subtrees — ids, contents, views and all.

**Architecture:** Structural changes become atomic transactions. A new `src/state/structural.ts` keeps a session stack of steps; each step records the before/after of every diagram and system it touched (whole `StoredDiagram`/`SystemRecord` snapshots, so ids, models, layouts, review data and viewports come back untouched) and where the visitor stood. Model changes that belong to a structural step go onto the open diagram **without** a content-history entry (a new quiet `assume` action on the diagram store), so Cmd+Z dispatches to exactly one history: the structural step when it is newer than the open diagram's last content change, the per-diagram content undo otherwise. Pure mutation helpers live in `src/io/diagrams.ts` / `src/io/systems.ts`; every write still passes the Phase 1 `guardTree` → `treeProblems` gate. UI gains one `DeleteDialog` driven by a `deleting` request on the UI store, one Zoom in entry per surface, and store actions `zoomIn`, `deleteDiagrams`, `deleteSystem`, `duplicateSystem`.

**Tech Stack:** TypeScript (ESM, `.ts` import extensions), React 19, zustand, lucide-react, vitest (React drawn once with `renderToStaticMarkup`, no jsdom), Playwright (`scripts/phase3-acceptance.mjs` alongside `scripts/smoke-webkit.mjs`). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-system-scoped-map-navigation-spec.md` phase 3 ("Creating and linking", "Deleting") and the owner's Phase 3 instruction (Zoom in table, Properties redesign, creation audit, system management, cascading deletion, structural undo, data-integrity table, acceptance scenario). The design layer `2026-12-15-system-scoped-map-navigation-design.md` holds the naming map and calls 8 (the store is never empty) and 9 (the shape of undo). Phases 1–2 are merged (PR #126 tip `54d2ee5`, PR #127 inside it); this branch builds on that tip.

**Branch:** `feat/system-tree-phase3`, cut from `main` at `54d2ee5` (PR #126 merged, PR #127 inside).

## Global Constraints

- Every diagram belongs to exactly one system. A diagram comes into being only as a new system's root or as the zoom-in of a block. The store is never empty (design call 8): deleting the last system makes an "Untitled system" with an empty root.
- Zoom in names a new child `<block name>, inside`, unique in the system with " (2)", " (3)"…; inherits the parent's active packs; starts with the labelled boundary frame only (`detailStart` with `around: false`) and nothing else — an otherwise empty canvas; opens immediately; is one undoable action.
- Zoom in on a block that has a child opens that child: same contents, same viewport, never a duplicate, however fast the clicks come (`switching` guard).
- Enter on one selected block opens its child when it has one, renames it when it has none; F2 always renames; the context menu's Rename shortcut says F2. The connect tool's Enter and every Phase 2 keyboard isolation fix stand.
- Renaming a block or a system never renames diagrams. The child row's "· from <block>" reflects a renamed block at once.
- Deletion of a block with a child, of a diagram, and of a system always asks first, says how many diagrams go, and is one session-level undo step that restores ids, relationships, models, layouts, review data and viewports. Cancel changes nothing. A root diagram is never deleted on its own — only with its system. Deleting a system wants the system's name typed.
- Structural undo is coordinated with content undo: the newer of the two answers Cmd+Z; redo is its mirror. A content change forgets redoable structural steps, exactly as it forgets redoable content.
- Reads of the tree keep coming from stored parents (`childOfBlock`, `childrenOf`) — no second source of truth. The legacy `opens` field is still written beside the parent pointer (recorded scenario steps read it) and still swept on deletion. Storage stays version 3; `guardTree` refuses any write that would leave a tree that does not stand.
- No structural mutation in view-only or presentation mode. Copy/paste: a pasted block has a new id and no child; a cut pasted back in its own diagram keeps its id and its child; nothing ever carries a stale `opens` out of a paste.
- New system named `Payments` makes a root diagram named `Payments overview` (`newSystem` gains the " overview" suffix).
- House style: plain-English names and comments; `src/wording.test.ts` bans "compliant, pass, fail…" in source — check every new string. Dark theme and design tokens unchanged. Review question content, Packs, block types untouched.
- Gate after every task: `npm run check` green (oxlint + tsc + vitest + build). Commit after every task.

## Calls this plan makes (for owner review)

1. **The child starts with its labelled boundary frame, nothing else.** The spec offers "one boundary frame labelled with the block name… otherwise empty"; the instruction says "start with an empty canvas". The frame is what `detailStart(…, { around: false })` already draws, it carries the block's name into the new canvas, and it gives "still empty" something to mean: a child nobody has drawn in. No stand-in columns, no dialog.
2. **"Still empty" is exact:** no edges, no flows, no comments, and every node a group (the frame). Zoom-in undo removes the child only while it is still empty; once it holds anything, undo returns to the parent and the child stays with its marker (design call 9). Undoing content steps comes first, so a populated child is emptied before its step's undo can remove it — the two rules never fight.
3. **Structural steps own their model changes.** Marking `opens`, removing deleted blocks, and the like are applied to the open diagram without a content-history entry, and their before/after lives in the step. This is what makes "one undoable action" true instead of two stacked histories that can drift.
4. **The header Diagrams menu keeps its list** (Open/Save/Examples stand), but loses "New diagram" and "New with the same packs", and "Duplicate" becomes "Duplicate system" — allowed only from a system's root, copying the whole system under new ids (the spec's edge case). The menu's full dissolution stays design call 12, unanswered by the owner; nothing here forecloses it.
5. **`remove(id)` refuses to delete a system's root** ("Delete the system instead" toast). The old behavior — root removal minting a fresh system — is superseded by Delete system, which ends in the same "store is never empty" place.
6. **Undo/redo buttons on the top bar use the same dispatch** as Ctrl/Cmd+Z, so a structural step is undone by whichever way it is asked for.

## Review Focus

- **A deletion undone after further edits elsewhere.** Delete a subtree, go to another system, draw there, then Cmd+Z past the drawing steps: the structural step fires only when it is the newest thing, restoring its own diagrams and leaving the other system's edits alone. Pinned by Task 2's dispatch-order tests and the acceptance script's step 12.
- **Rapid double Zoom in** (context menu, Properties button, Enter): the `switching` guard holds across the awaits, and a second click that arrives after the first stored the child opens it instead of making "Payment API, inside (2)". Pinned by Task 3's double-call test and the acceptance script.
- **Keyboard deletion bypassing the ask.** Delete key, Ctrl/Cmd+X, the SelectionBar, the canvas menu and the inspector all funnel through `requestRemoval` — a selection that contains any block with an inside must land in the confirmation, never in a silent cascade. Pinned by Task 6's funnel tests.
- **Undo after a reload.** Structural steps live in memory only; a reload forgets them and that must be safe: the tree on storage stands, undo of content still works, and nothing dangles. Pinned by Task 2's reload-boundary test.
- **A block renamed while its child row is on screen.** The Map's "· from" must say the new name at once, from the live model, without waiting for a save. Pinned by Task 4's live-rename test.

---

### Task 1: Structural mutation helpers, pure and guarded

**Files:**
- Modify: `src/io/diagrams.ts` (add `insideName`, `withoutSystem`, `systemCopy`)
- Modify: `src/model/defaults.ts` (add `isBlank`)
- Test: `src/io/diagrams.test.ts`, `src/model/defaults.test.ts` (or the existing colocated test files that cover these modules — `src/io/diagrams.test.ts` exists; check `src/model` for the defaults test home and add there)

**Interfaces:**
- Consumes: `descendantIds`, `uniqueNameInSystem` (`src/io/systems.ts`), `reidentified`, `storedDiagram`, `newDiagramId` (`src/io/diagrams.ts`, `src/io/storage.ts`), fixtures `stored`, `systemRecord`, `savedWith` (`src/testing/fixtures.ts`).
- Produces:
  ```ts
  // src/io/diagrams.ts
  export function insideName(blockName: string): string                       // `${blockName.trim()}, inside` — trimmed, never empty-headed: a blank block name gives "Untitled block, inside"
  export function withoutSystem(saved: Saved, systemId: string): { saved: Saved; removed: StoredDiagram[]; system: SystemRecord } | null
    // null when the system is not kept. Takes the system's root and every diagram beneath it (descendantIds from the root), the system record, and any system record no diagram names any more.
  export function systemCopy(saved: Saved, systemId: string): { saved: Saved; system: SystemRecord; diagrams: StoredDiagram[] } | null
    // null when the system is not kept. The system and each of its diagrams under fresh ids (reidentified), system named "<name> (2)" (uniqueNameInSystem), root named "<system name> overview", lastOpenedDiagramId dropped, createdAt/updatedAt now.
  // src/model/defaults.ts
  export function isBlank(model: Model): boolean   // no edges, no flows, no comments, and every node a group — the frame-only canvas
  ```

- [ ] **Step 1: Write the failing tests.** With fixtures:
  - `insideName('Payment API')` → `"Payment API, inside"`; `insideName('  Ledger  ')` → `"Ledger, inside"`.
  - `withoutSystem` on two systems (one a 3-deep subtree): the named system's diagrams and record go, the other system's diagrams and record stay exactly as they were (same object values), and a system left with nothing (none here) is dropped. Unknown id → null.
  - `systemCopy` on the 3-deep system: 3 new diagrams with new ids, parent pointers re-pointed within the copy, `systemId` the new system id, the copy's system name "X (2)" and its root diagram named "X (2) overview". Originals untouched (compare against the input). Unknown id → null.
  - `isBlank`: `emptyModel()` → true; one group frame → true; group + one block → false; one edge between groups → false; a flow → false; a comment → false.
- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/io/diagrams.test.ts src/model`. Expected: FAIL, the functions are not there.
- [ ] **Step 3: Implement the three functions.** `withoutSystem` walks `descendantIds(rootDiagramId)`; `systemCopy` maps ids with one `ids` map through `reidentified` (the system id joins the map, so `systemId` and `parent.diagramId` move together), then renames.
- [ ] **Step 4: Run to verify they pass** — same command, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(systems): the pure moves of phase 3 — a child's name, a system taken away, a system copied, a canvas with nothing drawn"`

### Task 2: Structural undo — the step stack and the one dispatch

**Files:**
- Create: `src/state/structural.ts`
- Create: `src/state/editClock.ts`
- Modify: `src/state/store.ts` (`assume` action; `commit` stamps the clock)
- Modify: `src/canvas/keyboard.ts` (Ctrl/Cmd+Z / Y dispatch), `src/panels/Toolbar.tsx` (Undo/Redo buttons dispatch)
- Test: `src/state/structural.test.ts`, `src/state/store.test.ts` (assume), `src/canvas/keyboard.test.ts` (source order of the dispatch)

**Interfaces:**
- Consumes: `useDiagrams` (`show` internals stay private; navigation goes through the public `open`/`historyTo` plus `setViewport`), `useDiagram`, `useUi.toast`, `StoredDiagram`, `SystemRecord`, `Stop`, `ViewToShow`.
- Produces:
  ```ts
  // src/state/editClock.ts — a module with no imports from the app, so store.ts and structural.ts can both hold it without a cycle
  export function nextSeq(): number
  export function noteContentChange(diagramId: string): void   // stamps seq; truncates the registered redoable-structural future
  export function lastContentSeq(diagramId: string): number    // 0 when none
  export function onContentChange(truncateFuture: () => void): void
  // src/state/structural.ts
  export type OpenSpot = { id: string; trail: Stop[]; viewport: Viewport | null }
  export type DiagramChange = { id: string; before: StoredDiagram | null; after: StoredDiagram | null }
  export type StructuralStep = {
    seq: number                        // stamped by pushStep; the dispatch reads it
    label: string
    diagrams: DiagramChange[]
    systemsBefore: Record<string, SystemRecord>
    systemsAfter: Record<string, SystemRecord>
    openBefore: OpenSpot | null        // null: the step did not move the visitor
    openAfter: OpenSpot | null
    /** Zoom in only: the child whose step-back removes it while it is still blank. */
    blankChild?: string
    /**
     * Undoing the creation of a block that has descendants (the spec's edge case): the content-history
     * entry the undo pops, kept here so redo can put it back. Without it, a later content undo would
     * skip the states the compound step stepped over.
     */
    content?: { diagramId: string; entry: Model }
  }
  export function pushStep(step: Omit<StructuralStep, 'seq'>): void
  export function stepBack(): Promise<boolean>    // true when a structural step was taken back (content undo is the caller's fallback)
  export function stepForward(): Promise<boolean>
  export function structuralIsNewest(): boolean   // top past step's seq > lastContentSeq(useDiagrams.id)
  export function stepBackAny(): Promise<void>    // structuralIsNewest() ? stepBack() : content undo — what Ctrl/Cmd+Z and the Undo button call
  export function stepForwardAny(): Promise<void>
  // src/state/store.ts — DiagramState gains:
  assume: (model: Model) => void   // puts a model on screen as part of a structural step: shown(), gesture null, the history left exactly as it was
  ```
  A step is applied back by writing `before` over each diagram id (absent means gone), `systemsBefore` over the systems, then writing through the guarded `write()` path, then showing `openBefore` (with its viewport) when it is not null. `blankChild` steps first look at the child's live-or-stored model: still `isBlank` → the child's `after` is retracted (its `before`, normally null, wins); otherwise only the visitor is moved back to `openBefore`. A step with `content` pops that entry from the named diagram's history on undo and pushes it back on redo. Redo applies `after`/`openAfter` the same way. The stacks are in memory only (a reload forgets them — safe: storage stands).
  The dispatch's content branch gains one coordination rule (the spec's "user undoes the creation of a block that has a child"): before applying a plain content undo, diff the restored model against the current one; every block that would vanish and has a child diagram turns the undo into a compound step — `pushStep` with the parent diagram's before/after models, each orphaned child's `before`, and `content: { diagramId, entry }` for the history entry the undo pops — applied by `assume` so no second history entry appears. Plain content undos (no orphans) go through `useDiagram.undo()` as today. The store gains one internal action for the step applier:
  ```ts
  // DiagramsState gains (used by structural.ts and Tasks 5–7):
  applySaved: (saved: Saved) => void   // writes through the guarded write(), refreshes listing, and when the open
                                       // diagram's stored model differs from the live one, puts it on screen by assume()
  ```

- [ ] **Step 1: Write the failing tests** (`src/state/structural.test.ts`, store reset the way `src/state/diagrams.test.ts` does, a `fakeStorage` seeded per case):
  - Round trip: a step that removes diagram `child` (before = the stored diagram, after = null) and re-marks nothing else. `stepBack()` → `child` is back in `diagramsKept()` with the same id, name, model reference values and viewport; the open diagram is unchanged (openBefore null). `stepForward()` → gone again.
  - Ids survive: seed a child with dismissed keys, comments, flows, viewport; delete and step back; every field equal (deep-equal the whole StoredDiagram).
  - Visitor: a step with `openBefore {id: root, trail: [], viewport: null}`, `openAfter {id: child, trail: [stop], viewport: {…}}`. After applying (simulate by calling `pushStep` on a state already at `openAfter`), `stepBack()` leaves `useDiagrams.id === root` and `viewport` restored; `stepForward()` returns to the child spot.
  - Zoom-in blank rule: step with `blankChild: 'c'`, child `after` present, `openBefore` the parent. With the child's stored model blank, `stepBack()` removes it. With the child holding one block (re-seed storage), `stepBack()` only navigates to the parent — the child and its marker stay, and `stepForward()` goes back into it.
  - Dispatch: after `noteContentChange(openId)` (seq newer than the step), `structuralIsNewest()` is false → `stepBackAny()` calls content undo (assert the content history moved, the step stack did not). With no content change after the step, `stepBackAny()` takes the step back. A content change after the step clears the redoable future: `stepForwardAny()` then redoes nothing structural (content redo answers).
  - Compound: seed a parent whose history holds the entry of a `addBlock` (block `api`), with `api` holding a child diagram. Make the parent's current model lack `api` (as the undo would restore). `stepBackAny()` → the block AND its child subtree are gone in one step; the history entry sits on the step (`content`), and `history.past` no longer holds it. `stepForwardAny()` → block, child, and the history entry all return, ids equal. A following `stepBackAny()` undoes the compound again (not some older content state).
  - Reload boundary: `pushStep`, then re-create the module state (fresh import via `vi.resetModules()`), then `stepBack()` → false, storage untouched.
  - `assume` in `store.test.ts`: put a model with a block on screen, `assume(alteredModel)` — history.past unchanged, findings re-run (a rule-breaking block brings its finding), gesture cleared.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** `store.ts`: `commit` calls `noteContentChange(useDiagrams.getState().id)` on the change path (only when the commit landed); `assume` is `useDiagram.setState({ ...shown(model), gesture: null })`. `keyboard.ts`: the `z`/`y` branch calls `void stepBackAny()` / `void stepForwardAny()` (imported from `structural.ts`). `Toolbar.tsx`: the two IconButtons call the same. `structural.ts` applies steps through the diagrams store's new `applySaved` action (pinned in the interfaces above); undo/redo of a step is `applyStep(step, 'before' | 'after')` inside `structural.ts`.
- [ ] **Step 4: Run** — `npx vitest run src/state src/canvas`, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(undo): structural steps that restore whole subtrees, and one dispatch for Cmd+Z"`

### Task 3: The one Zoom in — store action, context menu, Enter, Properties

**Files:**
- Modify: `src/state/diagrams.ts` (`zoomIn` replaces `startDetail`; `create` drops `samePacks`; root naming " overview" lives in `newSystem`, `src/io/diagrams.ts`)
- Modify: `src/io/diagrams.ts` (`newSystem`: root diagram named `${system.name} overview`)
- Modify: `src/canvas/contextMenuItems.ts` (`zoom-in` item; Rename shortcut F2), `src/canvas/ContextMenu.tsx` (dispatch), `src/canvas/keyboard.ts` (Enter semantics), `src/panels/Inspector.tsx` (Zoom in button — the section itself is Task 4; only the create wiring here)
- Modify: `src/panels/DetailDialog.tsx`, `src/state/ui.ts` (`DetailRequest` loses the `'start'` kind)
- Test: `src/state/diagrams.test.ts` (rewrite the `startDetail` describes), `src/canvas/contextMenuItems.test.ts`, `src/canvas/keyboard.test.ts`, `src/panels/Inspector.test.tsx`, `src/panels/DetailDialog` tests if any

**Interfaces:**
- Consumes: Task 1 `insideName`, `isBlank`; Task 2 `pushStep`, `assume`; existing `childOfBlock`, `detailStart`, `settled()`, `show()`, the `switching` guard.
- Produces:
  ```ts
  // DiagramsState gains / changes:
  zoomIn: (blockId: string) => Promise<boolean>
    // true when a diagram was opened or made. Shares the `switching` guard with openFrom.
    // Child exists → open it (existing show path: contents and viewport kept, no duplicate).
    // No child → make one: id newDiagramId(), model detailStart(model, blockId, from.id, packs, { around: false }),
    //   name uniqueDiagramName(saved, insideName(block.name)), systemId home.systemId, parent { from.id, blockId };
    //   the parent's block is marked opens: id by assume() (no content step); one pushStep({ label: 'zoom-in', diagrams: [parent before/after, child null/before-made], systemsBefore === systemsAfter (same reference), openBefore: parent spot, openAfter: child spot, blankChild: childId });
    //   show the child.
  create: (name?: string) => Promise<void>            // samePacks parameter goes; root is "<name> overview" now
  ```
  Context menu: `MenuAction` gains `'zoom-in'` and loses `'open-diagram' | 'start-diagram'`; the diagrams section for one block shows exactly one item — `Zoom in` (shortcut `Enter` only when the block already has an inside) — where "Open …" and "Start a diagram for it…" used to be. Rename's shortcut becomes `F2`. `move-diagram` stays.
  Keyboard (canvas, not connect tool, one block selected, no edges selected, not a control): `F2` renames; `Enter` renames when the block has no inside and calls `zoomIn` when it has one. Every Phase 2 guard above this branch stands untouched.

- [ ] **Step 1: Write the failing tests.**
  - Store (`diagrams.test.ts`, rewrite the startDetail describes): a block `Payment API` with no child — `await zoomIn('api')` → the open diagram is a new one named `Payment API, inside`; `diagramsKept()` grew by one; the child's `parent` is `{ parent id, 'api' }` and `systemId` the parent's; its model carries the parent's packs and a single group frame named after the block; the parent's block has `opens` set; `useDiagrams.id` is the child. A second call opens the same child (id unchanged, count unchanged). Two calls fired without awaiting the first (rapid double) → exactly one child. Collision: another sibling child named `Payment API, inside` already exists in the system → the new one is `Payment API, inside (2)`. Undo (`stepBackAny()`) → child gone, `opens` gone, the visitor is back on the parent; redo → the same child id returns with the frame. Draw a block in the child, then `stepBackAny()` twice (content first) → the drawing is undone, then the step-back returns to the parent with the child and marker kept.
  - `create('Payments')` names the root `Payments overview`. `create()` names system and root after "Untitled system".
  - `contextMenuItems`: one block with `opened: 'Payment API, inside'` → sections contain one diagrams item `Zoom in` with shortcut `Enter`; without `opened` → `Zoom in` with no shortcut; the old labels are gone from every section; `Rename` says `F2`; a note's `Edit` keeps `Enter`.
  - `keyboard.test.ts` (source): in the Enter/F2 branch, F2 renames and Enter asks `childOfBlock` first — rename only when there is no inside; the connect-tool branch stands above it unchanged.
  - Inspector markup: a block's section shows a `Zoom in` button that calls `zoomIn` (Task 4 replaces the section fully — here only assert the store call is reachable from the existing panel: keep it to the store tests and context tests; Inspector markup moves to Task 4).
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** `zoomIn` shares the `switching` flag (set it in a `try/finally` around the whole body, same as `openFrom`). The step's `diagrams` records the parent twice (before without `opens`, after with) and the child (`before: null`, `after: the made StoredDiagram`). `openBefore`/`openAfter` from `current()` and the made trail. DetailDialog: drop the `'start'` kind (the dialog now only ever says "Move to a new diagram"); `ui.ts`'s `DetailRequest` becomes `{ kind: 'move'; blocks: string[] }` alone; Inspector's `START_A_DIAGRAM` option and ContextMenu's `start-diagram` dispatch go in Task 4/5 — in this task the Dialog keeps compiling by narrowing.
- [ ] **Step 4: Run** — the touched suites, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(zoom): one Zoom in — the only way a child is made, opened again and again, and one step back"`

### Task 4: Properties — "Inside this block"

**Files:**
- Modify: `src/panels/Inspector.tsx` (`OpensField` → `InsideSection`; drop `START_A_DIAGRAM`, the `block-opens` select and the "Move under this block" optgroup)
- Modify: `src/panels/panels.css` (`.inside-*`: the link line, the muted count, the hover "⋯", the small menu — reuse `.map-tree__menu` patterns)
- Test: `src/panels/Inspector.test.tsx`

**Interfaces:**
- Consumes: Task 3 `zoomIn`; `childOfBlock`, `descendantIds` (`io/systems.ts`); `factsOf` (`io/systemMap.ts`) for the live count; `packsOf`-style active-pack resolution as `MapPanel` does it; Task 6's `useUi.setDeleting` (declare the request type in this task's ui.ts change if Task 6 has not landed — order Tasks 4 after 6 if simpler; the plan lands 4 first and the menu item calls `setDeleting`, whose type lands with Task 6 — so put the `DeleteRequest` type + `deleting`/`setDeleting` ui state in THIS task, and Task 6 fills the dialog component).
- Produces:
  ```tsx
  // ui.ts (declared here, consumed by Tasks 5–7)
  export type DeleteRequest =
    | { kind: 'blocks'; blocks: { id: string; name: string }[]; diagrams: number }
    | { kind: 'diagram'; diagramId: string; name: string; diagrams: number }
    | { kind: 'system'; systemId: string; name: string; diagrams: number }
  // UiState gains: deleting: DeleteRequest | null; setDeleting: (request: DeleteRequest | null) => void

  function InsideSection({ id, standIn, listing, current, thing }: { …same props as OpensField… }): JSX.Element
  ```
  No child: `Nothing inside yet` (muted line) + `Zoom in →` button. With a child: the child's name as a link button (opens it via `openFrom(id)`), `<n> open questions` (muted; own count of the child, omitted at 0), a `⋯` overflow with `Remove inside diagram` → `setDeleting({ kind: 'diagram', … })`, and the same `Zoom in →` button (it opens the existing child). Stand-ins keep today's notice and their Open button, with no Zoom in and no count (their questions are asked where they are drawn in full).

- [ ] **Step 1: Write the failing tests** (`Inspector.test.tsx`, drawn-once store setup as it does today):
  - Block with no child: the markup says `Inside this block` and `Nothing inside yet`, has a `Zoom in` button, and has no `#block-opens` select and no `Another diagram` heading anywhere.
  - Block with a child (`childOfBlock` finds it in the seeded storage): the child's name is on the page as a link (`aria-label` says `Open <name>`), `3 open questions` appears when the child's findings count is 3, and a `Remove inside diagram` item sits in the overflow menu drawn with `initiallyOpen`-style forcing (follow how the tests force menus today, or render the section's menu open via a prop the way `SystemSwitcher` does with `initiallyOpen`).
  - Renaming the parent block in the store (`updateBlock(id, { name })`) leaves the child's stored name untouched (store assertion, not markup).
  - A stand-in block: the notice stands, no `Zoom in` button.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** The count comes from `factsOf(child, packsOf, false).own`, recomputed on `listing` change like `MapPanel` does. The overflow menu copies the Map row menu's markup contract (`role="menu"`, Escape puts it away, focus to the first item).
- [ ] **Step 4: Run** — `npx vitest run src/panels/Inspector.test.tsx`, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(inspector): Inside this block — the child as a link, its questions, and Zoom in where the dropdown was"`

### Task 5: No diagram outside a system — the creation audit

**Files:**
- Modify: `src/panels/DiagramsMenu.tsx` (drop `New diagram`, `New with the same packs`; `Duplicate` → `Duplicate system`, root only; row delete routes to `setDeleting({ kind: 'diagram' })`)
- Modify: `src/state/diagrams.ts` (`duplicateSystem` action; `remove` refuses roots)
- Modify: `src/panels/tips.ts` + `src/panels/Tips.tsx` ("Start from a blank canvas" → `New system`)
- Modify: `src/canvas/Canvas.tsx` EmptyCanvas (a `New system` button beside the starters)
- Modify: `src/panels/SystemSwitcher.tsx` (nothing new if Task 7 owns it — leave the switcher alone here; New/Rename already exist)
- Modify: `src/io/startup.ts` (`fresh()` mints an "Untitled system" through `newSystem` so the first save is never outside a system)
- Test: `src/state/diagrams.test.ts` (duplicateSystem, remove-refuses-root, fresh), `src/panels/DiagramsMenu.test.tsx`, `src/panels/Tips.test.tsx` (if the file exists — else `src/panels` tests where tips are covered), `src/canvas/EmptyCanvas.test.tsx`, `src/io/startup.test.ts`

**Interfaces:**
- Consumes: Task 1 `systemCopy`; Task 2 `pushStep`; Task 4 `DeleteRequest`.
- Produces:
  ```ts
  // DiagramsState gains:
  duplicateSystem: () => Promise<void>   // current diagram must be its system's root; systemCopy + pushStep + show the copy's root
  // remove's contract changes:
  remove: (id?: string) => Promise<void> // a system's root is refused with a toast: "Delete the system instead — its overview is never removed on its own." No write, no changes.
  ```
  DiagramsMenu: the two creation buttons and their icons go; `Duplicate` becomes `Duplicate system` (`title` "Copies the whole system, new ids throughout"), drawn disabled (`aria-disabled`, title says why) unless the open diagram is a root. DiagramRow: `Delete` opens `setDeleting({ kind: 'diagram', … })` with the descendant count (the inline confirm is gone; the dialog is Task 6's, so until it lands the item temporarily calls the dialog-free path — no: land Tasks 5 and 6 in one commit if the interleaving chafes; the plan allows it). EmptyCanvas: a `New system` button next to `Load an example` / `Describe your system`, calling `create()`.

- [ ] **Step 1: Write the failing tests.**
  - Store: on a root, `duplicateSystem()` → a second system "X (2)" with root "X (2) overview", new ids throughout (`Set` of new ids disjoint from the old), the copy's child pointers re-pointed, and the original untouched. `stepBackAny()` removes the copy whole. On a child diagram, `duplicateSystem()` changes nothing. `remove(rootId)` → toast, no change. `remove(childId)` still works (Task 6 makes it structural; here assert the old behavior still stands so the suite stays green between tasks).
  - Startup: an empty storage then `startup()` → the adopted diagram's system is a kept "Untitled system" and `diagramsKept()[0].systemId !== ''` after the first save; a legacy unreadable save still recovers with its text stashed.
  - DiagramsMenu markup: no `New diagram`, no `New with the same packs`; `Duplicate system` present and disabled off the root; the row's delete button no longer confirms inline.
  - EmptyCanvas: a `New system` button stands beside the starters. Tips: the blank-canvas row says `New system`.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** `duplicateSystem` guards `presenting`/`viewOnly` too. `fresh()` uses `newSystem` and returns its root in the `Startup`; keep the recovery/untold paths. The DiagramsMenu list keeps its rows (design call 12 stays deferred) — only the creation items change.
- [ ] **Step 4: Run** — the touched suites, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(systems): New system is the only fresh start — New diagram goes, Duplicate becomes Duplicate system, and the first diagram is never outside a system"`

### Task 6: Cascading deletion — the asks and the atomic step

**Files:**
- Modify: `src/canvas/remove.ts` (`requestRemoval` intercepts selections that contain a block with an inside)
- Modify: `src/state/diagrams.ts` (`deleteDiagrams`, `removeBlocksCascade`; `remove` rebuilt over the same internal helper and pushing a step)
- Create: `src/panels/DeleteDialog.tsx` (mounted where `RemoveDialog` is mounted — find it; likely `src/App.tsx` or `Canvas.tsx`)
- Modify: `src/panels/MapPanel.tsx` (`MenuAsk` gains `'delete'`; the item on child rows only), `src/App.tsx` or the mounting file, `src/panels/panels.css`
- Test: `src/state/diagrams.test.ts`, `src/canvas/remove.test.ts`, `src/panels/MapPanel.test.tsx`, `src/panels/DeleteDialog.test.tsx` (new), `src/canvas/keyboard.test.ts` (Delete key source)

**Interfaces:**
- Consumes: Task 2 steps; Task 4 `DeleteRequest`; `descendantIds`, `childOfBlock`; `without`, `unlinked` (`io/diagrams.ts`); `forgetShare`, `forgetFile`; the existing recorder-stop and trail-prune logic of `remove`.
- Produces:
  ```ts
  // DiagramsState gains:
  deleteDiagrams: (ids: readonly string[]) => Promise<void>
    // One structural step for the whole set: every id and every descendant gone, shares/files forgotten, opens swept,
    // trail pruned, the recorder stopped, a surviving diagram opened (nearest surviving ancestor first, then the old
    // neighbour rules), the parent blocks kept. The step's diagrams carry each removed StoredDiagram as `before`.
  removeBlocksCascade: (nodeIds: readonly string[], edgeIds: readonly string[]) => Promise<void>
    // For the confirmed ask: the parent's model is changed by assume() (blocks and their edges gone — one quiet set),
    // and every touched block's child subtree goes through the deleteDiagrams machinery. ONE step covers both.
  // requestRemoval's contract:
  requestRemoval(nodes, edges)   // if any named block (or any block that removeWithContents would take, groups included)
                                 // has a child diagram → useUi.setDeleting({ kind: 'blocks', … }) instead of removing.
                                 // viewOnly / presenting → refuse outright.
  ```
  DeleteDialog copy (exact):
  - blocks: `Delete <first block name>?` (several: `Delete <n> blocks?`); body `This block contains <n> diagrams.\nDeleting it will also delete all <n> diagrams\nand their contents.` (`<n>` = distinct descendant diagrams over the whole selection; 1 says "diagram"/"it" in the singular); buttons `Cancel` / `Delete all` (danger).
  - diagram: `Delete <name>?`; body says the diagram and every diagram beneath it go (`<n>` beneath, singular-aware) and the block it hangs from stays; buttons `Cancel` / `Delete diagram`.
  - system: `Delete <system name>?`; body `<n> diagrams go with it, and everything drawn in them.`; an input `Type "<name>" to confirm` gates the `Delete system` button (danger) beside `Cancel`.
  - Cancel (and Escape) close and change nothing; the focus goes back to where the ask came from (follow `Dialog`'s `data-first` restore).

- [ ] **Step 1: Write the failing tests.**
  - Store: a root with two children, one of them with a child of its own (4 diagrams). `deleteDiagrams([childId])` → the child and its subtree go (3 diagrams), the sibling and the root stay with untouched models; the parent block's `opens` is swept by `unlinked`; the step pushed; `stepBackAny()` restores all three with the same ids, contents, viewports and the dismissed/comment/flow fields; `stepForwardAny()` removes them again. The trail: open the deepest diagram, delete an ancestor → the nearest surviving ancestor is opened, and stepping back returns to the deleted-deep diagram whole.
  - `removeBlocksCascade`: parent model loses the blocks and their edges in one quiet set (content history unchanged — `history.past.length` the same), the child subtrees go, one step covers it; cancel-before (never called) changes nothing.
  - `requestRemoval` funnel: selection [blockWithChild] → `useUi.deleting` set, nothing removed; [blockWithChild, plainBlock] → one ask, count covers both subtrees; [plainBlock] → the old path (immediate removal, no ask); a group holding a block with a child → the ask; viewOnly → nothing at all.
  - DeleteDialog markup: each kind's title/body/buttons as written above; the system ask's button is disabled until the typed text equals the name; Cancel changes no store state.
  - MapPanel: a child row's menu has `Delete diagram`; the root row's menu does not; choosing it sets `useUi.deleting`.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** `deleteDiagrams` gathers `ids ∪ descendantIds` once, snapshots each `StoredDiagram` as `before`, then walks the existing `remove()` internals (share/file forgets, sweep, trail prune, recorder stop, survivor choice) so there is one code path; `remove(id)` becomes `deleteDiagrams([id])` behind the root refusal. `removeBlocksCascade` computes the next parent model with `ops.removeElements` on the live model, applies by `assume`, then deletes subtrees; both land in one `pushStep` (the parent diagram appears in `diagrams` with its before/after model).
- [ ] **Step 4: Run** — the touched suites, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(delete): the whole subtree goes in one asked-for, undoable step — from the keys, the map and the inspector alike"`

### Task 7: Delete system, and the store that is never empty

**Files:**
- Modify: `src/state/diagrams.ts` (`deleteSystem`)
- Modify: `src/panels/SystemSwitcher.tsx` (`Delete system` item → `setDeleting({ kind: 'system', … })`), `src/panels/DeleteDialog.tsx` (already renders it from Task 6)
- Modify: `src/state/diagrams.ts` `remove`'s last-system path: superseded by `deleteSystem`'s (keep `remove` refusing roots)
- Test: `src/state/diagrams.test.ts`, `src/panels/SystemSwitcher.test.tsx`

**Interfaces:**
- Consumes: Task 1 `withoutSystem`; Task 2 steps; `openSystem`.
- Produces:
  ```ts
  deleteSystem: (systemId: string) => Promise<void>
    // withoutSystem + one step (every diagram before/after, systems before/after) + then:
    // another surviving system is opened (openSystem of the survivor nearest by name is fine — the spec does not fix which;
    // prefer the system that was visited most recently by updatedAt);
    // no survivor → a fresh "Untitled system" (newSystem) shown at its root.
  ```
  SystemSwitcher: a third item `Delete system` under `Rename system` (danger-styled), closing the menu and opening the ask with the system's name and total diagram count.

- [ ] **Step 1: Write the failing tests.**
  - Three systems; `deleteSystem('s2')` → every `s2` diagram and its record gone, `s1` and `s3` bitwise-unchanged in the saved blob (JSON compare), another system opened (`useDiagrams.id` inside `s1` or `s3`, never a deleted id). `stepBackAny()` → `s2` whole again, ids equal, and the visitor back on the diagram they stood on before. `stepForwardAny()` → gone again, survivor still open.
  - The last system: `deleteSystem(only)` → an "Untitled system" with root "Untitled system overview" is what stands, and it is open.
  - The open diagram was inside `s2`: after deletion the visitor stands in a surviving system; after step-back they stand in the restored `s2` diagram, with its viewport.
  - SystemSwitcher markup: the menu lists `New system`, `Rename system`, `Delete system`; choosing Delete closes the menu and sets `useUi.deleting` with the right name and count.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — the touched suites, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(systems): Delete system behind the typed name, whole-tree undo, and an Untitled system when the last one goes"`

### Task 8: The integrity regressions (§9's table, each a test)

**Files:**
- Modify: `src/model/clipboard.test.ts` (paste never carries a child or an `opens`; cut-paste keeps both), `src/state/diagrams.test.ts`
- Modify: `src/state/diagrams.ts` (`setChildBlock` gains the explicit cycle refusal), `src/panels/Inspector.tsx` (candidate filtering if any remains — after Task 4 the dropdown is gone; `setChildBlock` stays for the phase 5 move-into-system)
- Test: the same files, plus `src/io/storage.test.ts` (a full-storage write during a structural change)

**Interfaces:**
- Consumes: everything above.
- Produces: tests only, plus:
  ```ts
  // setChildBlock's contract gains a pre-check:
  // parentDiagramId inside descendantIds(childId) → toast "That would put a diagram inside itself. Nothing moved." and no write.
  ```

- [ ] **Step 1: Write the failing/holding tests, one per table row:**
  - Copy a block whose child exists → paste in the same diagram: the new block has a fresh id, `childOfBlock(oldParent, newId)` is undefined, no new diagram anywhere.
  - Cut (Ctrl/Cmd+X semantics: `markCut` + removal via the funnel — the block has a child, so it lands in the ask; confirm) then paste back into the same diagram → the block returns with the SAME id and `childOfBlock` finds its child again. (This pins the keepIds contract through the new cascade path: the cut's removal is now structural, so the paste-back must not resurrect a deleted child — the child went with the cut. Assert: the child association comes back only when the child diagram survived; when the cut deleted it, the pasted block has no inside and no stale pointer. The spec's row is about a block whose child stays — the copy/cut distinction is recorded in the test names.)
  - Rename a parent block → the child diagram's stored name unchanged; the Map row's `from` says the new name at once (render `MapPanel` after `updateBlock` without a save).
  - Rapid double `zoomIn` → one child (already in Task 3; keep it here as the regression of record).
  - Cancel both asks (blocks, diagram) → storage byte-identical to before.
  - Storage full during `zoomIn` / `deleteDiagrams`: a `fakeStorage` whose `setItem` throws → the app says `NOT_KEPT`'s wording (or the delete's equivalent), throws nothing, the in-memory state stands, and the next successful save is whole (no half-written blob — `saveSaved` already writes atomically through `setItem`).
  - `setChildBlock` cycle: child `a` with descendant `b`; `setChildBlock(a, b, blockOfB)` → refused, no write, toast.
  - Undo the creation of a block with descendants (the spec edge case, via the Task 2 compound): add a block, zoom in, draw inside, then Cmd+Z back past the zoom-in and the drawing → one more Cmd+Z removes the block and its whole subtree together; redo restores block, subtree and history entry.
  - viewOnly + presenting: `zoomIn`, `deleteDiagrams`, `deleteSystem`, `removeBlocksCascade` each change nothing.
- [ ] **Step 2: Run** — Expect: the cycle test FAILs (the pre-check is new), the rest mostly hold; fix what does not.
- [ ] **Step 3: Implement the cycle pre-check** and any gap the tests exposed.
- [ ] **Step 4: Run** — `npx vitest run`, then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "test(integrity): the phase 3 table — pastes, renames, refusals, full storage, cycles and read-only holds"`

### Task 9: The acceptance script, the smoke walk, the screenshots

**Files:**
- Create: `scripts/phase3-acceptance.mjs` (modeled on `scripts/smoke-webkit.mjs`'s serve/launch/arrive; SMOKE_BROWSER respected, default chromium)
- Modify: `scripts/smoke-webkit.mjs` (map walk: the row menu gains `Delete diagram`; add a short zoom-in section — right-click a block, `Zoom in`, the tree grows a `· from` row; assert nothing else there regressed)
- Screenshots: `docs/superpowers/screenshots/phase3/` (committed; captured at 1000px and 1440px, light and dark, Map expanded and collapsed, the Properties section both states, each ask dialog)

- [ ] **Step 1: Write the acceptance walk — real interactions only (keyboard, pointer, focus), no source-regex, no direct localStorage writes for the main scenario.** It builds the instruction's hierarchy through the UI and checks the 12 steps:
  1. Fresh profile → New system `Payments platform` via the switcher (type, Enter) → root `Payments platform overview` open, empty canvas.
  2. Draw `Payment API` (quick-add `/`), `Ledger`; right-click `Payment API` → `Zoom in` → child opens; draw `Authorization`, `Settlement` inside; zoom again → `Authorization, inside`; draw `Fraud detection`; zoom → the fourth level. Map shows every row with `· from`.
  3. Return to `Payment API, inside` (breadcrumb/crumb click), select `Authorization`, press Enter → opens the existing `Authorization, inside`; press it again from the same selection → still one `Authorization, inside` (tree count unchanged).
  4. Select `Payment API` in the root, F2 → rename to `Payment API v2`; its child row still says `Payment API, inside` and the row's `· from` says `Payment API v2` at once.
  5. Reload → the tree, the open diagram and the names are as left.
  6. Select `Payment API v2`, press Delete → the ask names 4 diagrams (child + 3 beneath).
  7. Cancel → storage byte-identical; everything still there.
  8. Delete again, confirm → `Ledger, inside` survives; the four are gone from the tree.
  9. Cmd/Ctrl+Z → the whole subtree returns; the restored diagram ids (read from `JSON.parse(localStorage['sruja'])` — allowed here: verification, not setup) equal the ones captured before deletion; contents equal.
  10. Cmd/Ctrl+Shift+Z → gone again.
  11. Delete the system through the switcher (type the name) → the other system (the welcome example's own system) stands open; Cmd/Ctrl+Z → `Payments platform` restored whole; redo → gone; undo again → restored (leave it standing).
  12. Throughout: the other system's rows, names and counts never change (assert before/after snapshots).
  Extra sections (seeded `localStorage` is fine for these): an 8-deep chain — built through zoom-in in a loop — survives reload, deletes with a count of 7 asked, and comes back whole; the perf-seed `mapSaved()` payments tree — deleting a mid-tree diagram asks the right count and undo restores 30-odd diagrams with ids; clipboard — copy `Payment API` → paste → new id, no inside; cut → paste → same id, inside kept (child intact case); view-only toggle → structural actions refuse.
  Keyboard/focus: after every dialog, the focus rests where the ask came from (assert `document.activeElement`), and Escape cancels.
- [ ] **Step 2: Screenshots** — in the same script (a `--shots` flag), or a sibling `scripts/phase3-shots.mjs`: 1000px and 1440px, light and dark (the theme toggle in More), Map expanded + rail, Properties both states, each ask. Save under `docs/superpowers/screenshots/phase3/`.
- [ ] **Step 3: Run the gates** — `npm run check`, then `npm run smoke:chromium`, `npm run smoke:firefox`, `npm run smoke:webkit`, then `node scripts/phase3-acceptance.mjs` on chromium (and once each on webkit/firefox if the machines allow), then `npm run smoke:perf` (the 300ms level-move margin holds — zoom-in touches `show()` but adds no awaited work to it).
- [ ] **Step 4: Commit** — `git commit -m "test(acceptance): the whole phase 3 story in a browser — build, zoom, rename, delete, undo, redo, and the neighbour that never changed"`

## Spec coverage (Phase 3)

| Instruction item | Task |
|---|---|
| §3 Zoom in: context menu / Properties / Enter-opens / Enter-renames / F2 | 3 |
| §3 no-child: name, collision, packs, empty canvas, open at once, Map beneath, one undoable action | 1, 2, 3 |
| §3 has-child: open existing, contents + viewport kept, no duplicate on rapid clicks, stable Map | 3 |
| §4 Properties: Inside this block, both states, live count, overflow Remove inside diagram, rename rules | 4 |
| §5 creation audit: header menus, context menu, empty states, detail actions, move/duplication | 5 (+3) |
| §6 system management: New / Rename / Delete, `Payments overview`, New system in the empty canvas | 5, 7 |
| §7 cascading deletion: block ask with subtree count, Map Delete diagram, root protection, system ask with typed name, nearest survivor, never-empty store, session undo, no bypass | 6, 7 |
| §8 structural undo/redo: every table row | 2, 3, 6, 7, 8 |
| §9 integrity table | 8 (+1, 2, 6) |
| §11 acceptance scenario | 9 |
| §12 gates, themes, screenshots, 8-deep, large subtree, no new dependencies | 9 (+every task's gate) |

## Deferred (said in the PR, not built here)

- Breadcrumb redesign, URLs, drill-in marker resizing, double-click navigation — Phase 4.
- Review roll-up, migration report UI, cross-tab storage listener, import choices, zoom transitions — Phase 5.
- The header Diagrams menu's full dissolution (design call 12) — owner unanswered; this PR only removes its disconnected creation.
- Move-into-a-system UI for the migration report — Phase 5; `setChildBlock` (now cycle-guarded) is its store path.
