# System Tree Phase 2 (Map Sidebar) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Map tab so it shows exactly one system: a system switcher, a filter box, a stable single-system tree with own and subtree question badges, tree keyboard navigation, and a 48px collapsed rail with tooltips. The description, "Recent" and "Not linked" go.

**Architecture:** A new pure module, `src/io/mapTree.ts`, turns the stored tree from phase 1 (`childrenOf`, `pathOf` in `src/io/systems.ts`) into rows for one system: counts, filter matches, the flattened visible rows, and the key handling. `MapPanel.tsx` becomes a thin view over those rows. Three new components sit beside it: `SystemSwitcher.tsx`, `MapFilter` (inside `MapPanel.tsx`) and `MapRail.tsx`. The store gains three small actions (`openSystem`, `renameSystem`, `showBlockInParent`) and one persisted pref (`mapFolded`, per system). `src/io/systemMap.ts` is left alone, since `src/state/peek.ts` still reads it.

**Tech Stack:** TypeScript (ESM, `.ts` import extensions), React 19, zustand, lucide-react icons, vitest (React rendered with `renderToStaticMarkup`, no jsdom), and the Playwright smoke in `scripts/smoke-webkit.mjs`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-system-scoped-map-navigation-spec.md`, sections "Map sidebar behaviour", "Edge cases" (rows for the Map) and "Acceptance criteria → Map". The design layer `docs/superpowers/specs/2026-12-15-system-scoped-map-navigation-design.md` holds the naming map and calls 5 (Ctrl/Cmd+K) and 8 (the store is never empty). This plan implements spec phase 2 only.

**Branch:** `feat/map-sidebar`, cut from `feat/system-tree` at `deb49cc` or later (PR #123 is not merged yet). Rebase onto `main` once #123 merges.

## Global Constraints

- The Map shows the current system only. The current system is the open diagram's `systemId`, falling back to `lastOpenedSystemId`. No row from another system, ever.
- No diagram appears in more than one row.
- Children are ordered by their parent block's place on the canvas: top to bottom, then left to right (`childrenOf` already does this). Never by recency.
- Opening a diagram never reorders rows and never resets the list's scroll. If the opened row is out of view, scroll the minimum amount: `scrollIntoView({ block: 'nearest' })`.
- Indentation is 12px per level, and stops growing beyond level 8 (spec edge cases).
- Copy, exactly as the spec gives it: placeholder "Filter diagrams"; empty system hint "Zoom into a block to add detail."; no match: "No diagrams match <text>" with a "Clear" button; child row muted text "· from <block name>"; badge "2 · 9" (own · subtree, the second shown only when it differs).
- Keep `role="tree"`, `role="treeitem"`, `aria-level`, `aria-expanded` and `aria-selected`.
- Collapsed rail: 48px wide, no description text, no section labels, no full tree. Every icon has a `title` (full name and question count) and an `aria-label` with the same text.
- House style: plain-English names and comments, `.ts` import extensions. `src/wording.test.ts` bans "pass", "fail" and the like in source, so check every new string. Keep the dark theme and design tokens (`var(--space-*)` and friends in `src/styles/app.css`).
- Never change Review question content, Packs or block types.
- Gate after every task: `npm run check` green. Commit after every task, ending each message with the attribution trailer the session gives.

## Calls this plan makes (for owner review)

1. **The owner filter chips go.** Spec 19's "Filter map by owner" chips are not in the spec's top-to-bottom layout, and the filter box takes their place. The filter does not match owners. Re-adding the chips under the filter box later costs nothing.
2. **The filter matches three things:** the diagram's name, the block it expands (its "from" name), and the labels of the blocks drawn inside it. Only the first two are visible in the row, so only they get highlighted. A row that matches on an inside block alone shows without a highlight.
3. **"New system" and "Rename system" land here, in the switcher.** The spec's layout puts them in the switcher menu, and both are small: New system calls the existing `create(name)`, which already makes a system through `newSystem`. Rename needs one new action. "Delete system", and the row menu's "Delete diagram" (cascading delete with confirmation), stay in phase 3.
4. **The rail's path icons show each diagram's first letter**, not one shared map icon, so the stacked icons can be told apart without hovering.

## Review Focus

- **The open diagram is not in the current system's tree** (a diagram with `systemId: ''` left from between the changes, or a system whose root went missing). Expected: the Map shows that diagram's own system or, failing that, the empty hint, and never throws or shows rows from another system. Pinned by Task 3's stray-diagram test.
- **A filter typed, then a diagram opened from the filtered list.** Expected: the filter stays, the opened row stays visible and selected, and its ancestors stay shown. Pinned by Task 1's `visibleRows` test with both `matches` and `current`.
- **Folded state names a diagram that was since removed or moved to another system.** Expected: the stale id is ignored and nothing crashes. Pinned by Task 2's prefs test.
- **A system name with one word, emoji or leading spaces** in the rail's initials. Expected: "Payments" → "PA", "  orders api " → "OA", "🚀 Launch" → "🚀L" (split by code point, never half a surrogate pair). Pinned by Task 1's `initialsOf` test.
- **Ctrl/Cmd+K while the rail is collapsed, or on the Blocks tab.** Expected: system search opens as it does today (design call 5). Only a visible Map filter takes the key. Pinned by Task 7's smoke step.

---

### Task 1: The tree for one system — rows, counts, filter, keys

**Files:**
- Create: `src/io/mapTree.ts`
- Test: `src/io/mapTree.test.ts`

**Interfaces:**
- Consumes: `childrenOf(diagramId, diagrams)` and `pathOf(diagramId, diagrams)` from `src/io/systems.ts`; `RowFacts` from `src/io/systemMap.ts`; `StoredDiagram` from `src/io/storage.ts`.
- Produces:
  ```ts
  export type TreeRow = {
    id: string, name: string, level: DiagramLevel | undefined,
    /** The label of the block in the parent this diagram expands; null for the root. */
    from: string | null,
    own: number,          // this diagram's open questions
    total: number,        // own + every diagram beneath
    checked?: DiagramChecked, stale?: boolean,
    /** Labels of the blocks drawn inside, for the filter only. */
    inside: string[],
    children: TreeRow[],
  }
  export type VisibleRow = { row: TreeRow, depth: number, parent: string | null, matched: boolean }
  export function systemTreeOf(diagrams: readonly StoredDiagram[], rootId: string, facts: (diagram: StoredDiagram) => RowFacts): TreeRow | null
  export function filterMatches(root: TreeRow, text: string): ReadonlySet<string>      // ids matching, case-insensitive substring; empty text → empty set
  export function visibleRows(root: TreeRow, folded: ReadonlySet<string>, options?: { matches?: ReadonlySet<string> | null, current?: string | null }): VisibleRow[]
  export function treeKey(rows: readonly VisibleRow[], at: string, key: string, folded: ReadonlySet<string>): { cursor?: string, toggle?: string, open?: string } | null
  export function typeahead(rows: readonly VisibleRow[], at: string | null, typed: string): string | null
  export function initialsOf(name: string): string
  export const INDENT_PX = 12
  export const INDENT_LEVELS = 8
  export function indentOf(depth: number): number   // Math.min(depth, INDENT_LEVELS) * INDENT_PX
  ```

- [ ] **Step 1: Write the failing tests** in `src/io/mapTree.test.ts`, building `StoredDiagram`s with `stored` and `node` from `src/testing/fixtures.ts`, and a `facts` stub that reads `own` counts from a map:
  - `systemTreeOf`: root `top` with blocks `api` at (0,200) and `db` at (0,0); children `api-in` (parent `{top, api}`) and `db-in` (parent `{top, db}`). Expect root `children` ids `['db-in', 'api-in']` (top to bottom). `from` is the block's label (`'Payment API'`) for a child and `null` for the root. With own counts `top:2, db-in:3, api-in:4` and a grandchild under `api-in` with 1: `root.total === 10` and `api-in.total === 5`.
  - `systemTreeOf` returns `null` when `rootId` is not among the diagrams.
  - `filterMatches(root, 'ledger')` matches a diagram named "Ledger, inside", a diagram whose `from` is "Ledger", and a diagram with a block labelled "ledger db" inside. Matching ignores case. `filterMatches(root, '  ')` is empty.
  - `visibleRows`: with `folded = {'api-in'}` the grandchild is hidden. With `matches = {grandchild}` every ancestor of the grandchild shows even though `api-in` is folded, and `db-in` is hidden. With `matches` set and `current: 'db-in'`, `db-in` stays visible though it does not match. `matched` is true only on the matching rows.
  - `treeKey`: ArrowDown/ArrowUp move the cursor and clamp at the ends. ArrowRight on a folded parent → `{ toggle }`; on an open parent → `{ cursor: firstChild }`; on a leaf → `null`. ArrowLeft on an open parent → `{ toggle }`; on a child → `{ cursor: parent }`. Enter → `{ open: at }`. Home/End → the first and last rows.
  - `typeahead`: rows "Orders", "Payments", "Payouts". From "Orders", typing `'pa'` → "Payments". From "Payments", typing `'p'` → "Payouts" (the search starts after the cursor and wraps). No match → `null`.
  - `initialsOf`: "Payments platform" → "PP", "Payments" → "PA", "  orders api " → "OA", "🚀 Launch" → "🚀L", "" → "?".
  - `indentOf(3) === 36`, `indentOf(8) === 96`, `indentOf(12) === 96`.
- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/io/mapTree.test.ts`. Expected: FAIL, because the module does not exist.
- [ ] **Step 3: Implement `src/io/mapTree.ts`.** `systemTreeOf` recurses with `childrenOf`. Guard against cycles with a visited set, even though the checker forbids them. `from` is the parent block's `label` from `parent.model.nodes`, falling back to the block id. `initialsOf` splits on whitespace with `Array.from` per word, so code points stay whole. One word gives its first two code points; two or more give the first code point of the first two words; the result is upper-cased.
- [ ] **Step 4: Run to verify they pass** — `npx vitest run src/io/mapTree.test.ts`, then `npm run check`.
- [ ] **Step 5: Commit** — `git add src/io/mapTree.ts src/io/mapTree.test.ts && git commit -m "feat(map): the tree of one system as rows, with counts, filter and keys"`

