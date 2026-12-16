# System navigation Phase 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Navigating a large architecture feels effortless — every diagram shows where it belongs (hierarchy breadcrumb + Up), how the user got here (browser history), how to get back, and resumes at the saved view, all synchronized through one navigation funnel and the `?system=&diagram=` URL.

**Architecture:** Stored parent pointers stay the single source of truth; the trail becomes derived-from-path by default. `show()` remains the one landing funnel and gains an explicit per-call history policy (`push`/`replace`/`none`) and optional viewport, replacing the `placing` suppression flag. Browser history entries gain system identity and the address; a pure resolver (`src/io/navLink.ts`) decides what an incoming `?system=&diagram=` lands on. Breadcrumb, Up, markers and double-click all call the same nav actions.

**Tech Stack:** React 19, zustand, @xyflow/react, vitest (no jsdom), Playwright (scripts/). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-system-scoped-map-navigation-spec.md` + `-design.md` (pinned at `54d2ee5`, absent from current tips — recover with `git show 54d2ee5e44:docs/superpowers/specs/…`), plus the product owner's Phase 4 handoff (2026-12-16). Prior plan: `docs/superpowers/plans/2026-12-16-system-tree-phase3.md`.

## Global Constraints

- Preserve Phase 1–3 regression tests; all quality gates green: `npm run check`, `smoke:chromium`, `smoke:firefox`, `smoke:webkit`, `smoke:perf`, `node scripts/phase3-acceptance.mjs`, plus new `npm run acceptance:phase4`.
- No new dependencies; keep design tokens, dark theme, and the split store modules (`diagramNav`/`navHistory`/`diagramShare`/`diagramFiles`) and CSS modules.
- `src/wording.test.ts` bans "compliant/pass/fail/failure" in non-test source — use "ok", "rejected write", "kept".
- Navigation must never add a content or structural undo step; Ctrl/Cmd+Z stays edit history, Alt+←/→ and browser Back stay navigation. Failed/rejected saves leave the active diagram, live model, listing, structural history and now also the **URL and browser history** unchanged.
- Keep Phase 5 out: review roll-up, status-bar system totals, new Info questions, migration reporting, cross-tab sync, import-choice redesign, zoom animation.
- Preserve: presentation/recording routing through `openFromMarker`, stand-in markers and missing-original behavior, peek (hover rest 400ms, long-press 500ms, Space), Shift+U, Ctrl/Cmd+K, connect-tool Enter, the 48px rail, per-system fold persistence, Map filter reset on system switch, share encryption (keys in the hash, never in query/state/logs), `fileIdOf`/`localIdOf`, `present=1`, example links.
- Trail persistence in `Saved` stays written (older-blob compatibility) but is no longer the read source: trail is derived from parent pointers.

## Review Focus

1. **A rejected save during any navigation must not move the URL, must not add a history entry, and must not leave the browser-move suppression set** (today `beginBrowserMove()` + a failed `show` leaks the flag and swallows the next push). Test: force `setItem` to throw, call `zoomIn`/`up`, assert `history.length` and address unchanged, then a normal `open` still pushes exactly one entry (Task 1, Task 2).
2. **Rapid double activation** (double-click marker, Enter+click, two Map rows) must land once and push exactly one entry; a stale in-flight landing must not overwrite a newer one. Test: overlapping `open` calls land on the last target with one entry (Task 1, acceptance step 11).
3. **Revisiting a child through any path** (marker, Enter, Map, Properties, URL, Forward) restores its saved view — no second fit, no recenter; only a never-visited diagram fits (min zoom 0.6). Test: saved 0.2 zoom survives zoomIn-revisit, up-then-return, and reload (Task 3, acceptance step 10).
4. **A stale history entry naming a deleted diagram** must not resurrect it: nearest surviving ancestor from the entry's trail, else system fallback, toast, address replaced, no loop. Test: delete visited child, pop its entry, assert ancestor open + canonical address; undo/redo of deletions replace (never push) entries (Task 2, acceptance step 9).
5. **Narrow window / phone and low zoom**: breadcrumb keeps Up + current location + ancestor access when collapsing; marker hit area ≥24×24 screen px at 20% zoom and never clipped or covered. Test: marker rect measurement in acceptance step 2; breadcrumb render tests with `narrow` (Task 5, Task 7).

---

### Task 1: Navigation semantics — explicit history policy, system identity, path-derived trail, structural Up

**Files:**
- Modify: `src/state/navHistory.ts`, `src/state/diagramNav.ts`, `src/state/diagrams.ts` (`Arrival` ~:102, `show` ~:587–664, `goBack` :667–680, `adopt` :795–806, `zoomIn` :985–1050, `move` :1072), `src/state/structural.ts` (:174–180), `src/App.tsx` (:85–89), `src/io/systems.ts` (add helper)
- Test: `src/state/navHistory.test.ts`, `src/state/navPhase4.test.ts` (new), updates to `src/state/navBugs.test.ts`, `src/state/structural.test.ts`

**Interfaces:**
- Produces: `type HistoryPolicy = 'push' | 'replace' | 'none'` (navHistory.ts); `NavEntry` gains `systemId?: string`; `Arrival` gains `history?: HistoryPolicy` (default `'push'`) and `viewport?: Viewport | null`; `stopsTo(diagramId: string, diagrams: readonly StoredDiagram[]): Stop[]` in io/systems.ts (root-first stops built from `pathOf` + each non-root's `parent.blockId`); `remember(entry, replace?)` writes address `?system=&diagram=`; `beginBrowserMove`/`isPlacing` **removed**; `historyTo(id, trail, pick?, options?: { history?: HistoryPolicy; viewport?: Viewport | null })` defaults `history: 'none'`; `up()` navigates to `parent` structurally; `open(id, options?: { pick?: string | null })`.
- Consumes: existing `pathOf`, `childOfBlock` (io/systems.ts), `viewToShow` (io/diagrams.ts), `useDiagramsKept`.

- [ ] **Step 1: Write the failing tests** (`src/state/navPhase4.test.ts`, seed like `src/state/reviewer.test.ts`'s `seedWorld`):

```ts
it('up opens the structural parent even when the trail does not name it', async () => {
  // seed: Payments system; open 'Ledger' (a child of root) via open(), then open 'Fraud detection, inside'
  // (deep child) via open() — no visit trail connects them.
  await now().open('fraud')
  await now().up()
  expect(now().id).toBe('authorization')          // parent of fraud
  expect(now().trail.map((s) => s.diagram)).toEqual(['top', 'payment-api']) // path-derived
})

