# Sruja system-scoped map navigation spec

> Verbatim product spec, supplied by the product owner on 15 Dec 2026. The adaptation
> layer for this codebase (naming map, storage-version calls, phase-to-file mapping)
> lives next to it in `2026-12-15-system-scoped-map-navigation-design.md`.

15 Dec 2026 @Dilip Kola

## Context

The Map sidebar must show one software system and nothing else. Today it shows every diagram saved in the browser, mixed together, and the links between them are optional and easy to break.

Observed on sruja.ai on 15 Dec 2026, in the "02 Payments" and "Booking service, inside" diagrams:

- Unrelated diagrams in one list. The Map lists about 25 diagrams from different systems (URL shortener, chat, trading, GCP data lake, test diagrams) side by side.
- Same diagram, several places. A diagram can appear under "Recent", in the System map tree and under "Not linked" at the same time.
- "Not linked" is a dumping ground. Most diagrams sit there, with no explanation of what it means or how to fix it.
- The list jumps. Opening a diagram resets the list's scroll to the top and moves the item into "Recent", so the user loses their place.
- Dead tree children. Under "Booking service, inside" the child "booking-service" is greyed out and does nothing when clicked.
- Drill-in markers can't be hit. The marker on a block that opens another diagram is a few pixels wide at the default zoom of about 30%. Clicking it did nothing; double-clicking a block starts a rename.
- No way back. The header shows only the current diagram name. There is no breadcrumb or Back action.
- Collapsed rail is unusable. In collapsed mode the description text is clipped, the diagram icons are identical, and there are no labels or tooltips.
- Free-form linking. Properties → "Opens: another diagram" lets any block point at any diagram, including diagrams from unrelated systems.

## Goals and non-goals

The goal is that every diagram a user sees in the Map is a view of the same software system, reached by zooming into a block.

Goals:

1. Introduce a System as the top-level container. The Map shows exactly one system at a time.
2. Make the system's diagrams a strict tree: one root diagram, and every other diagram is the zoom-in of exactly one block.
3. Create child diagrams only by zooming into a block, so a link can't be missing or point somewhere unrelated.
4. Give users a clear way to move down (drill in), up (breadcrumb, Back) and across systems (system switcher).
5. Keep the Map stable: no reordering or scroll jumps when opening a diagram.
6. Migrate existing browser data without losing any diagram.

Non-goals:

- Changing the canvas editor, block types, Review question content or Packs.
- Cloud sync, accounts or sharing. Storage stays in the browser as today.
- Several alternative views per block (for example a deployment view and a component view). See Open decisions.
- Links between different systems.

## Concepts

A System holds one root diagram, and every other diagram in it is the zoom-in of exactly one block in its parent diagram.

The Map shows only the shaded system. Each block opens at most one diagram, and no link reaches into another system.

- System: the software system being designed (for example "Payments platform"). It's the unit the Map shows and the system switcher changes.
- Root diagram: the system's top-level overview. Every system has exactly one.
- Child diagram: a diagram that shows the inside of one block in its parent. Its default name is "<block name>, inside".
- Parent block: the block a child diagram expands. It shows a drill-in marker on the canvas.
- Zoom in: the only action that creates a child diagram, and the action that opens an existing one.

## Data model and invariants

The tree is stored once, as a parent pointer on each diagram. The Map, breadcrumb and drill-in markers are all derived from it. The shapes below are the target. Adapt the names to the existing store, but keep the fields and rules.

```ts
type SystemId = string;
type DiagramId = string;
type BlockId = string;

interface System {
  id: SystemId;
  name: string;            // e.g. "Payments platform"
  rootDiagramId: DiagramId;
  createdAt: string;       // ISO 8601
  updatedAt: string;
  lastOpenedDiagramId?: DiagramId;
}

interface Diagram {
  id: DiagramId;
  systemId: SystemId;      // required, never null
  name: string;
  parent: null | {         // null only for the system's root diagram
    diagramId: DiagramId;  // the parent diagram
    blockId: BlockId;      // the block in the parent that this diagram expands
  };
  blocks: Block[];
  connections: Connection[];
  // existing fields (layers, flows, packs, notes, viewport...) unchanged
}

// Block keeps its existing fields. The old free-form link field
// ("Opens: another diagram") is removed. A block's child is found by
// looking up the diagram whose parent.blockId === block.id.

interface StoreV2 {
  schemaVersion: 2;
  systems: Record<SystemId, System>;
  diagrams: Record<DiagramId, Diagram>;
  lastOpenedSystemId?: SystemId;
}
```