### Task 2: Store — open a system, rename it, show a block in its parent, folded rows per system

**Files:**
- Modify: `src/state/diagrams.ts` (add to `DiagramsState` and `createDiagramsState`; add the exported helper `currentSystemId`)
- Modify: `src/state/ui.ts` (`mapFolded`, `setMapFolded`), `src/state/prefs.ts`, `src/io/storage.ts` (`Prefs.mapFolded`)
- Test: `src/state/diagrams.test.ts`, `src/state/prefs.test.ts`

**Interfaces:**
- Consumes: `systemsKept()`, `diagramsKept()`, the internal `show(model, diagram, saved, arrival)` with `arrival.pick` (`src/state/diagrams.ts:384`), `create(name)`.
- Produces:
  ```ts
  // DiagramsState gains:
  openSystem: (systemId: string) => Promise<void>       // opens lastOpenedDiagramId if kept in that system, else rootDiagramId
  renameSystem: (systemId: string, name: string) => void // trimmed; empty → "Untitled system"; unique among systems via uniqueNameInSystem; bumps updatedAt
  showBlockInParent: (diagramId: string) => Promise<void> // opens parent.diagramId with the parent block picked; no-op on a root
  // exported helper:
  export function currentSystemId(): string | null       // open diagram's systemId if non-empty and kept, else lastOpenedSystemId if kept, else null
  // Prefs and UiState gain:
  mapFolded?: Record<string, string[]>                  // Prefs: systemId → folded diagram ids
  mapFolded: Record<string, string[]>; setMapFolded: (systemId: string, ids: readonly string[]) => void   // UiState
  ```