it('up is nothing at the root', async () => { /* seedWorld; await up(); expect(now().id).toBe('top') */ })

it('open derives the trail from parents, not visits', async () => {
  await now().open('fraud')
  expect(now().trail.map((s) => s.diagram)).toEqual(['top', 'payment-api', 'authorization'])
})

it('a browser pop restores without pushing, an undo restore replaces', async () => {
  // spy: wrap history.pushState count; run historyTo(...) (pop-style, default none) → 0 pushes;
  // structural-style historyTo(id, trail, null, { history: 'replace' }) → 0 pushes, address rewritten
  // open('x') → exactly 1 push
})

it('a landing the keeper refuses leaves the address and the stacks alone', async () => {
  // storage.setItem throws; await now().open('fraud') → id unchanged, pushState not called;
  // then restore setItem; await now().open('fraud') → exactly 1 push (no leaked suppression)
})

it('overlapping lands settle on the last one and push once', async () => {
  // fire open('a') and open('b') without awaiting; await both; final id 'b', exactly 1 push entry for it
})
```

- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/state/navPhase4.test.ts` (expect: `up` lands on trail-parent today / `history` option missing / address untouched helpers missing).
- [ ] **Step 3: Implement**
  - `io/systems.ts`: `stopsTo` — `pathOf(...)` mapped to `Stop`s (`block: diagram.parent?.blockId ?? null`).
  - `navHistory.ts`: add `systemId` to `NavEntry`; `remember` writes `{ id, trail, pick, systemId }` **and** the address via `addressFor` (Task 2 owns `navLink.ts` — until then write state only behind the new policy flag so Task 1 is self-contained: remember takes `address?: string`). Delete `placing`/`beginBrowserMove`/`isPlacing`; update `navHistory.test.ts` accordingly.
  - `diagrams.ts`: `Arrival` gains `history?: 'push' | 'replace' | 'none'` + `viewport?: Viewport | null`; `show` computes `trail = arrival.trail ?? stopsTo(diagram.id, saved.diagrams)`, `viewport: arrival.viewport !== undefined ? arrival.viewport : arrival.whole ? null : viewToShow(diagram)`, and calls `remember({ id: diagram.id, trail, pick, systemId: diagram.systemId }, arrival.history === 'replace')` only when `arrival.history !== 'none'`.
  - Policy table → call sites: `adopt` replace (pass the open diagram's `systemId`, read from storage); `open`/`openFrom`/`up`/`zoomIn`/`move`/`goBack` push (default); `create` push; `importModel`/`openBundle`/`importMany`/`duplicateSystem` replace; `deleteSystem`/`takeAway` landings replace; presentation `enterDiagram`/`leaveDiagram`/`returnByMarker`/`moveTo` and `recordInto`/`recordBackUp`/`stopRecording` `history: 'none'` (presenting/recording camera moves never write history).
  - `diagramNav.ts`: `up` → read `settled()`'s current diagram `parent`; none → return; else `show(parent.model, parent, saved, { pick: parent.blockId, history: 'push' })` (trail derives). `open(id, { pick })` forwards pick. Extend the `switching` latch to `open` and `up` (overlapping asks settle on the last: queue, don't drop — keep a `latest` target and re-run once). `historyPop` no longer uses `beginBrowserMove` — `historyTo` default `'none'` covers it; `historyTo` gains `options` forwarded into `show` (`viewport` for structural restores).
  - `structural.ts`: `applyStep` calls `historyTo(spot.id, spot.trail, undefined, { history: 'replace', ...(spot.viewport !== null ? { viewport: spot.viewport } : {}) })` and the `setViewport` post-call is removed (one camera move, no jump).
  - `App.tsx` popstate handler unchanged in shape (`historyPop(event.state)`).
