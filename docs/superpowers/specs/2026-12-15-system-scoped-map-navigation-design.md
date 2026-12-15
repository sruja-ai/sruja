# System-scoped map navigation — design for this codebase

15 Dec 2026. The product design is
[`2026-12-15-system-scoped-map-navigation-spec.md`](./2026-12-15-system-scoped-map-navigation-spec.md)
(superseding parts of `docs/spec/19-navigate-the-whole-system.md`). This document is the
adaptation layer: how the spec's names land on the real code, what is already built, and
the calls that were made. A builder should read both.

## Intent and why

The Map mixes ~25 diagrams from unrelated systems, links between diagrams break silently,
and the navigation added by spec 19 (breadcrumb, Back, markers) is incomplete enough that
users get stuck. The fix: a stored **System** per software system, a strict tree of
diagrams created only by zooming into a block, and navigation that always shows the way
down, up, and across. Storage stays in the browser.

## Goals, non-goals, anti-goals

As the spec states: one system in the Map at a time; strict tree (one root, one parent per
child); child diagrams exist only via zoom-in; clear down/up/across navigation; stable
list; lossless migration. Non-goals: no canvas editor, block-type, Review-content or Pack
changes; no cloud sync; no per-block alternative views; no cross-system links.
Anti-goal: any state where a diagram exists without a system or a parent.

## Approaches considered

- **A. Stored tree (chosen).** Each diagram stores `systemId` and
  `parent {diagramId, blockId}`; the free-form `opens` field is removed. Invariants are
  enforced at write time by one pure checker. Migration converts `opens` edges into
  parent pointers once. Trade-off: every feature that reads `opens` today must be
  re-pointed (see Constraints), so phase 1 is wide. Benefit: the root cause of the
  observed bugs — a free-form field that can dangle or cross systems — is removed
  structurally, not policed by validation; Map, breadcrumb and markers become simple
  reads; and the clipboard bug (a pasted block keeping its `opens` link) disappears,
  since a pasted block gets a fresh id no child points at. The product owner confirmed
  this approach on 15 Dec 2026.
- **B. Keep `opens` as the link storage.** Derive the tree as spec 19 does and enforce
  the invariants on the `opens` graph at write time. Much smaller phase 1 (share, import
  and search untouched), but the free-form field survives as the root cause, "Not
  linked" can still arise structurally, and the spec explicitly removes the field.
  Rejected.

## Constraints (what the code does today)

- Spec 19 is fully built: Map tab (`MapPanel`), trail breadcrumb, browser Back/Forward,
  drill-in marker, keyboard tree nav, Recent, peek cards, "Appears in", About fields,
  checked stamps. This work revises those, it does not start from nothing.
- **The tree is derived, not stored.** `systemMapOf`/`topOf`/`systemsOf`
  (`src/io/systemMap.ts`) read `ModelNode.opens` alone; the header comment records the
  old decision "nothing new is stored". That decision is reversed by this design.
- Save blob: `Saved = { version: 2, open, prefs, diagrams: StoredDiagram[] }` in
  `src/io/storage.ts` (localStorage key `sruja`; side keys `sruja:previous`,
  `sruja:unreadable`). `StoredDiagram = { id, name, model, viewport, savedAt }` — a flat
  array, no parent, no system.
- `Model.version: 1` is the diagram *file* format (`src/model/schema.ts`, published
  `schema.json`, documented in `docs/diagram-file.md`). Import validates with Ajv
  (`src/io/importExport.ts`); share seals the same bundle.
- Features that consume `opens` today and must be re-pointed: `systemMapOf` and
  `systemsOf` (Map, `DiagramsMenu` grouping), `linkedDiagrams`/`followedDiagrams`
  (save-as, import re-id via `reidentified`, `src/state/diagrams.ts`),
  `AppearsIn` (`Inspector.tsx:549`), peek cards (`src/state/peek.ts`), system search
  (`src/io/systemSearch.ts`), context menu items `open-diagram`/`start-diagram`.
  `standIn` refs (`{diagram, block}`) are a separate field and are unaffected.
- No cross-tab handling exists (`storage` event listener is new work).
- Tests: vitest colocated `*.test.ts(x)`, React rendered with `renderToStaticMarkup`
  (no jsdom), fixtures in `src/testing/fixtures.ts`; Playwright smoke scripts in
  `scripts/` (`npm run check` = oxlint + tsc + vitest + build).
- House style: plain-English names and comments (see any `src/` file and
  `src/wording.test.ts`, which bans some words). Match it; no new dependencies without
  a reason in the PR description.