- [ ] **Step 1: Write the failing tests.**
  - `openSystem`: two systems, where `s2.lastOpenedDiagramId = 'b-child'`. `await openSystem('s2')` leaves `useDiagrams.getState().id === 'b-child'`. If `b-child` has since moved to `s1`, or is gone, it opens `s2`'s root. An unknown system id changes nothing.
  - `renameSystem('s1', '  Billing ')` stores "Billing". `renameSystem('s1', '')` stores "Untitled system". Renaming to another system's name in a different case gives " (2)". The root diagram's name is unchanged.
  - `showBlockInParent('api-in')` opens `top` with `useUi.getState().selected.nodes` equal to `['api']`. On a root, nothing changes.
  - `currentSystemId()` follows the open diagram. With the open diagram's `systemId === ''`, it returns `lastOpenedSystemId`.
  - prefs round trip: `mapFolded: { s1: ['x'] }` survives `prefsOf`/`uiPrefsOf` (`src/state/prefs.ts`). A missing `mapFolded` reads as `{}`.
- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/state`. Expected: FAIL, because the actions are not defined.
- [ ] **Step 3: Implement.** `renameSystem` writes through the same guarded write path as the other structural actions (`guardTree`), and updates `listing`. `showBlockInParent` reads the parent from `settled()` and calls `show(parent.model, parent, saved, { pick: blockId })`. Persist `mapFolded` like `seenDiagrams`: written only when non-empty.
- [ ] **Step 4: Run** `npx vitest run src/state` (PASS), then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(map): open a system, rename it, show a block in its parent, keep folded rows per system"`