Invariants. Enforce these in one validation function. Run it on load, after every mutation that touches structure, and after migration. A failing write must be rejected, not saved.

1. Every diagram has a systemId that exists in systems.
2. Each system has exactly one diagram with parent === null, and it is rootDiagramId.
3. Every non-root diagram's parent.diagramId exists and has the same systemId.
4. parent.blockId exists in that parent diagram's blocks.
5. A block expands into at most one diagram: no two diagrams share the same parent.blockId.
6. No cycles: following parent from any diagram reaches the root in fewer steps than the number of diagrams in the system.
7. Diagram names are unique within a system (case-insensitive). Suffix " (2)" on collision.

Derived data (compute, don't store): children of a diagram; the path from root to a diagram (for the breadcrumb); whether a block has a child (for the marker); open-question counts rolled up per subtree.

## Map sidebar behaviour

The Map tab shows the current system's tree and nothing from any other system.

### Layout, top to bottom (expanded)

1. System switcher. The current system's name with a chevron. It opens a menu listing all systems (name, diagram count, total open questions, last opened), plus "New system" and "Rename system". Choosing a system opens its lastOpenedDiagramId, or its root.
2. Filter box. Placeholder "Filter diagrams". It filters the tree by diagram name and block name, keeps matching rows' ancestors visible, and highlights the match. Esc clears it.
3. Tree. The root diagram first, then children nested under the diagram they belong to. Each child row also names the block it expands, in muted text (for example "Payment API, inside · from Payment API").
4. Remove the description paragraph, the "Recent" section and the "Not linked" section.

### Tree rows

- Icon, full diagram name (truncate with an ellipsis and show the full name in a tooltip), and an open-question badge.
- A parent row's badge shows its own count. A second, muted number shows the subtree total when it differs (for example "2 · 9").
- Rows with children have a disclosure arrow. Expansion state persists per system.
- The current diagram's row is the only one styled as selected. Its ancestors auto-expand.
- Children are ordered by the position of their parent block on the canvas: top to bottom, then left to right. The order is stable and never by recency.
- Right-click or a "…" button on hover offers: Open, Rename, Show block in parent, Delete diagram.

### Stability

- Opening a diagram never reorders rows and never resets the list's scroll position.
- If the newly opened row is outside the visible area, scroll the minimum amount to show it.

### Keyboard and accessibility

- Keep role="tree" and role="treeitem", with aria-level, aria-expanded and aria-selected.
- Up/Down move focus, Right expands or moves to the first child, Left collapses or moves to the parent, Enter opens, Home/End jump. Typing letters jumps to a matching row.
- Ctrl/Cmd+K focuses the filter box.

### Collapsed rail

- Collapsed mode is a 48px icon rail. It shows no description text and no section labels.
- It shows the system switcher as the system's initials, then the current diagram's path (root → current) as stacked icons, and an expand button.
- Every icon has a tooltip with the full name and question count, and an aria-label.
- Do not show the full tree in the rail. Identical icons for 25 items can't be told apart.

## Creating and linking diagrams

A diagram can only come into existence as a new system's root or as the zoom-in of a block. That rule is what keeps everything in one system.

### New system

1. Entry points: the system switcher's "New system", and the app's empty state.
2. Ask for a system name (default "Untitled system").
3. Create the System and an empty root diagram named "<system name> overview". Open the root.

### Zoom into a block (the only way to create a child)

1. Entry points: the block's right-click menu "Zoom in", the Properties panel button "Zoom in", and the keyboard shortcut Enter on a selected block. Enter zooms only into a block that already has a child; on a block with none, Enter renames it as today, so a child is created only through "Zoom in". F2 always renames, and the context menu lists F2 as Rename's shortcut.
2. If the block already has a child, open it.
3. Otherwise create a diagram with systemId = current system, parent = {current diagram, this block}, and name "<block name>, inside". Open it.
4. Optional starter content: one boundary frame labelled with the block name. Leave the canvas otherwise empty.
5. This is one undoable action. Undo removes the new diagram if it is still empty.

### Properties panel

- Replace the "Another diagram → Opens" dropdown with an "Inside this block" section.
- With no child: the text "Nothing inside yet" and a "Zoom in" button that creates one.
- With a child: the child's name as a link, its question count, and a "Remove inside diagram" action in an overflow menu.

### Removing the top-level "New diagram" action

- Remove any action that creates a diagram with no system and no parent.
- If a generic "New diagram" entry must stay, it opens a picker: "Which block does this diagram expand?", listing the current system's blocks that have no child.

### Renaming a block

- Renaming a block does not rename its child diagram. The child row shows the new block name in its "from" text.

### Deleting

- Deleting a block that has a child diagram asks: "Delete Payment API and its inside diagram (and N diagrams below it)?" Options: Delete all, Cancel.
- Deleting a diagram from the Map deletes its whole subtree, after the same confirmation showing the count.
- The root diagram can't be deleted on its own. "Delete system" in the switcher deletes the system and all its diagrams after typing the system name to confirm.
- Every deletion is undoable in the session.

## Navigation: drill-in, breadcrumb, Back, URLs

Users move down by zooming into blocks, up with the breadcrumb or Back, and across with the system switcher. Every move updates the URL.

### Drill-in marker on blocks

- A block with a child shows a marker icon in its top-right corner, with the child's question count if above zero.
- The marker's hit area is at least 24×24 screen pixels at every zoom level. Render it in screen space (counter-scaled against the canvas zoom) so it doesn't shrink with the diagram.
- Tooltip: "Open Payment API, inside".
- Clicking the marker opens the child. Ctrl/Cmd+click does nothing special.
- Double-clicking a block with a child opens the child. Double-clicking a block without a child keeps today's rename behaviour. F2 always renames.

### Breadcrumb in the header

- Replace the header title with: System name › Root › … › Current diagram.
- Each segment except the last is a link. The system segment opens the system switcher.
- When there are more than four segments, collapse the middle into "…", which opens a menu of the hidden segments.
- The last segment keeps today's dropdown chevron for diagram actions (rename, duplicate, delete).

### Back and Up

- "Up" (Alt+↑, and a button left of the breadcrumb) opens the parent diagram. Disabled on the root.
- Browser Back/Forward move through the diagrams the user visited, using history entries pushed on each diagram change.
- When going up, restore the parent's last viewport (zoom and pan) and select the block the user came from.

### Viewport memory

- Store the last viewport per diagram in memory and in the store. Opening a diagram restores it. A first open uses fit-view with a minimum zoom of 0.6, centred.

### Transition

- Optional: a 150–200ms zoom transition into the block's bounds before swapping diagrams, and out of it when going up. Respect prefers-reduced-motion.

### URLs

- Format: /?system=<systemId>&diagram=<diagramId>. Use history.pushState when the user navigates and replaceState for viewport-only changes (don't put the viewport in the URL).
- On load: if both IDs exist and match, open that diagram. If only the system exists, open its last opened diagram, or its root. If neither exists, open the last opened system and show a toast: "That diagram isn't in this browser."
- Share links (the existing Share action) include the system ID, so the recipient's import puts the diagram in the right place. See Edge cases for imports.

## Review panel roll-up

Questions stay attached to their own diagram. The Review panel adds a scope switch so a user can see the whole system's open questions in one place.

- Add a segmented control at the top of the Review tab: This diagram (default, today's behaviour) | Whole system.
- Whole system lists questions grouped by diagram, in tree order (root first). Each group heading shows the diagram name, its path in muted text, and its count. Groups with zero questions are hidden.
- Clicking a question in Whole system opens its diagram, then selects and centres the block, as it does today within one diagram.
- The Review tab badge stays the current diagram's count. The status bar adds the system total: "6 questions · 24 in system".
- Packs stay per diagram, as today. A system-level pack setting is out of scope.
- Add one new Review question, of kind Info, on any block that has a child diagram with open questions: "Payment API, inside has 3 open questions." Clicking it opens the child.

## Migration of existing diagrams

Migration turns today's flat list into systems automatically, keeps every diagram, and then lets the user merge standalone diagrams into the right system.

### Before migrating

- Copy the entire current store to a backup key (for example sruja.backup.v1.<timestamp>) before writing anything. Keep it for 30 days or until the user dismisses the migration report.
- Run migration once, gated on schemaVersion. It must be idempotent: running it again on v2 data does nothing.

### Algorithm

1. Build a directed graph: an edge from diagram A to diagram B for each block in A whose "Opens" link points at B.
2. Drop edges whose target diagram doesn't exist (this is the greyed "booking-service" case). Record each one for the report.
3. If a diagram has more than one incoming edge, keep the edge from the diagram created earliest. Drop the rest and record them.
4. If a block links to its own diagram, or the edges form a cycle, drop the edge that closes the cycle (the one whose source was created last). Record it.
5. Each diagram with no incoming edge is now a root. Create one system per root, named after the root diagram, and put the root and all its descendants in it.
6. Set each child's parent from its remaining edge, and remove the old link field from blocks.
7. Deduplicate names within each system using the " (2)" rule.
8. Run the invariant check. If it fails, restore the backup, keep v1 running, and log the error to the console with the failing invariant.

### Migration report (shown once after migration)

- Title: "Your diagrams are now grouped into systems."
- A list of the new systems, each with its diagram count. Single-diagram systems are grouped under "Standalone diagrams".
- For each standalone diagram, a "Move into a system…" action: pick a target system, then pick a block in it that has no child. The diagram (and anything under it) becomes that block's zoom-in and moves to that system.
- A list of links that were dropped, with the reason (missing target, duplicate parent, cycle).
- "Done" closes it. The same actions stay available later from the system switcher ("Move into a system…" on a system with one diagram).

### Examples from the current data

- The numbered examples (01 URL shortener, 02 Payments, 03 Chat, and so on) each become their own system.
- The four "Orders system example" diagrams become four systems named "Orders system example", "Orders system example (2)", and so on. The user deletes or merges them.
- "Booking service, inside" becomes a system. Its dead "booking-service" link appears in the report as a missing target.

## Edge cases

Each case below has a defined outcome. None of them may leave a diagram without a system or a parent.

| Case | Expected behaviour |
|---|---|
| Block with a child is cut and pasted in the same diagram | The block keeps its ID, so the child stays attached. |
| Block with a child is copied and pasted | The copy gets a new ID and no child. Don't duplicate the subtree. |
| Block with a child is pasted into another diagram or system | Treated as a copy: new ID, no child. |
| User undoes the creation of a block that has a child | Undo also removes the child subtree, and redo restores it. |
| Duplicate diagram (header menu) | Allowed only for the root, as "Duplicate system", which copies the whole system with new IDs. A child diagram can't be duplicated alone. |
| Import a file or open a share link for a single diagram | Ask: "Add as a new system" (default) or "Add inside a block of <current system>" (then the block picker). |
| Import a file containing a whole system | Create it as a new system with new IDs. Never merge silently into an existing one. |
| Two browser tabs edit the same store | Listen for the storage event. If the structure changed in another tab, reload the tree and keep the current diagram if it still exists, else go to its nearest surviving ancestor. |
| Current diagram deleted in another tab | Open its nearest surviving ancestor and show a toast: "This diagram was deleted in another tab." |
| Very deep tree (more than 6 levels) | The breadcrumb collapses the middle. The Map indents 12px per level and stops indenting beyond level 8. |
| System with 1 diagram | The Map shows only the root row and an empty hint: "Zoom into a block to add detail." |
| Filter matches nothing | Show "No diagrams match <text>" and a Clear button. |
| Local storage full when creating a diagram | Abort the action, keep the store unchanged, and show an error that suggests exporting or deleting a system. |

## Implementation plan in phases

Ship in five phases, each a separate pull request that leaves the app working. Write tests for each phase before its code.

1. **Data model and migration.**
   - Add System, the parent field and schemaVersion: 2. Write the invariant checker as a pure function with unit tests for each of the 7 invariants.
   - Write the migration as a pure function migrateV1toV2(v1) → { v2, report } with fixture tests: linked chain, missing target, two parents, cycle, self-link, and today's example set.
   - Add the backup step and rollback on failure.
   - No UI changes yet, except that the Map reads from v2 and shows each system as a top-level group, temporarily.
2. **Map sidebar.**
   - Add the system switcher, single-system tree, filter, badges with subtree totals, and stable ordering and scroll.
   - Remove the description text, "Recent" and "Not linked".
   - Rebuild the collapsed rail with tooltips.
   - Add tree keyboard navigation.
3. **Creating and linking.**
   - Add "Zoom in" (context menu, Properties, Enter) and the Properties "Inside this block" section. Remove the "Opens" dropdown and any parent-less "New diagram".
   - Add cascading delete with confirmation and undo. Add "New system", "Rename system" and "Delete system".
4. **Navigation.**
   - Add drill-in markers with a fixed screen-size hit area, double-click to open, and F2 to rename.
   - Replace the header title with the breadcrumb. Add Up, browser history, viewport memory and URL sync.
5. **Review roll-up, migration report and polish.**
   - Add the Whole system scope, the status bar system total and the Info question for children.
   - Add the migration report with "Move into a system…".
   - Handle the edge cases table, including the cross-tab storage listener and import choices.
   - Add the optional zoom transition.

## Working rules for the agent

- Read the existing store, canvas and sidebar code first, and map this spec's names onto the real ones before writing code.
- Never change Review question content, Packs or block types.
- Keep the existing dark theme and design tokens. Add no new dependencies without a reason in the pull request description.
- After each phase, run the app, load the example diagrams, and take screenshots of the Map (expanded and collapsed), the header and a drill-in at about 1000px and 1440px wide.

## Acceptance criteria and tests

The work is done when every box below passes in an automated test or a recorded manual check.

### Model and migration (unit tests)

- [ ] Each of the 7 invariants has a passing and a failing fixture.
- [ ] Migrating today's example data keeps every diagram (count before = count after) and every diagram has a system.
- [ ] Missing-target, two-parent, cycle and self-link fixtures produce the expected tree and report entries.
- [ ] Running migration twice gives the same result as running it once.
- [ ] A forced invariant failure restores the backup and leaves v1 data untouched.

### Map (component and end-to-end tests)

- [ ] With two systems, the Map shows only the current system's diagrams. Switching systems swaps the tree.
- [ ] No diagram appears in more than one row.
- [ ] Opening any diagram from the tree leaves the scroll position and row order unchanged.
- [ ] Filter "ledger" shows matching rows with their ancestors, and Esc clears it.
- [ ] Arrow keys, Enter, Home and End work as specified, and screen-reader attributes are present.
- [ ] In collapsed mode, no text is clipped and every icon has a tooltip and aria-label.

### Creating and linking (end-to-end)

- [ ] "Zoom in" on a block without a child creates "<block>, inside" in the same system, opens it, and adds a child row under the parent.
- [ ] "Zoom in" on a block with a child opens the existing child.
- [ ] No UI path creates a diagram without a system or a parent (except a new system's root).
- [ ] Deleting a block with a subtree of 3 diagrams asks for confirmation naming 3 diagrams, and undo restores all of them.

### Navigation (end-to-end)

- [ ] The drill-in marker is at least 24×24 screen pixels at 20%, 50% and 100% zoom, and clicking it opens the child.
- [ ] The breadcrumb shows the full path, and each segment opens its diagram.
- [ ] Up and browser Back return to the parent with its previous viewport, and the originating block is selected.
- [ ] Reloading the page reopens the same diagram from the URL. An unknown diagram ID falls back as specified, with a toast.
- [ ] A first-time open of an 8-block diagram shows readable block labels (zoom at least 0.6).

### Review

- [ ] Whole system scope lists questions grouped by diagram in tree order, and clicking one opens and centres its block.
- [ ] The status bar shows the current diagram count and the system total.

## Open decisions

The product owner confirmed all four on 2026-12-15, each as the spec assumed.

- [x] One child per block. A block expands into at most one diagram. Several named views per block (for example "Components" and "Deployment") stay out of scope.
- [x] Diagram names. "<block name>, inside" by default, unique within a system. The child's name does not follow later renames of its block.
- [x] Enter key on a selected block. Enter zooms into the block's child. Today Enter and F2 both rename (src/canvas/keyboard.ts), so Enter on a block with no child keeps renaming, F2 always renames, and the context menu's Rename shortcut changes from Enter to F2. The connect tool's Enter is unchanged.
- [x] Example diagrams. The bundled examples (01–08) each migrate to their own system.
