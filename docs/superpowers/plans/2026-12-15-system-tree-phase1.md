# System Tree Phase 1 (Data Model + Migration) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store each diagram's system and parent pointer (save blob v3), remove the free-form `opens` field, migrate every existing diagram losslessly into systems, and keep the whole app working with no redesign except a temporary system-grouped Map.

**Architecture:** Two new pure modules — `src/io/systems.ts` (stored `System` record, the 7-rule tree checker, derived tree helpers) and `src/io/migrate.ts` (opens→parents resolver + `migrateToSystems` + report). `src/io/storage.ts` gates on blob version and backs up before migrating. `src/state/diagrams.ts` actions maintain invariants via a guard; every existing `opens` reader is re-pointed to derived helpers so no other UI changes. Plans for phases 2–5 are written after this phase lands, against the interfaces it produced.

**Tech Stack:** TypeScript (ESM, `.ts` import extensions), React 19, zustand, vitest (React via `renderToStaticMarkup`, no jsdom). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-system-scoped-map-navigation-spec.md` + design layer `docs/superpowers/specs/2026-12-15-system-scoped-map-navigation-design.md` (naming map, calls 1–12). This plan implements spec phase 1 only.

## Global Constraints

- Save blob becomes `version: 3` (design call 1); diagram file format stays `Model.version: 1` with `opens` deprecated — never written by the app, still accepted on import (design call 2).
- Migration must keep every diagram: diagram count before === count after on any input. A forced invariant failure restores the backup and leaves the previous blob untouched (spec acceptance).
- A failing structural write is rejected, not saved; the checker runs on load, after every structure-touching mutation, and after migration (spec).
- Migration is idempotent: running on v3 data does nothing; a stale tab writing a v2 blob after migration re-migrates to the same tree (deterministic tie-break: id-embedded timestamp → `savedAt` → array order, design call 10).
- House style: plain-English names/comments, comma-separated type members, `.ts` import extensions, no new dependencies; `src/wording.test.ts` must stay green.
- Gate after every task: `npm run check` (oxlint + `tsc -b` + `vitest run` + build) green. No git repo: skip commit steps unless git was initialized; commit messages are provided anyway.
- Never change Review question content, Packs, block types, the dark theme, or design tokens.

## Review Focus

- **A dropped diagram.** Migration on a store mixing chains, dangling links, two-parent diagrams, a cycle, a self-link, and standalone diagrams must return the same count. Pinned by Task 4's mixed-store test.
- **Cross-system free-form links merge their systems.** Two separate chains joined by one legacy `opens` link become ONE system of all their diagrams (spec algorithm step 5) — not two systems with a dropped link. Pinned by Task 4's joined-chains test.
- **Disk full during migration or backup write** (`QuotaExceededError` from `setItem`): the store stays on the old blob, the app keeps running on v2. Pinned by Task 5's throwing-storage test.
- **A stale tab writes a v2 blob after v3 exists.** Next load must re-migrate idempotently to the same tree, never error. Pinned by Task 5's stale-write test.
- **Invariant 7 renames visibly.** When two diagrams in one system share a name case-insensitively, the later one gets " (2)" — recorded in the migration report, never silently dropped or left duplicated. Pinned by Task 4's name-collision test.

---

### Task 1: Stored types — System record and save blob v3

**Files:**
- Modify: `src/io/storage.ts` (types at lines 22–56: `Prefs`, `StoredDiagram`, `Stop`, `Saved`; constants at 11–20)
- Modify: `src/testing/fixtures.ts`
- Test: `src/io/storage.test.ts`

**Interfaces:**
- Produces (everything later relies on these exact shapes):
  ```ts
  export type SystemId = string
  export interface SystemRecord {
    id: SystemId,
    name: string,
    rootDiagramId: string,
    createdAt: string,   // ISO 8601
    updatedAt: string,
    lastOpenedDiagramId?: string,
  }
  export interface DiagramParent { diagramId: string, blockId: string }
  // StoredDiagram gains:  systemId: SystemId, parent: DiagramParent | null
  // Saved becomes:
  export interface Saved {
    version: 3,
    open: string | null,
    prefs: Prefs,
    diagrams: StoredDiagram[],
    systems: Record<SystemId, SystemRecord>,
    lastOpenedSystemId?: SystemId,
    trail?: Stop[],
  }
  // The old blob stays available for migration:
  export interface SavedV2 { version: 2, open: string | null, prefs: Prefs, diagrams: StoredDiagram[], trail?: Stop[] }
  ```
  `DEFAULT_VIEWPORT`, `STORAGE_KEY`, `PREVIOUS_KEY`, `loadSaved`, `saveSaved` keep their names.
- Test fixture helpers (Task 5–10 use them; also used to mechanically update existing tests):
  ```ts
  // src/testing/fixtures.ts
  export function stored(id: string, name: string, nodes: ModelNode[], over?: Partial<StoredDiagram>): StoredDiagram
  export function savedWith(diagrams: StoredDiagram[], over?: Partial<Saved>): Saved  // version 3, open = first diagram
  export function systemRecord(id: string, name: string, rootDiagramId: string, over?: Partial<SystemRecord>): SystemRecord
  ```

- [ ] **Step 1: Write the failing test** in `src/io/storage.test.ts` — a round-trip: build `savedWith([...])` with one system and two diagrams (one with `parent`), `saveSaved` into a `fakeStorage()` (copy the helper from `src/state/navBugs.test.ts:10`), then `loadSaved`; assert `saved.version === 3`, `Object.keys(saved.systems)` length 1, the child's `parent` equals `{ diagramId: 'top', blockId: 'api' }`, and `saved.diagrams` order is unchanged.
- [ ] **Step 2: Run to verify it fails** — `npx vitest run src/io/storage.test.ts`; expect FAIL (no `savedWith` export / version 2 shape).
- [ ] **Step 3: Implement** the types in `src/io/storage.ts` per the block above; `StoredDiagram` gains `systemId: SystemId` and `parent: DiagramParent | null` (existing creators `storedDiagram` in `src/io/diagrams.ts` and fixture `diagram()` helpers updated to fill them in Task 6 — here make the fields required on the type and update every construction site the compiler lists). Keep `sruja:previous` and `sruja:unreadable` keys as they are. Add the backup key constant: `export const BACKUP_PREFIX = 'sruja.backup.'` (spec: `sruja.backup.v1.<timestamp>`; here the version is the blob version being replaced).
- [ ] **Step 4: Update existing test fixtures** that build `{ version: 2, ... }` literals (grep `version: 2` under `src/`) to use `savedWith`/`stored`. Assertions stay as they are.
- [ ] **Step 5: Run** `npx vitest run src/io/storage.test.ts` (PASS), then `npm run check`.
- [ ] **Step 6: Commit** `git add -A && git commit -m "feat(system): stored System record and save blob v3"` (skip if no git).

### Task 2: The tree checker — one pure function, 7 invariants

**Files:**
- Create: `src/io/systems.ts`
- Test: `src/io/systems.test.ts`

**Interfaces:**
- Consumes: `Saved`, `StoredDiagram`, `SystemRecord` (Task 1).
- Produces:
  ```ts
  export type TreeRule = 1 | 2 | 3 | 4 | 5 | 6 | 7
  export interface TreeProblem { rule: TreeRule, ids: string[], detail: string }
  export function treeProblems(saved: Saved): TreeProblem[]   // [] when the tree is valid
  ```
  Rules in spec order: (1) unknown systemId; (2) not exactly one parentless diagram, or it differs from `rootDiagramId`; (3) `parent.diagramId` missing or in another system; (4) `parent.blockId` not a node id in the parent diagram; (5) two diagrams share one `parent.blockId`; (6) parent cycle (walk to root in fewer steps than the system's diagram count); (7) duplicate case-insensitive names within a system.

- [ ] **Step 1: Write the failing tests** — for each rule, one passing fixture (`treeProblems` returns `[]`) and one failing fixture (returns exactly one problem with the right `rule` and the offending `ids`). Build fixtures with `savedWith`/`stored`/`systemRecord` (Task 1); create parentless-child blocks with `node(id, 'service')` from the existing fixture helpers.
- [ ] **Step 2: Run to verify it fails** — `npx vitest run src/io/systems.test.ts`; expect FAIL (module missing).
- [ ] **Step 3: Implement `treeProblems`** — one pass per rule, collecting problems; no early exit (the report needs all problems). Cycle check per system by walking parents with a visited set.
- [ ] **Step 4: Run** to PASS; then `npm run check`.
- [ ] **Step 5: Commit** `git commit -m "feat(system): tree invariant checker"` (skip if no git).

### Task 3: Derived tree helpers

**Files:**
- Modify: `src/io/systems.ts`
- Test: `src/io/systems.test.ts`

**Interfaces:**
- Consumes: `Saved`, `StoredDiagram` (Task 1).
- Produces:
  ```ts
  export function childrenOf(diagramId: string, diagrams: readonly StoredDiagram[]): StoredDiagram[]
  // ordered by the parent block's position: top to bottom, then left to right,
  // using layout[key] = { x, y } from the parent diagram's model (spec Map ordering)
  export function pathOf(diagramId: string, diagrams: readonly StoredDiagram[]): StoredDiagram[] // root → diagram
  export function childOfBlock(diagramId: string, blockId: string, diagrams: readonly StoredDiagram[]): StoredDiagram | undefined
  export function descendantIds(diagramId: string, diagrams: readonly StoredDiagram[]): string[] // subtree, excluding self, tree order
  export function uniqueNameInSystem(name: string, taken: readonly string[]): string // suffix " (2)", then " (3)"…, case-insensitive
  ```
- [ ] **Step 1: Write the failing tests** — a 3-level tree fixture asserting: `childrenOf` order follows parent-block layout positions (give the parent's two blocks layout `{ x: 0, y: 200 }` and `{ x: 0, y: 0 }`, expect the lower-y block's child first); `pathOf` returns root→middle→leaf; `childOfBlock` finds the child and `undefined` for a childless block; `descendantIds` of the root is all four others in tree order; `uniqueNameInSystem('Payment API', ['payment api'])` returns `'Payment API (2)'`.
- [ ] **Step 2: Run to verify FAIL**, implement, **run to PASS**, then `npm run check`.
- [ ] **Step 3: Commit** `git commit -m "feat(system): derived tree helpers"` (skip if no git).

### Task 4: Migration — resolver, migrateToSystems, report

**Files:**
- Create: `src/io/migrate.ts`
- Test: `src/io/migrate.test.ts`

**Interfaces:**
- Consumes: `SavedV2`, `StoredDiagram` (Task 1); `treeProblems`, `uniqueNameInSystem` (Tasks 2–3).
- Produces:
  ```ts
  export type DropReason = 'missing-target' | 'duplicate-parent' | 'cycle' | 'self-link'
  export interface MigrationReport {
    systems: { id: string, name: string, diagramCount: number }[],
    standalone: { id: string, name: string }[],   // single-diagram systems, per spec report
    dropped: { from: string, block: string, to: string, reason: DropReason }[],
  }
  export function resolveOpens(diagrams: readonly StoredDiagram[]): {
    parentByDiagram: Map<string, { diagramId: string, blockId: string }>,
    dropped: MigrationReport['dropped'],
  }
  // edges from every node's legacy opens field; drops in spec order:
  // missing target → self-link → keep earliest edge per target, others 'duplicate-parent'
  // → drop the cycle-closing edge whose source was created last
  export function createdOf(id: string, diagrams: readonly StoredDiagram[]): number
  // id-embedded base36 timestamp (newDiagramId format 'd<base36><random>'), else savedAt, else array index
  export function migrateToSystems(previous: SavedV2): { saved: Saved, report: MigrationReport }
  // one system per graph root, named after the root diagram; children keep parent from
  // resolveOpens; names deduped per system with uniqueNameInSystem; createdAt/updatedAt = now ISO;
  // finishes with treeProblems — never returns an invalid tree (spec algorithm step 8's guard is Task 5's rollback)
  ```
- [ ] **Step 1: Write the failing tests**, fixtures built from `stored()` with `opens` set on nodes:
  - linked chain A→B→C: one system of 3, parents {B:{A,x},C:{B,y}};
  - missing target (opens → unknown id): dropped with `'missing-target'`, diagram stays standalone;
  - two parents (X and Y both open Z): Z's parent is X (created earlier), Y's edge dropped `'duplicate-parent'`;
  - cycle A→B→A: edge from the later-created source dropped `'cycle'`;
  - self-link: dropped `'self-link'`;
  - **joined chains** (Review Focus): A→B and C→D with one extra link from B→C: ONE system of 4;
  - **mixed store** (Review Focus): all of the above together, assert `report` counts and `saved.diagrams.length === previous.diagrams.length`;
  - **name collision**: two roots both named "Lake": second system named "Lake", its duplicate-in-system case shows " (2)" per invariant 7;
  - idempotence: `migrateToSystems(migrateToSystems(v2).saved as unknown as SavedV2)` — not applicable by type; instead assert `treeProblems(migrateToSystems(v2).saved)` is `[]` and that migrating the same input twice gives deep-equal results.
- [ ] **Step 2: Run to verify FAIL**, implement, **run to PASS**, then `npm run check`.
- [ ] **Step 3: Commit** `git commit -m "feat(system): opens to parents migration with report"` (skip if no git).

### Task 5: Storage wiring — version gate, backup, rollback

**Files:**
- Modify: `src/io/storage.ts` (`parseSaved`, `loadSaved`, `saveSaved`)
- Test: `src/io/storage.test.ts`

**Interfaces:**
- Consumes: `migrateToSystems` (Task 4), `treeProblems` (Task 2), `BACKUP_PREFIX` (Task 1).
- Produces:
  ```ts
  export const MIGRATED_FLAG = 'sruja.migrated-report-pending' // set after first migration, consumed by phase 5's report UI
  export function parseSaved(text: string, storage: StorageLike): { saved: Saved | null, error: string | null }
  // version 3 → treeProblems([]) required, opens stripped from models; else null + error
  // version 2 (or legacy single-diagram shape) → backup then migrateToSystems; on checker failure: restore backup, return the old blob's data as null + error, keep v2 running (spec algorithm step 8)
  // backup key: BACKUP_PREFIX + '2.' + Date.now(); pruned when older than 30 days on next load (spec: keep 30 days)
  ```
  `saveSaved(saved, storage)` gains a guard: a `QuotaExceededError` from `setItem` propagates (Task 6 turns it into an abort); the `sruja:previous` rotation stays.
- [ ] **Step 1: Write the failing tests** (fake `StorageLike` from `navBugs.test.ts:10`):
  - v2 blob in storage → `loadSaved` returns v3 with same diagram count and a `systemRecord` per root; the backup key exists and round-trips the original v2 text;
  - a v2 blob whose migration is forced to fail (a diagram whose model breaks `treeProblems` after migration, e.g. two roots same system by manual construction) → `loadSaved` returns `saved: null`, original key still holds v2 text, console.error named;
  - **disk full**: storage whose `setItem` throws `QuotaExceededError` on the backup write → old blob untouched, `saved: null`, app-readable error;
  - **stale v2 write after v3**: store a migrated v3, overwrite raw storage with the original v2 text, load again → same tree as the first migration (deep-equal on parent pointers);
  - v3 blob with an injected problem (two parents, rule 5) → `saved: null` + error; `sruja:previous` rotation still yields the good older blob;
  - pruning: a backup key with a 31-day-old timestamp disappears after a load; a 2-day-old one stays.
- [ ] **Step 2: Run to verify FAIL**, implement, **run to PASS**, then `npm run check`.
- [ ] **Step 3: Commit** `git commit -m "feat(system): version-gated load with backup and rollback"` (skip if no git).

### Task 6: Store wiring — actions maintain the tree

**Files:**
- Modify: `src/state/diagrams.ts` (state type at lines 81–155, actions through line 995; creators `storedDiagram`, `uniqueDiagramName` in `src/io/diagrams.ts`)
- Modify: `src/state/saving.ts` (assembles `Saved`: adds `systems`, `lastOpenedSystemId`, bumps `updatedAt`, `lastOpenedDiagramId`)
- Test: `src/state/diagrams.test.ts`, `src/state/store.test.ts`

**Interfaces:**
- Consumes: `treeProblems`, `childrenOf`, `descendantIds`, `uniqueNameInSystem` (Tasks 2–3), `migrateToSystems` via Task 5's load.
- Produces (state + actions; names unchanged where they exist today):
  ```ts
  // DiagramsState gains:  systems: Record<SystemId, SystemRecord>, lastOpenedSystemId?: SystemId
  export function createDiagramsState(): DiagramsState   // systems: {} — adopt()/load fills it
  // adopt(saved) now also adopts systems; guard() wrapper for structural mutations:
  // compute next state → treeProblems on the would-be saved blob → empty: commit; else console.error the problems and return the previous state
  // Structural mutations that go through guard(): create, remove, rename, move, startDetail,
  // importModel, importMany, openBundle, openShared, openRemote, and block opens-mapping (Task 8)
  ```
  Behavior decisions this task locks in (design calls 8–9):
  - `create()` makes a new system named "Untitled system" with one root diagram named after it (naming deduped with `uniqueNameInSystem`); opens the root.
  - `startDetail(fromDiagramId, blockId)` / `move(...)` set the child's `systemId` (same system) and `parent = { diagramId, blockId }` instead of writing `opens`; when the block already has a child, they open it (unchanged behavior).
  - `remove(id)` removes `descendantIds(id)` too, then `unlinked`-style sweep; removing the last diagram creates a fresh "Untitled system" (design call 8).
  - `rename(id, name)` dedupes within the system with `uniqueNameInSystem` (invariant 7).
  - Import paths re-id diagrams (`reidentified`) and re-point `parent.diagramId`/`parent.blockId` exactly as they re-point `opens` today; single imported models become their own one-diagram system.
- [ ] **Step 1: Write the failing tests**, one per behavior above, using the existing patterns in `src/state/navBugs.test.ts` (fake storage, `useDiagrams.setState(createDiagramsState(), true)`); assert `treeProblems` on the saved blob is `[]` after each action, and that a forced violation (e.g. monkey-patched state with a missing parent) is rejected with the previous state intact.
- [ ] **Step 2: Run to verify FAIL**, implement (guard wrapper + action updates + `saving.ts` assembly), **run to PASS**, then update the remaining store tests (`store.test.ts`, `history.test.ts`, `saving.test.ts`, `examples.test.ts`, `teamLinks.test.ts`, `openTeam.test.ts`) whose fixtures/setState literals need `systems` — assertions unchanged.
- [ ] **Step 3: Run** `npm run check`.
- [ ] **Step 4: Commit** `git commit -m "feat(system): store actions maintain the diagram tree"` (skip if no git).

### Task 7: Re-point every `opens` reader

**Files:**
- Modify: `src/io/systemMap.ts` (rewrite derivation; rename its exported derived-group type `System` → `SystemGroup` to free the name), `src/io/diagrams.ts` (`linkedDiagrams`, `unlinked`), `src/state/peek.ts` (`beneathOf`), `src/io/systemSearch.ts`, `src/state/diagrams.ts` (`followedDiagrams`, `recentDiagrams` untouched), `src/panels/Inspector.tsx` (`AppearsIn` data source at line 549), `src/canvas/contextMenuItems.ts` (`open-diagram`/`start-diagram` availability), `src/canvas/focus.ts` (`openSelected`)
- Test: existing colocated tests (`systemMap.test.ts`, `diagrams.test.ts`, `systemSearch.test.ts`, `contextMenuItems.test.ts`, …) updated to v3 fixtures — assertions unchanged

**Interfaces:**
- Consumes: `childrenOf`, `childOfBlock`, `pathOf`, `descendantIds`, `systems` in state (Tasks 3, 6).
- Produces: same function names and signatures as today; only the derivation changes. `topOf`, `systemsOf`, `systemMapOf` return the same shapes built from stored parents; a diagram under two parents is now impossible (invariant 5), so `MapRow.shared` is always false — keep the field, keep the renderer.

- [ ] **Step 1: Update the fixtures** in the affected tests to `savedWith`/`stored` with `parent` fields (mechanical; assertions unchanged). Run `npx vitest run src/io` — expect failures only in derivations.
- [ ] **Step 2: Rewrite the derivations** per file above; delete `opens` reads (grep `opens` under `src/` afterwards: allowed remains are the `ModelNode` type, import resolver, Task 8's mapping, and phase-5 report code).
- [ ] **Step 3: Run** `npm run check`.
- [ ] **Step 4: Commit** `git commit -m "refactor(system): derive map, search and links from stored parents"` (skip if no git).

### Task 8: Properties field, clipboard, keyboard compatibility

**Files:**
- Modify: `src/panels/Inspector.tsx` (`OpensField`, lines 617–685 — minimal rewire; full redesign is phase 3)
- Test: `src/model/clipboard.test.ts`, `src/panels/Inspector.test.tsx`, `src/state/diagrams.test.ts`

**Interfaces:**
- Consumes: `childOfBlock`, guard-routed `startDetail` (Tasks 3, 6).
- Produces:
  ```ts
  // OpensField value is derived: childOfBlock(openDiagramId, blockId)
  // "No other diagram"        → only shown when no child; selecting a diagram id attaches/moves
  //                             that child under this block via the guarded store action
  //                             setChildBlock(childId, diagramId, blockId)  (exported from state/diagrams.ts)
  // "Start a new diagram…"    → startDetail (already parent-setting)
  // dangling options disappear (invariant 3 makes them impossible)
  ```
- [ ] **Step 1: Write the failing tests** — clipboard: cut+paste-in-place keeps the child attached (block id unchanged, `childOfBlock` still finds it); copy+paste and cross-diagram paste leave the copy childless. Inspector: the select shows the child's name when one exists; attaching an existing standalone diagram via `setChildBlock` moves it into the system and sets the parent (guarded). Keyboard: Shift+O still opens the selected block's child.
- [ ] **Step 2: Run to verify FAIL**, implement, **run to PASS**, then `npm run check`.
- [ ] **Step 3: Commit** `git commit -m "refactor(system): opens field and clipboard follow stored parents"` (skip if no git).

### Task 9: Bundle v2 — export and import carry systems

**Files:**
- Modify: `src/io/importExport.ts` (`bundleText` line 161, `importDiagram` line 30, `downloadDiagram`/`downloadDiagrams`), `src/state/diagrams.ts` (`importMany` line 409)
- Test: `src/io/importExport.test.ts`, `src/io/exports.test.ts`

**Interfaces:**
- Consumes: `resolveOpens` (Task 4), `SystemRecord` (Task 1).
- Produces:
  ```ts
  export interface BundleV2 {
    version: 2,
    systems: SystemRecord[],
    diagrams: { id: string, name: string, systemId: string, parent: DiagramParent | null, model: Model }[],
  }
  export function bundleText(diagrams: readonly StoredDiagram[], systems: readonly SystemRecord[]): string
  // importDiagram accepts, in one signature: bare Model (v1 file), { diagrams } (v1 bundle),
  // and BundleV2. Legacy shapes route through resolveOpens; missing systems become one
  // system per resolved root, named after the root diagram (spec edge cases: import choices UI is phase 5)
  ```
  Share (`sendShare`/`openShared`) seals whatever `bundleText` produces — no crypto changes; `reidentified` gains parent re-pointing alongside its opens re-pointing (delete the opens part).
- [ ] **Step 1: Write the failing tests** — round-trip a two-diagram system through `bundleText`/`importDiagram` (parent and systemId survive, new ids); a legacy `{ diagrams: [...] }` bundle with an opens chain lands as one system with parents set; a bare model lands as a standalone system; `ajv` validation of a bare model still passes.
- [ ] **Step 2: Run to verify FAIL**, implement, **run to PASS**, then `npm run check`.
- [ ] **Step 3: Commit** `git commit -m "feat(system): bundles carry systems and parents"` (skip if no git).

### Task 10: Map reads the tree — temporary system grouping, then the gate

**Files:**
- Modify: `src/panels/MapPanel.tsx` (temporary: group rows under a heading per system, top-level; the tree redesign is phase 2)
- Test: `src/panels/MapPanel.test.tsx`

**Interfaces:**
- Consumes: `systemMapOf` re-derived (Task 7), `systems` in state (Task 6).
- Produces: the current `MapPanel` render with one extra level: a heading per system (its name + diagram count), in `lastOpenedSystemId`-first, then creation order; each heading followed by that system's existing tree rows.

- [ ] **Step 1: Write the failing test** — two systems with 2 and 1 diagrams render two headings with counts, each followed by that system's rows; the open diagram's row is unchanged from today (selected style, question count).
- [ ] **Step 2: Run to verify FAIL**, implement, **run to PASS**.
- [ ] **Step 3: Full gate + smoke** — `npm run check`; then `npm run build && npm run smoke:webkit` (the Playwright smoke opens an example, exercises Back/Forward and link-to-here — the strongest end-to-end signal that nothing regressed). Record the manual checks from the spec's working rules: run `npm run dev`, load examples, screenshot Map (expanded + collapsed), header, and a drill-in at ~1000px and ~1440px.
- [ ] **Step 4: Commit** `git commit -m "feat(system): map groups diagrams by system"` (skip if no git).