### Task 3: MapPanel — the single-system tree

**Files:**
- Modify: `src/panels/MapPanel.tsx` (rewrite the body; keep the export name and props `{ diagrams?, focus? }`, since tests and static pages pass them)
- Modify: `src/panels/panels.css` (`.map-tree__*`: ellipsis on `.map-tree__name`, muted `.map-tree__from`, `.map-tree__total`, a hover-revealed `.map-tree__more`)
- Test: `src/panels/MapPanel.test.tsx` (replace the tests about Recent, Not linked, owner chips and system groups)

**Interfaces:**
- Consumes: Task 1 (`systemTreeOf`, `visibleRows`, `treeKey`, `typeahead`, `indentOf`); Task 2 (`currentSystemId`, `openSystem`, `showBlockInParent`, `mapFolded`/`setMapFolded`); `factsOf` from `src/io/systemMap.ts`; `rename(name, id)` from the store.
- Produces: `MapPanel` renders `<div className="map-panel">` → `[SystemSwitcher slot] [MapFilter slot] <ul role="tree" aria-label={systemName}>`. Tasks 4 and 5 fill the slots. Each row is `<li role="treeitem" aria-level={depth + 1} aria-expanded aria-selected data-id={id}>`.

- [ ] **Step 1: Write the failing tests** (static markup, set up the way `MapPanel.test.tsx` does today with `savedWith`, `stored` and `systemRecord`):
  - **Two systems:** with the open diagram in `s1`, the markup contains `s1`'s diagram names and none of `s2`'s. After `await open('<s2 diagram>')`, the reverse is true.
  - **One row per diagram:** every id appears once as a `data-id` in the markup.
  - The markup has no "Recent", no "Not linked", no "The diagrams of this system" hint and no `Filter map by owner` group.
  - A child row has `· from Payment API`. A parent with own 2 and subtree 9 shows `2` and a muted `9`. A row whose own count equals its subtree count shows one number. Zero shows no badge.
  - `aria-level="1"` on the root and `"2"` on its children. `aria-selected="true"` on the open diagram only.
  - The open diagram's ancestors are expanded even when `mapFolded` lists them.
  - A depth-10 chain gives `padding-inline-start` with `96px` on rows at level 9 and beyond.
  - **System with one diagram:** shows the root row and "Zoom into a block to add detail."
  - **Stray diagram** (the open diagram has `systemId: ''`, with no `lastOpenedSystemId`): no throw, no rows from other systems, and the empty hint shows.
- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/panels/MapPanel.test.tsx`.
- [ ] **Step 3: Implement the rewrite.**
  - Rows come from `systemTreeOf(diagramsWithLive(...).filter(d => d.systemId === systemId), system.rootDiagramId, facts)`. Memoize on `[diagrams, openId, systemId]`.
  - Folded state comes from `mapFolded[systemId]`, minus the ids in `pathOf(openId)`.
  - Roving `tabIndex`. A `useEffect` on the cursor moves DOM focus to the row line, but only while focus is already inside the tree, so opening from the canvas never steals focus.
  - A `useEffect` on `openId` calls `scrollIntoView({ block: 'nearest' })` on the current row. No other code touches the scroll.
  - `onKeyDown` routes through `treeKey`. Printable single characters feed `typeahead`, with a 500ms buffer kept in a ref.
  - The row "…" button and `onContextMenu` open a small menu: Open, Rename, and Show block in parent (hidden on the root). Rename swaps the name for an input that calls `rename(name, id)` on Enter or blur, and cancels on Esc.
  - Keep the level label, the stale "90d+" marker and the lighter "unseen" type. Drop `shared`.
  - Truncate the name with an ellipsis, and put the full name in `title`.
- [ ] **Step 4: Run** `npx vitest run src/panels/MapPanel.test.tsx` (PASS), then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(map): one system's tree, ordered by the canvas, with own and subtree counts"`

### Task 4: The filter box and Ctrl/Cmd+K

**Files:**
- Modify: `src/panels/MapPanel.tsx` (a `MapFilter` component, plus `export function focusMapFilter(): boolean`)
- Modify: `src/canvas/keyboard.ts` (the Ctrl/Cmd+K branch near line 410)
- Modify: `src/panels/panels.css` (`.map-filter`, `mark.map-tree__hit`)
- Test: `src/panels/MapPanel.test.tsx`, `src/canvas/keyboard.test.ts`

**Interfaces:**
- Consumes: Task 1 `filterMatches` and `visibleRows(..., { matches, current })`.
- Produces: `<input id="map-filter" type="search" placeholder="Filter diagrams" aria-label="Filter diagrams">`, and `focusMapFilter(): boolean`. It focuses `#map-filter` when it exists and is visible (`offsetParent !== null`), and returns whether it did.

- [ ] **Step 1: Write the failing tests.**
  - MapPanel rendered with an initial filter (add the optional prop `filter?: string` for tests and static pages): `'ledger'` shows the matching rows and their ancestors, hides the rest, and wraps the match in the visible name in `<mark class="map-tree__hit">`.
  - `'zzz'` shows `No diagrams match zzz` and a `Clear` button, and no `role="tree"` rows.
  - `keyboard.test.ts` checks this branch by matching the source text (see its test at line 55). Extend that regex: inside `if (key === 'k')`, after the presenting and sheet guards, `if (focusMapFilter()) return` comes before `setSearchOpen(true)`.
  - `focusMapFilter` in `MapPanel.test.tsx`, with `globalThis.document` stubbed to `{ getElementById }`: given an element whose `offsetParent` is non-null, it calls `focus()` and returns true. Given null, or an element with a null `offsetParent`, it returns false. Restore `document` afterwards.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** Esc in the box clears it; a second Esc on an empty box blurs it. The filter's text is component state: it resets when the system changes and stays when a diagram is opened. The Ctrl/Cmd+K branch tries `focusMapFilter()` first, after the existing presenting and sheet guards, and falls back to `setSearchOpen(true)`.