## Naming map (spec → code)

| Spec | Code today | Becomes |
|---|---|---|
| System container | derived: `systemsOf`, `topOf` (`src/io/systemMap.ts`) | stored `System` record; new module, e.g. `src/io/systems.ts` |
| Diagram list | `Saved.diagrams: StoredDiagram[]` (`src/io/storage.ts`) | gains `systemId`, `parent` on `StoredDiagram`; blob version 2 → **3** |
| Block | `ModelNode` (`src/model/types.ts:12`) | unchanged; ⚠ `Model.blocks` already means custom block *types* (`PaletteEntry[]`) — do not use "blocks" for nodes in new code |
| "Opens: another diagram" | `ModelNode.opens` (`types.ts:29`); UI `OpensField` (`Inspector.tsx:617`, section "Another diagram", `select#block-opens`) | removed; UI replaced by "Inside this block" section |
| Zoom in / create child | `startDetail` (`src/state/diagrams.ts:647`), also `move` (:661); menu items `start-diagram`/`open-diagram` (`src/canvas/contextMenuItems.ts`) | becomes Zoom in: sets `parent`, same system; one undoable action |
| Map sidebar | `MapPanel` (`src/panels/MapPanel.tsx`), tab `useUi.paletteTab: 'map'` (`src/state/ui.ts`) | rebuilt per spec: switcher, filter, single-system tree |
| Description paragraph | `MapPanel.tsx:131` | removed |
| Recent / "Not linked" | `recentDiagrams()` (`diagrams.ts:167`), `SystemMap.unlinked` (`systemMap.ts:37`) | removed from Map; `prefs.recentDiagrams` stays for other uses or is retired |
| Tree data | `MapRow`/`systemMapOf` | new pure tree module over stored parents (children, path, subtree counts) |
| Collapsed rail | palette-wide `palette--compact` (`Palette.tsx:134`); no map rail exists | new 48px map rail with tooltips |
| Breadcrumb | `Trail` (`Toolbar.tsx:93`), `trail: Stop[]` on `useDiagrams` | extended: system segment, "…" collapse, Alt+↑ Up button |
| Back/Up | `back` (:598), `up` (:611), `navHistory.ts`; keys Shift+U, Alt+←/→ (`keyboard.ts:147`) | keep engine; remap keys to spec (Alt+↑); add viewport restore + select origin block |
| Drill-in marker | `OpensMarker.tsx`, `markSize.ts` (counter-scaling exists, floor 15px drawn) | raise to ≥24×24 *hit area* in screen space; wire click; question badge |
| Double-click rename | `BlockNode.tsx:123` → `useUi.setRenaming` → `RenameBox` | double-click opens child when one exists; rename otherwise; F2 always renames |
| Keyboard | `src/canvas/keyboard.ts` — **Enter currently renames** (:169); **Ctrl/Cmd+K opens system search** (:407) | see Calls 5 and 6 |
| Viewport memory | `StoredDiagram.viewport` exists | verify restore-on-open; first open = fit-view ≥0.6 |
| URLs | none for navigation (navHistory pushes state, URL unchanged); `?example=` (`io/exampleLink.ts`), share hash `#s=&k=` (`io/share.ts:71`) | new `?system=&diagram=` sync with pushState/replaceState |
| Share/import bundle | `bundleText` `{diagrams:[{id,name,model}]}` (`io/importExport.ts:161`), `reidentified` re-points links (`diagrams.ts:409`) | bundle gains systems + parent pointers (see Call 3); legacy opens routed through migration resolver |
| Question counts | `openQuestionsOf` (`systemMap.ts:140`), `MapRow.questions`, StatusBar (`StatusBar.tsx:85`), `reviewStats.ts` | subtree roll-ups; system total in status bar; Whole-system Review scope (`Findings.tsx`) |
| Info question on child blocks | rules engine `src/rules/`, Severity `'info'` exists (`rules/types.ts`) | one new Info rule (explicitly specced, so allowed despite the "no Review content changes" rule) |
| Migration | precedent: ad-hoc upgrades in `parseSaved` (`storage.ts:92`, single-diagram upgrade :104) | new pure `migrate` fn gated on blob version + report + backup key |
| Undo | `commit()` (`store.ts:175`), `state/history.ts`, `undoKeeper.ts` | zoom-in = one undoable action; cascading delete undoable |
| Copy/paste | `model/clipboard.ts` — `pasted` regenerates ids but **keeps `opens`** (bug vs spec edge case) | stored parents fix it structurally; add a regression test |
| Examples | `ordersBundle` (`io/example.ts:88`), `BUNDLED_SAMPLES` (`state/examples.ts:59`), 20 JSON drawings (`io/drawings.ts`) | open decision 4 (deferred to phase 3) |
| Cross-tab | nothing | new `storage` listener |