- [ ] **Step 4: Run `npx vitest run src/state` — all green** (fix `navBugs`/`navHistory` expectations that pinned the old flag semantics).
- [ ] **Step 5: Commit** — `git commit -m "feat(nav): one landing funnel with an explicit history policy and a structural Up"`

### Task 2: URL synchronization — pure resolver, address in remember, startup routes, stale entries

**Files:**
- Create: `src/io/navLink.ts`
- Modify: `src/state/navHistory.ts` (remember writes address), `src/io/startup.ts` (`followPageLinks`, `wayBackTo` → structural trail), `src/state/diagramNav.ts` (`historyPop` stale fallback), `src/io/share.ts` (`linkTo` strips local query), `src/App.tsx` (capture incoming search before adopt)
- Test: `src/io/navLink.test.ts` (new), `src/state/navHistory.test.ts`, `src/io/startup.test.ts` updates

**Interfaces:**
- Produces (navLink.ts, all pure):
  - `type LocalRoute = { systemId: string | null; diagramId: string | null }`
  - `localRouteIn(search: string): LocalRoute | null` — null when neither param present.
  - `landingFor(route: LocalRoute, saved: Saved): { systemId: string; diagramId: string; stale: boolean } | null` — table from the handoff §5: both valid + belonging → exact; system-only/mismatched/missing-diagram → that system's `lastOpenedDiagramId` else root; diagram-only → derive its system, else fall through to unknown; neither/unknown system → `lastOpenedSystemId`'s last-opened/root, `stale: true` (the caller toasts); no local data → null (startup's fresh() already handled it).
  - `addressFor(pathname: string, search: string, hash: string, systemId: string, diagramId: string): string` — set `system`/`diagram`, preserve every other param, the path and the hash.
- Consumes: `systemRecordOf`/`rootOf` equivalents via `saved.systems` + `parent === null` (io/systems.ts), `Saved.lastOpenedSystemId`.

- [ ] **Step 1: Write the failing tests** (`src/io/navLink.test.ts`) — one per resolver row: both-ids-valid; valid-system-only; diagram-from-another-system (never follows into the other system); neither resolves; malformed values (`?system=<script>`); diagram-only deriving its system; no params → null. Plus `addressFor` preserving unrelated params (`?foo=1`), path and hash. Plus in `navHistory.test.ts`: `remember` produces `location.pathname + '?system=s1&diagram=child'`-style addresses and `entryOf` accepts old states without `systemId`.
- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/io/navLink.test.ts` (module missing).
- [ ] **Step 3: Implement** per signatures above (pure functions, plain URLSearchParams; `encodeURIComponent` the ids; never display names).
- [ ] **Step 4: Wire it**
  - `remember` calls `addressFor(location.pathname, location.search, location.hash, entry.systemId ?? '', entry.id)` behind its push/replace — only when `systemId` is non-empty (entries without one keep today's address-only behavior).
  - Startup (in `followPageLinks`, after share and example return `{ opened: false }`): read `localRouteIn(search)`; null → normal restore (adopt already replaced the entry with the saved-open diagram and canonicalized the address). Non-null → `landingFor` against the adopted saved; when the landing differs from the open diagram, `open(it, { history: 'replace' })`; `stale` → toast `'That diagram isn't in this browser.'`; then canonicalize the address once (replaceState). A deleted target whose ancestor is known: prefer the nearest surviving ancestor from the stored trail before the system fallback (walk `stopsTo` of the requested diagram's system root if the diagram itself is gone — use the saved `open` id's path when the route names no survivor).
  - `historyPop` (diagramNav.ts): when `entryOf` gives an id no longer kept, walk `entry.trail` innermost→outermost for the nearest survivor → `historyTo(survivor, trail.slice(0, i + 1), null, { history: 'replace' })` + toast `'That diagram isn't in this browser.'`; none survive → current system root or `lastOpenedSystemId` fallback, same toast. Never push; never loop (the replaced address names the survivor).
  - `wayBackTo` (startup.ts): derive from `stopsTo(pick.id, remaining)` instead of the saved visit trail.
  - `linkTo` (io/share.ts): build from `origin + pathname` and a search with `system`/`diagram` removed (never leak the local route into share links); keep `example`-param behavior untouched.
- [ ] **Step 5: Run `npx vitest run` — green; commit** — `feat(nav): local ?system=&diagram= addresses with a pure resolver and stale-entry recovery`

### Task 3: Viewport restoration — saved views on revisit, 0.6 floor on first fit, selection on Up

**Files:**
- Modify: `src/state/diagramNav.ts` (`openFrom` :51–55), `src/state/diagrams.ts` (`zoomIn` :1006, :1045), `src/canvas/Canvas.tsx` (`initialFitOptions` :418–436 → extract pure helper), `src/canvas/focus.ts` (add the first-fit options constant)
- Test: `src/state/navPhase4.test.ts` additions, `src/canvas/fitOptions.test.ts` (new, pure)

**Interfaces:**
- Produces: `firstFitOptions(presenting: boolean): FitViewOptions` exported from focus.ts — `{ padding: withFootRoom(FIT_ROOM), maxZoom: 1, minZoom: 0.6 }` when not presenting (the 0.6 floor applies **only** to the automatic first-open fit; presentation and manual zoom limits untouched: `ZOOM_LIMITS` stays 0.2–2.5). Canvas `useState(() => firstFitOptions(presenting))`.
- Consumes: `viewToShow` — drill-ins pass `whole: viewToShow(target) === null`.

- [ ] **Step 1: Write the failing tests**
  - `fitOptions.test.ts`: not-presenting → `minZoom === 0.6`, `maxZoom === 1`; presenting → unchanged room-for options (no 0.6 floor).
  - `navPhase4.test.ts`:
```ts
it('revisiting a child restores its saved view instead of fitting anew', async () => {
  // zoomIn('api'); set viewport { x: 90, y: 70, zoom: 0.2 }; settle; back();
  // await zoomIn('api') → now().viewport equals the saved { zoom: 0.2, ... } (within 1e-6), not null
})
it('a first visit has no saved view (the canvas fits)', async () => {
  // zoomIn on a childless block → new child; now().viewport === null
})
it('up restores the parent view and names the owning block', async () => {
  // seedWorld with viewport saved on 'top'; open child; up() → viewport === saved, pick === 'api'
})
```
- [ ] **Step 2: Run to verify they fail** — today `zoomIn`/`openFrom` pass `whole: true` unconditionally → revisit viewport is null.
- [ ] **Step 3: Implement** — `openFrom` and both `zoomIn` landings: `whole: viewToShow(target) === null` (new children have no stored view → still fit); `firstFitOptions` in focus.ts, used by Canvas's `initialFitOptions` state (both branches — resize-subscriber update keeps the same floor for non-presenting).
- [ ] **Step 4: Run tests green; `npx vitest run` full suite; commit** — `feat(canvas): saved views survive revisits; first-open fit keeps labels readable (min zoom 0.6)`

### Task 4: Breadcrumb and Up — hierarchy-derived header, ellipsis menu, Alt+↑

**Files:**
- Modify: `src/panels/Toolbar.tsx` (Trail rewrite :92–157, Up button), `src/panels/SystemSwitcher.tsx` (accept `className` passthrough for the breadcrumb segment), `src/panels/DiagramsMenu.tsx` (stays as the current segment's chevron menu), `src/canvas/keyboard.ts` (:166–170 add ArrowUp), `src/styles/app-panels.css` or the topbar styles (crumb/ellipsis/menu styles), shortcuts help sheet (locate via the `?` handler — `aSheetIsOpen`/help UI)
- Test: `src/panels/Toolbar.test.tsx` (new, `renderToStaticMarkup` + `drawnOnce`), `src/canvas/keyboard.test.ts`-style source assertions for Alt+↑

**Interfaces:**
- Consumes: `stopsTo`, `open(id, { pick })` (Task 1), `SystemSwitcher` (existing component, reuse as the system segment), `useDiagramsKept`/`useSystemsKept`, `useNarrowWindow`.
- Produces: breadcrumb rendering contract — `nav[aria-label="The way here"]` › Up button (`aria-label="Open the diagram above"`, `disabled` at root) › SystemSwitcher segment › root crumb › (ellipsis `…` button when ≥5 segments, opening the hidden ancestors root-to-leaf in a popover menu with full names, ArrowUp/Down + Enter + Escape + focus return) › current diagram (DiagramsMenu trigger unchanged, `aria-current="page"`); separators `aria-hidden`.

- [ ] **Step 1: Write the failing tests** (`Toolbar.test.tsx`; mock zustand with `drawnOnce`, seed listing/systems in the stores first):

```tsx
it('derives the way from stored parents, not the visit trail', () => {
  // listing: root, Payment API, Authorization, Fraud detection; open = 'fraud'; trail: [] (arrived by Map jump)
  // renders: system name, 'Payments overview', 'Payment API', 'Authorization', 'Fraud detection' in order
})
it('collapses to System › Root › … › Current at five or more levels', () => { /* 5-deep path → '…' present, hidden ancestors in menu */ })
it('the current diagram is aria-current and keeps its chevron menu', () => { /* aria-current="page", DiagramsMenu trigger present */ })
it('Up is off at the root and on elsewhere', () => { /* disabled at root; enabled one level down */ })
it('each ancestor names the block it leads through in its title', () => { /* title 'Open "Payment API"' etc. */ })
```

Keyboard source test: `src/canvas/keyboard.ts` contains an `ArrowUp` branch inside the Alt-navigation block that calls `up()` and guards `ui.contextMenu || ui.exporting || ui.removing || ui.deleting || ui.detail` (house-style regex assertion).
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement**
  - Trail: `const way = stopsTo(openId, diagramsKept())`; crumbs = system segment (SystemSwitcher, `className="topbar__crumb-system"`) + `way` stops. Crumb click → `void useDiagrams.getState().open(stop.diagram, { pick: pickToward(stop.diagram) })` where `pickToward` = the `parent.blockId` of the next stop below `stop.diagram` on the current path (undefined for the current diagram's own stop — not clickable). Copy-link button stays on the current segment (existing `copyLinkToHere`).
  - Collapse: full = system + way; `> 4` → `[system, root, '…', current]`; the ellipsis opens the hidden middle stops as a menu (reuse the Popover primitive DiagramsMenu uses); `narrow` collapses at `> 2` but always keeps Up + current + the ellipsis (so ancestors stay reachable).
  - Up button: `onClick={() => void useDiagrams.getState().up()}`, disabled when `pathOf(openId).length <= 1`.
  - keyboard.ts: in the Alt block, extend the condition to `key === 'ArrowUp'`; in the branch, ArrowUp (unlike Left/Right) first checks the open-menu/dialog guard (`ui.contextMenu || ui.exporting || ui.removing || ui.deleting || ui.detail`) and calls `up()`; `preventDefault` always (the arrows must never nudge).
  - Shortcuts help: add `Alt + ↑ — open the diagram above` beside the existing Back/Forward row.
- [ ] **Step 4: Tests green + `npm run check`; commit** — `feat(header): hierarchy breadcrumb with Up, ellipsis menu and Alt+ArrowUp`

### Task 5: Drill-in markers — 24×24 screen hit, top-right, count-only badge, double-click opens

**Files:**
- Modify: `src/canvas/nodes/OpensMarker.tsx`, `src/canvas/markSize.ts`, `src/canvas/tools.css` (marker styles :316–373), `src/canvas/present.css` (hit-area ::before :357–377 → unconditional), `src/canvas/nodes/BlockNode.tsx` (:123–146 double-click + marker position class), `src/canvas/nodes/GroupNode.tsx` (:77 double-click), `src/state/peek.ts` (`beneathOf` → direct-child count helper), `src/state/playback.ts` (unchanged routing)
- Test: `src/canvas/nodes/OpensMarker.test.tsx` (new), `src/state/peek.test.ts` additions, source assertions for BlockNode/GroupNode double-click

**Interfaces:**
- Produces: `insideCountOf(child: StoredDiagram | undefined, packsOf): number` in peek.ts (`factsOf(child, packsOf).questions`, cached by `${id}@${savedAt}` — no whole-store map per marker); `markScale` keeps the visual floor (15px) — the **hit** target is CSS: `.opens-marker::before { width: calc(24px / var(--zoom, 1)); height: calc(24px / var(--zoom, 1)); }` always on (not only `pointer: coarse`).
- Consumes: `childOfBlock`, `factsOf`/`openQuestionsOf` (io/systemMap.ts), `openFromMarker` (playback), `useHasInside`.

- [ ] **Step 1: Write the failing tests**
  - `OpensMarker.test.tsx` (drawnOnce mock; seed a system whose root has a block with a child of N open questions):
```tsx
it('shows only the child's own open-question count, and only above zero', () => { /* count 3 → '3' shown, no 'L' levels; count 0 → no count */ })
it('names the child in the label and the tooltip', () => { /* aria-label 'Open "Payment API, inside"' + count mention; title likewise */ })
it('leaves no ordinary marker when the block has no child', () => { /* childless block → no .opens-marker (stand-ins still mark) */ })
```
  - CSS assertion (tools/present.css source): the `::before` hit rule is not inside `@media (pointer: coarse)` and computes `24px / var(--zoom)`.
  - BlockNode/GroupNode source assertions: `onDoubleClick` on the block body routes to `openFromMarker` when `hasInside` (view-only included), to `setRenaming` otherwise, and the marker/badge/rename/port elements stop double-click propagation.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement**
  - Marker → top-right corner (`.opens-marker--corner { right: -9px; top: -9px }`), drawn about its middle as today; the question badge (also top-right) gains a left shift when the block has an inside (`has-inside` class on the block) so the two never overlap; both keep `nodrag`.
  - Hit area: unconditional `::before` sized `calc(24px / var(--zoom, 1))` centred on the button (screen-space ≥24×24 at every zoom; keep the coarse 44px as the touch override).
  - Badge content: count only (`beneath.levels` moves to the tooltip); tooltip `Open "<child name>"` + existing lines for levels/questions; `aria-label` includes the count when positive.
  - Double-click: BlockNode body (`onDoubleClick`) — `if (hasInside) openFromMarker(id) else if (!viewOnly) setRenaming(id)`; GroupNode likewise via `GroupInsideMarker`'s condition; `stopPropagation` on marker/badge/rename-box/quick-add double-clicks; `zoomOnDoubleClick` stays false. No creation path: double-click never calls `zoomIn` on a childless block.
- [ ] **Step 4: Tests green + `npm run check`; commit** — `feat(canvas): drill-in markers you can actually hit, and double-click that opens an existing child`

### Task 6: Sharing compatibility — system identity in links, import landing, URL normalize

**Files:**
- Modify: `src/io/share.ts` (`linkTo`/`linkToHere` add `sys=`), `src/state/linkToHere.ts` (pass the open diagram's system), `src/state/diagramShare.ts` (`openShared` landing resolves `sys`), `src/io/startup.ts` (`linkTargetIn` gain `sys`; `landAt` maps it), `src/state/diagrams.ts` (`importMany` already stamps `prefs.fileIds` — add `localSystemOf` helper or compute via bundle systems)
- Test: `src/io/share.test.ts` additions, `src/state/navPhase4.test.ts` (import landing address), `src/state/linkToHere.test.ts` updates

**Interfaces:**
- Produces: `linkToHere(page, share, at: { diagram, block?, system? })` → hash gains `sys=<encodeURIComponent(system)>` when given; `systemInLink(hash): string | null` beside `linkTargetIn`; `localSystemOf(sysId: string, systems: readonly SystemRecord[], localIdOf: (fileId: string) => string | undefined): string | undefined` — find the bundle SystemRecord with that id, map its `rootDiagramId` through `localIdOf` (the recipient's system id *is* its root's new id).
- Consumes: `importMany`'s re-keying (system id = root diagram's new id), `landAt` (startup.ts:88–102).

- [ ] **Step 1: Write the failing tests**
```ts
it('a share link carries the source system and never the local route', () => {
  // linkToHere('http://x.test/?system=s1&diagram=d1', share, { diagram: 'f1', block: 'b1', system: 's1' })
  // → contains '#s=…&k=…&sys=s1&d=f1&b=b1', search has no system/diagram
})
it('a link without sys still lands (older links)', () => { /* no sys → current first-diagram landing */ })
it('sys resolves to the recipient's imported system, not the sender's id', () => {
  // importMany a bundle whose system s1 → local 'L1'; localSystemOf('s1', bundle.systems, localIdOf) === 'L1'
})
it('a share landing rewrites the address to the imported ids and clears the key', () => {
  // openShared → address '?system=L1&diagram=<main>', no '#s=', no second import on reload (existing clear, now also dropping sys/d/b)
})
```
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement** — extend `linkToHere`/`linkTargetIn` (`sys` param read like `d`/`b`); `openShared`/team path: after `importMany`, resolve `sys` → `localSystemOf`; land in that system (`openSystem` when it differs from the landed one, before `landAt`'s `d`/`b` handling); `takeOutOfAddress` for the share path also drops `sys`/`d`/`b` from the query side? No — they live in the hash; the hash is dropped wholesale already (keepHash=false). Canonical address comes from the landing's `remember(replace)` (Task 1/2). `withoutExample` untouched.
- [ ] **Step 4: Tests green + `npm run check`; commit** — `feat(share): links carry their source system; imports land and address themselves canonically`

### Task 7: Responsive and accessibility pass

**Files:**
- Modify: `src/panels/Toolbar.tsx` (narrow collapse from Task 4 — verify at 1000px), `src/styles/app-panels.css` + topbar/canvas styles (focus-visible, truncation tooltips, rail untouched), `src/panels/MapPanel.tsx` (no behavior change expected — verify selection/scroll/aria survive the trail change)
- Test: Toolbar narrow render test, MapPanel regression suite (existing) stays green

- [ ] **Step 1: Tests** — Toolbar with `narrow` seed: Up + system segment + current always rendered, ellipsis reachable; full names in `title`s; `nav` landmark labelled; separators `aria-hidden`. MapPanel tests unchanged-green pin the stable scroll/order/`aria-selected`.
- [ ] **Step 2: Implement** any CSS/props gaps the tests expose (focus-visible outlines via existing tokens, `text-overflow` with title tooltips, min segment widths).
- [ ] **Step 3: `npm run check`; commit** — `feat(a11y): breadcrumb landmarks, focus and narrow-window collapse`

### Task 8: Browser acceptance, performance, screenshots

**Files:**
- Create: `scripts/phase4-acceptance.mjs` (model on `scripts/phase3-acceptance.mjs`: static server over `dist/` with the traversal guard, isolated fixture seeding, `--shots` flag)
- Modify: `package.json` (`"acceptance:phase4": "node scripts/phase4-acceptance.mjs"`), `docs/superpowers/screenshots/phase4/` (light/dark, 1000px/1440px/narrow, expanded + collapsed Map, deep-breadcrumb menu, low-zoom marker)

- [ ] **Step 1: Build** — `npm run build` (production bundle first).
- [ ] **Step 2: Write the walk** — the handoff's 13 steps §6 verbatim: seed Payments hierarchy + Chat system + 8-block first-open diagram; marker navigation and measured rects at 20/50/100% zoom incl. edge clicks; Up/double-click/Properties/Enter reopen with viewport tolerance; leaf double-click rename, F2, view-only/connect/dialog/inline-input isolation; Ledger→Fraud Map jump with Back/Forward and Alt+Up, Up disabled at root; 8-level ellipsis keyboard walk, ancestor rename reflected, system switcher from header with Map collapsed; Chat↔Payments switch retention (diagram, viewport, folds), single Back after rapid pan; reload of valid/system-only/wrong-system/missing/malformed URLs with canonical addresses; delete + stale history + undo/redo without resurrection or duplicate pushes; 0.6 first-open floor and 0.2 saved zoom across revisit + reload; delayed-loading overlap (final target wins, next nav pushes one); fresh-context share link with block target, no duplicate import, key removal; forced rejected save consistency (URL, hierarchy, undo/redo stacks) and pure navigation adding no undo steps. Assert active diagram id, Map selection, breadcrumb text, URL, selected block, viewport — no source-text assertions, no fixed sleeps.
- [ ] **Step 3: Run** — `SMOKE_BROWSER=chromium|firefox|webkit node scripts/phase4-acceptance.mjs` and `node scripts/phase3-acceptance.mjs` (Phase 3 scenario must still run); `npm run smoke:perf` (300ms level-move budget on the existing fixture).
- [ ] **Step 4: Screenshots** — capture with `--shots` into `docs/superpowers/screenshots/phase4/`.
- [ ] **Step 5: Full gates** — `npm run check`, all three smokes, both acceptance walks; report anything skipped or red explicitly.
- [ ] **Step 6: Commit** — `test(acceptance): phase 4 browser walk, screenshots and performance evidence`

### Task 9: Final review and PR

**Files:** PR description; no code beyond fixes found.

- [ ] **Step 1: Self-review the whole branch** (use a fresh reviewer pass): every handoff §1–§6 requirement mapped to a test or the acceptance walk; policy table row-by-row against call sites; Phase 3 behaviors intact (zoom-in creation, cascading delete + undo, storage-gate contract).
- [ ] **Step 2: PR** — one focused PR from `feat/system-nav-phase4` → `main`: base commit, navigation policy table, tests + results, screenshot links, perf numbers, share-compatibility changes, decisions beyond the spec (listed below), known limitations, acceptance checklist. **Do not merge.**

## Decisions beyond the spec (to restate in the PR)

1. **History policy defaults**: new-system creation pushes one entry (intentional change); import/system-delete/undo-redo landings replace; presentation and recording moves write nothing. Structural undo/redo restore = replace with the recorded viewport passed through `Arrival.viewport` (no second camera move).
2. **Trail is derived, not visited**: `show` defaults `trail` to `stopsTo(...)`; `goBack`'s slicing and history entries still pass explicit trails (recordings keep visit semantics). `Saved.trail` stays written for blob compatibility but is no longer read (`wayBackTo` now derives).
3. **Diagram-only URL routes** derive the diagram's system when it exists locally, else the unknown-target fallback (documented default; the toast text is the spec's "That diagram isn't in this browser.").
4. **Marker position**: top-right per spec; the question badge (also top-right) shifts left when the block has an inside so both stay ≥24px-reachable; the "N levels beneath" figure moves from the badge to the tooltip (badge shows the direct child's own open count only).
5. **Never-visited vs default-looking view**: `viewToShow` keeps treating the default viewport as "no saved view" (fit). A user who deliberately parks at exactly `0,0,1` is indistinguishable from never-moved — accepted, documented.
6. **`linkTo` strips the local `system`/`diagram` query** from outgoing share links (handoff: never retain the local route in outgoing links); older links without `sys` keep landing on the bundle's first diagram.

## Known limitations to declare

- Structural undo/redo history remains session-scoped (Phase 3); browser history survives reload but the undo piles do not — Back after a reload restores the diagram, not the deleted subtree.
- The `placing` flag removal changes `navHistory.test.ts` expectations; `isPlacing` was test-only and is deleted.
- Presentation "still away" markers now read the structural trail, which can only widen correctness (ancestors are always "on the way"); pinned by the existing playback tests.