- [ ] **Step 4: Run** the two test files (PASS), then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(map): filter the tree by name, from-block and inside blocks; Ctrl/Cmd+K focuses it on the Map"`

### Task 5: The system switcher

**Files:**
- Create: `src/panels/SystemSwitcher.tsx`
- Modify: `src/panels/MapPanel.tsx` (render it at the top), `src/panels/panels.css` (`.system-switcher*`)
- Test: `src/panels/SystemSwitcher.test.tsx`

**Interfaces:**
- Consumes: `systemsKept()`, `diagramsKept()`, `currentSystemId()`, `openSystem`, `renameSystem`, `create(name)`, `factsOf`.
- Produces:
  ```ts
  export function SystemSwitcher(props: { compact?: boolean, initiallyOpen?: boolean }): JSX.Element
  export type SystemSummary = { id: string, name: string, diagrams: number, questions: number, lastOpened: string }
  export function systemSummaries(systems: Record<string, SystemRecord>, diagrams: readonly StoredDiagram[], questionsOf: (d: StoredDiagram) => number): SystemSummary[]   // sorted by name, case-insensitive
  ```
  `compact` draws the trigger as `initialsOf(name)` (Task 6 uses this). The trigger is a button with `aria-haspopup="menu"`, `aria-expanded`, and `aria-label="System: <name>"`.

- [ ] **Step 1: Write the failing tests.**
  - `systemSummaries` counts diagrams and sums questions per system, and sorts "alpha", "Beta", "gamma" in that order. `lastOpened` comes from `updatedAt`.
  - Rendered with `initiallyOpen`, the markup lists each system's name, "N diagrams" ("1 diagram" for one), and "N open questions" (omitted at 0), then "New system" and "Rename system". The current system has `aria-checked="true"` (`role="menuitemradio"`).
  - With `compact`, the trigger text is "PP" for "Payments platform", and its `title` and `aria-label` hold the full name.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** Choosing a system calls `openSystem(id)` and closes the menu. "New system" and "Rename system" each swap their menu item for an inline text input. New system's input defaults to "Untitled system" and calls `create(name)`; Rename's input defaults to the current name and calls `renameSystem`. Enter confirms; Esc cancels. Esc on the menu closes it, and focus goes back to the trigger. The menu is keyboard-navigable with Up/Down, following `src/canvas/ContextMenu.tsx`. Questions are counted only while the menu is open.
- [ ] **Step 4: Run** (PASS), then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(map): the system switcher, with new and rename"`

### Task 6: The collapsed rail