## The calls (made by the agent, correctable)

1. **Blob version 3, not "schemaVersion: 2".** The save blob is already
   `version: 2`, so the new store shape is `version: 3` with `systems` and per-diagram
   `parent`. The spec's name collides with the existing field.
2. **Diagram file format keeps `Model.version: 1` for now**, with `opens` deprecated:
   importers accept legacy `opens` and route it through the same opens→parent resolver
   as migration; new files written by the app carry parent data in the bundle (Call 3)
   rather than in `Model`. `npm run schema` regenerates `schema.json` once `opens` is
   dropped from written models.
3. **Export/share bundle format gains systems.** `bundleText` grows to
   `{ version: 2, systems: [...], diagrams: [{id, name, systemId, parent, model}] }` so
   a whole-system export is lossless and share links can carry the system. Importers of
   the old shape (no `systems`) treat each diagram as its own system, matching the
   migration's standalone-diagram outcome, and offer the spec's import choices.
4. **No git repository here** — "five pull requests" becomes five sequential phases,
   each ending with a green `npm run check`. Git init and real commits are the owner's
   call; ask before initializing.
5. **Ctrl/Cmd+K conflict.** The spec gives Ctrl/Cmd+K to the Map filter, but today it
   opens system search. Call: when the Map palette is open and visible, Ctrl/Cmd+K
   focuses the filter; otherwise it opens system search as today. Flag for owner review.
6. **Enter on a selected block** is spec open decision 3 (Enter currently renames —
   `keyboard.ts:169`); deferred to phase 3 with the other open decisions. F2 always
   renames regardless of outcome.
7. **Design docs live in `docs/superpowers/specs/`** (this directory); the project's own
   numbered series in `docs/spec/` is left untouched.
8. **The store is never empty.** A fresh browser (or deleting the last system)
   auto-creates one "Untitled system" with an empty root diagram, preserving today's
   always-something-open guarantee (`parseSaved`'s first-diagram fallback,
   `remove()`'s auto-create). The spec's "app's empty state" entry point for New
   system becomes a "New system" affordance in the empty-canvas state next to the
   existing starters.
9. **Undo shape.** Per-diagram content undo (`commit`/`undoKeeper`) stays as is; tree
   structure (zoom-in, subtree delete, delete system, move-into-system) gets a
   session-level structural undo. Zoom-in undo removes the child only while it is
   still empty; once it has content, undo returns to the parent diagram and the child
   stays (the block still shows its marker).
10. **Migration tie-break.** The spec's "keep the edge from the diagram created
    earliest" has no timestamp in the data: use the creation time embedded in diagram
    ids (`newDiagramId`'s base36 time), falling back to `savedAt`, then to store array
    order — deterministic, and shown in the migration report for correction.
11. **The new Info question is derived, not ruled.** It is produced at the Review/map
    layer from stored parents (not inside `runRules`, which stays pure over one
    diagram), and it is **excluded** from badges, status-bar totals and subtree
    roll-ups — it points at questions that already count in the child, so counting it
    again would double-count. Clicking it opens the child diagram.
12. **The header Diagrams menu is dissolved.** The breadcrumb's chevron becomes the
    per-diagram actions menu the spec enumerates (rename, Duplicate system, delete).
    Open/save/download/export and the Examples list move into the More menu (an
    Examples entry already exists there today); "New diagram" and the cross-system
    diagram list are dropped — the system switcher is the way across systems. This was
    posed to the product owner and left unanswered on 15 Dec 2026; it defaults to the
    recommendation and can be reversed without rework by re-adding the list to the
    chevron menu.

## What's left to the builder

The spec's five phases define the build order; acceptance criteria and the fixture list
are in the spec. The plan turns each phase into file-level steps against the naming map
above. Where the spec says "adapt the names to the existing store", the map above is
that adaptation. Phase 3's four open decisions must be confirmed by the product owner
before that phase starts (spec: Open decisions).

## Deferred decisions (spec's Open decisions, owner to confirm before phase 3)

1. One child per block (assumed yes).
2. Child diagram naming: "<block name>, inside", unique per system (assumed yes).
3. Enter key on a selected block zooms in (assumed yes; conflicts with rename today).
4. Bundled examples migrate to their own systems (assumed yes) vs one read-only
   "Examples" system.