**Files:**
- Create: `src/panels/MapRail.tsx`
- Modify: `src/panels/Palette.tsx` (when `iconsOnly && paletteTab === 'map'`, render `<MapRail />` in place of `<MapPanel />`, and add the class `palette--rail`)
- Modify: `src/styles/app.css` (`.palette--rail { width: 48px }` and its padding, next to `.palette--compact` at line 1284; hide the header's tab labels and title in the rail)
- Test: `src/panels/MapRail.test.tsx`, `src/panels/Palette.test.tsx`

**Interfaces:**
- Consumes: Task 5 `SystemSwitcher` with `compact`; `pathOf`; `factsOf`; Task 1 `initialsOf`; the Palette's existing `pressHeader` (passed in as `onExpand`).
- Produces: `export function MapRail(props: { onExpand: () => void }): JSX.Element`. It renders `<nav className="map-rail" aria-label="System map">`: the switcher trigger (initials), then one button per diagram on `pathOf(openId)` (root first, current last with `aria-current="page"`), each showing the diagram's first letter, then an expand button with `aria-label="Show the map"`.

- [ ] **Step 1: Write the failing tests.**
  - With the open diagram three levels deep, the rail has exactly three path buttons, in root → current order. Each has `title` and `aria-label` equal to `"<name> · N open questions"`, or `"<name>"` when N is 0. The last one has `aria-current="page"`.
  - The rail contains no `role="tree"`, no `.panel-hint` and no `.palette__category`.
  - `Palette` with `paletteCompact: true` on the Map tab renders `map-rail` and `palette--rail`. On the Blocks tab it renders today's compact palette.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** A path button calls `open(id)`. The expand button calls `onExpand`. Draw every icon at 32×32 inside the 48px column.
- [ ] **Step 4: Run** (PASS), then `npm run check`.
- [ ] **Step 5: Commit** — `git commit -m "feat(map): a 48px rail when the map is collapsed — the system's initials, the way down, and names on every icon"`

### Task 7: Smoke, screenshots, gate

**Files:**
- Modify: `scripts/perf-seed.mjs` (add `export function mapSaved()`: a v3 blob with system "Payments platform", a root with 30 blocks laid out in a column, each with a child named "<block>, inside", one of them called "Ledger"; and a second system, "Chat", with 2 diagrams)
- Modify: `scripts/smoke-webkit.mjs` (a new walk after the history walk, at 1440×900; it runs in the UI smoke, not the perf run)

- [ ] **Step 1: Write the smoke walk**, seeding `mapSaved()` the way the perf walk seeds `perfSaved()`, and asserting:
  - The Map tab has one `[role="tree"]`; none of "Chat"'s diagram names are on the page; there is no "Not linked" and no "Recent".
  - **Stability:** scroll `.palette` to 300px, read the row order (`[role="treeitem"]` `data-id`s), click a visible child row, and wait for the crumb to show its name. `scrollTop` is still 300 (±1), and the row order is unchanged.
  - Type "ledger" in `#map-filter`: the visible rows are the root and "Ledger, inside". Esc brings all 31 back.
  - Ctrl+K (Meta+K on WebKit) with the Map shown focuses `#map-filter`. On the Blocks tab, the same key opens the search dialog.
  - The switcher opens "Chat" and the tree swaps to its 2 rows.
  - **Collapsed:** press the palette header button. `.map-rail` is ≤ 48px wide, every button in it has a non-empty `aria-label` and `title`, and no element in it has `scrollWidth > clientWidth + 1` (nothing clipped).
- [ ] **Step 2: Run** `npm run smoke:chromium`, `npm run smoke:firefox` and `npm run smoke:webkit`. Expected: each ends with "all the checks held", plus the new walk's line.
- [ ] **Step 3: Screenshots** (spec working rules). Run the app with `npm run dev`, load the examples and the map seed, and capture the Map expanded and collapsed, the header, and a drill-in, at 1000px and 1440px wide. Save them under `docs/superpowers/screenshots/phase2/`.
- [ ] **Step 4: Gate** — `npm run check` and `npm run smoke:perf` (the level move must stay under its 300ms margin).
- [ ] **Step 5: Commit** — `git commit -m "test(smoke): the map shows one system, keeps its place, filters, and folds to a rail"`

## Spec coverage (phase 2)

| Spec item | Task |
|---|---|
| System switcher (list with counts and last opened, New, Rename; choosing opens last opened or the root) | 2, 5 |
| Filter: name and block name, ancestors kept, highlight, Esc clears; no-match message and Clear | 1, 4 |
| Tree: root first, children nested, "from" text | 1, 3 |
| Remove description, Recent, Not linked | 3 |
| Rows: ellipsis and tooltip, badge "2 · 9", disclosure, expansion per system, current only selected, ancestors auto-expand, canvas order, "…" and right-click menu | 1, 2, 3 (Delete diagram in phase 3) |
| Stability: no reorder, no scroll reset, nearest scroll | 3, 7 |
| Keyboard and ARIA, typeahead, Ctrl/Cmd+K | 1, 3, 4 |
| Collapsed rail, 48px, initials, path icons, tooltips and aria-labels, no full tree | 6, 7 |
| Edge cases: indent 12px capped at 8; single-diagram hint; filter matches nothing | 1, 3, 4 |
| Acceptance → Map (all six boxes) | 3, 4, 6, 7 |
