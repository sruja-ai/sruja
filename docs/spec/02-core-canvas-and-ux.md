# Core canvas and UX

> Sections referred to by name are listed per file in `README.md`.

## Coding agent brief

This section is written for a coding agent. It is self-contained: read it, then build Phase 1 from the Delivery plan, story by story. Where something is not specified, choose the simplest option and note the choice in the README.

### Goal

Build a browser-only web app where a user drags architecture building blocks onto a canvas, connects them, sets a few properties, and sees design-review questions appear in a side panel. No backend, no sign-up, no AI in this version.

### Tech stack

- Vite, React 19 and TypeScript 7 (the native compiler, 7.0.2 or newer) in strict mode. Before installing, check the latest stable version of every dependency on npm and use it; if a package such as Vite, React Flow or Vitest has a compatibility issue with TypeScript 7, fall back to the latest TypeScript 6.x and note it in the README.
- React Flow, the package `@xyflow/react` (MIT licence), for the canvas.
- Zustand for state, so the model is one plain JSON object that is easy to snapshot.
- Vitest for unit tests, especially the rule engine.
- Plain CSS or Tailwind. No component library is needed.
- Persist to `localStorage` under one key, and support download and upload of the model as a `.json` file.

### Non-goals for this version

Do not build: a custom text language or parser, auto-layout, a backend, user accounts, real-time collaboration, AI or chat features, traffic simulation, or load testing. Do not fork React Flow. Groups, flows, packs and comments are planned, but only in the order given by the Delivery plan.

### Data model

The model is plain JSON, validated by a JSON Schema. Semantics and layout are kept in separate sections so the diagram reloads identically.

```json
{
  "version": 1,
  "packs": [{ "id": "core", "version": "0.1.0" }],
  "nodes": [
    { "id": "zone-raw", "type": "group", "name": "Raw zone",
      "props": { "kind": "zone", "collapsed": false } },
    { "id": "svc1", "type": "service", "name": "Booking API",
      "layer": "processing", "props": { "instances": 1, "stateless": true } },
    { "id": "db1", "type": "database", "name": "Orders DB",
      "parent": "zone-raw", "layer": "storage",
      "props": { "replicas": 1, "stateful": true } }
  ],
  "edges": [
    { "id": "e1", "from": "svc1", "to": "db1",
      "props": { "call": "sync", "timeoutMs": null, "retries": 0, "circuitBreaker": false } }
  ],
  "layout": {
    "zone-raw": { "x": 280, "y": 100, "w": 260, "h": 160, "collapsedW": 160, "collapsedH": 60 },
    "svc1": { "x": 40, "y": 140, "w": 160, "h": 80 },
    "db1": { "x": 40, "y": 40, "w": 160, "h": 80 }
  },
  "layers": [
    { "id": "processing", "name": "Processing", "order": 1, "orientation": "column" },
    { "id": "storage", "name": "Storage", "order": 2, "orientation": "column" }
  ],
  "flows": [
    { "id": "book", "name": "Patient books an appointment",
      "steps": [
        { "id": "s1", "caption": "The request reaches the booking service.",
          "highlightNodes": ["svc1"], "highlightEdges": [], "failedNodes": [] },
        { "id": "s2", "caption": "The booking is stored.",
          "highlightNodes": ["svc1", "db1"], "highlightEdges": ["e1"], "failedNodes": [] }
      ] }
  ],
  "comments": [
    { "id": "c1", "targetType": "node", "targetId": "db1", "author": "Asha",
      "createdAt": "2026-12-05T10:15:00Z", "text": "Do we need a replica before launch?",
      "status": "open", "resolution": null, "replies": [] }
  ],
  "dismissed": ["core-no-timeout:e1"]
}
```

This example shows the full file shape. Each part is introduced in its own section, and the sections Groups and layers, Flows and presentation mode, and Review comments say when to build it. A file that has only `version`, `nodes`, `edges` and `layout` is still valid.

### Node types and properties

| Type | Key properties and defaults |
| --- | --- |
| service | instances: 1, stateless: true, autoscaling: false |
| database | replicas: 1, backups: false, stateful: true |
| cache | instances: 1, ttlSeconds: null |
| queue | consumers: 1, deadLetter: false |
| loadBalancer | instances: 2 |
| externalSystem | owned: false |

Every node also has `id`, `type`, `name` and an optional free-text `notes`. Use sensible defaults so a freshly dropped block is valid without any editing.

### Naming and model conventions

This subsection is the single reference for names used across every section. When another section seems to differ, this one wins.

- **Ids:** every node, edge, group, layer, flow, step, comment and reply has a unique string id. Ids are stable: never reuse an id, and never renumber on save. Flows and comments refer to items by id, so ids must survive moves, regrouping and collapse.
- **Node type:** the `type` field is a string that resolves against the active palettes. Core types are camelCase: `service`, `database`, `cache`, `queue`, `loadBalancer`, `externalSystem`, plus `group`.
- **Pack block types:** a pack block declares `extends` naming the core type it behaves like, such as a Cloud Storage block that extends `database` or a Pub/Sub block that extends `queue`. It inherits that type's default props and adds its own. If `extends` is missing, the block is a generic node with no inherited props.
- **Group:** a node with type `group`. Its props hold `kind` (zone, project, network, team or generic), and `collapsed` (boolean). A child points at its group through the optional `parent` field. A node has at most one `parent` and at most one `layer`.
- **Edges:** use `from` and `to` for the two node ids. Edge props carry `call`, `timeoutMs`, `retries` and `circuitBreaker`, and packs may add more.
- **Layout:** the `layout` object maps a node id to `{ x, y, w, h }`. A group that supports collapse also stores `{ collapsedW, collapsedH }`. A child's position is relative to its parent group. Layout never holds semantics, and semantics never hold positions.
- **Property names:** camelCase everywhere. Booleans read as facts, such as `encryptedAtRest`. Numbers carry a unit in the name when it is not obvious, such as `timeoutMs` or `retentionDays`.
- **Rules:** a rule has `id`, `severity` (info, warn or high), `appliesTo` (node types or tags), a condition or function, `question`, `why`, and optional `suggestion` and `ref`. Rule ids are lowercase with hyphens and begin with a short prefix for their pack: its id, as in `core-no-timeout`, or an abbreviation of it, as in `hc-no-consent` for `healthcare-india`.
- **Findings:** a finding records `ruleId`, `packId`, `severity`, `targetId`, `question`, `why` and an optional `suggestion`. Dismissals store `ruleId:targetId`.
- **Model file:** the top-level keys are `version`, `packs`, `nodes`, `edges`, `layout`, `layers`, `flows`, `comments` and `dismissed`. Unknown keys are preserved on load and save, so newer files do not lose data in older versions.
- **Missing references:** any reference to an id that does not exist, whether a parent, layer, flow target or comment target, produces a warning and is ignored. A file must never fail to load because of one.

### Edge properties

| Property | Values and default |
| --- | --- |
| call | sync or async, default sync |
| timeoutMs | number or null, default null |
| retries | integer, default 0 |
| circuitBreaker | boolean, default false |

### Rule engine

The rule engine is specified in `04-policies-and-rule-packs.md`, section Rule engine.

### UI requirements

- Left: a palette with the six node types. Dragging a type onto the canvas creates a node with default props.
- Centre: the React Flow canvas with a custom node component per type, connectable handles, and a node resizer.
- Right: a panel with two tabs. The first edits the selected node or edge properties. The second lists findings, sorted by severity, and clicking one selects its target on the canvas.
- Edges with `call` set to async render dashed. Sync edges render solid with an animated flow.
- Keyboard: delete removes the selection, and Ctrl or Cmd with Z or Shift Z undo and redo.
- Undo and redo: keep a history stack of model snapshots, capped at 100 entries.

### Suggested file layout

```
src/
  model/        types.ts, schema.json, defaults.ts, validate.ts
  rules/        index.ts, noTimeout.ts, ... (one file per rule), *.test.ts
  state/        store.ts (zustand), history.ts
  canvas/       Canvas.tsx, nodes/*.tsx, edges/*.tsx
  panels/       Palette.tsx, Inspector.tsx, Findings.tsx
  io/           storage.ts, importExport.ts
  App.tsx
```

### Build order

**Note:** this is the technical sequence for the core canvas only. When it conflicts with the Delivery plan or the One-week execution order, follow the Delivery plan.

1. Scaffold the project and render an empty React Flow canvas.
2. Define the model types, defaults and JSON Schema, plus the validator.
3. Build the zustand store with undo and redo, and sync it to React Flow.
4. Add the palette and the six custom node components.
5. Add the inspector panel for editing node and edge props.
6. Implement the rule engine and the five rules with tests.
7. Add the findings panel with click-to-select and dismiss.
8. Add localStorage persistence and JSON download and upload.

### Acceptance criteria

- A new user can open the app, drag a service and a database, connect them, and see findings within thirty seconds, with no setup.
- Reloading the page restores the same diagram at the same positions.
- Downloading and re-uploading the JSON reproduces an identical diagram.
- Undo and redo work for add, delete, move, connect and property edits.
- All five rules have passing tests, and `npm run build` and `npm test` both succeed.
- Invalid uploaded JSON shows a clear error and does not corrupt the current diagram.

### Later, not now

Context-aware palette ordering, policies loaded from files (see Optional JSON policies and coverage), Mermaid, SVG and PNG export, shareable links, and an AI layer through MCP or a bring-your-own-key chat. Keep the model and rule code free of React imports so these can be added without a rewrite.

### Context for the agent

The product thesis is that diagramming quality drives adoption, so the canvas must feel instant and uncluttered. The rules and questions are the differentiator but come second. Prefer small, readable code over abstraction, and keep every rule independent so contributors can add one without touching the core.

## Groups and layers

Real architecture diagrams are nested, not flat. A cloud project contains a data lake, which contains raw, curated and consumption zones. A platform has a governance layer that spans everything. Without grouping, a flat graph becomes messy and is hard for non-technical audiences to read. This section adds two related ideas, which behave differently.

**Scope note:** the group container is needed for the data lake talk, so build the basic version right after the Phase 1 canvas, before presentation mode. Collapse, boundary rules and layer bands can follow later.

### Two concepts

- **Group:** a container drawn around blocks, such as a zone, a project boundary, a VPC or a team boundary. Blocks inside move with it. A group can be collapsed to a single box, and can be nested inside another group.
- **Layer:** a horizontal or vertical band for a stage or concern, such as ingestion, storage, processing, governance and consumption. A layer is mostly a labelled visual band and a semantic tag, and blocks are assigned to a layer by position or by an explicit field.

Groups are structural and real, so a block belongs to exactly one group. Layers are a lens, so they can cross groups, and a block has at most one layer.

### Data model additions

A group is a node of type group, and a block points at its parent. Naming and model conventions in the core data model is the reference for names.

```json
{
  "nodes": [
    { "id": "zone-raw", "type": "group", "name": "Raw zone", "props": { "kind": "zone", "collapsed": false } },
    { "id": "gcs-raw", "type": "storage", "name": "Raw bucket", "parent": "zone-raw", "layer": "storage", "props": {} }
  ],
  "layers": [
    { "id": "ingestion", "name": "Ingestion", "order": 1, "orientation": "column" },
    { "id": "storage", "name": "Storage", "order": 2, "orientation": "column" }
  ]
}
```

Rules for the model:

- `parent` is optional and must refer to a group node other than the block itself, and the chain of parents must not loop. A `parent` that breaks this is treated like a missing one, as Naming and model conventions says: ignored with a warning, and the file still loads.
- Group size and position live in `layout`, like any other node. A child's position is relative to its parent.
- `layer` is optional and must refer to an entry in `layers`. An unknown layer id shows a warning and is ignored, and the file still loads.
- Deleting a group asks whether to delete its children or release them to the top level. Never delete children silently.

### Groups in the editor

- Drag a block into a group to put it inside, and drag it out to release it. A group highlights while a block is dragged over it.
- Select several blocks and use a group action, or the keyboard shortcut, to wrap them in a new group.
- Resizing a group does not resize its children, and moving a group moves everything inside.
- Collapse and expand with a button on the group. A collapsed group shows as a single box with a child count. Edges to hidden children are drawn to the group border and keep their meaning.
- Groups can carry a kind, such as zone, project, network, team or generic, which sets a default colour and label style.
- A group can have properties like any block, such as region or data classification, with the active packs providing the property list.

### Layers in the editor

- A layers panel to add, rename, reorder and delete layers, and to choose horizontal or vertical bands.
- Layers render as light labelled bands behind the diagram. Assigning a block to a layer can be explicit, by the inspector field, or implicit, by dropping it onto a band.
- A layers toggle shows or hides the bands, so the same diagram can be shown with or without them.
- Highlighting a layer dims everything else, which is useful when presenting.

### Edges across boundaries

- Edges between blocks in different groups are valid and stay attached when groups move or collapse.
- Mark an edge as crossing a boundary automatically when its two ends sit in different groups of the same kind, such as two zones.
- This gives rules a hook: rules may ask about data moving between zones, regions or projects, and a pack can add a property for what crosses.

### Rules and packs

- Rules can read the parent, the group kind, the layer, and whether an edge crosses a boundary.
- Core rule ideas, to be validated with users: a block in a public-facing group that connects to a data store with no intermediate service, and a group with a single instance of everything.
- The healthcare pack can use zones for questions such as whether sensitive data moves from a restricted zone to a general one without encryption or access control.
- Packs can declare their own group kinds and default layers, so a data lake pack ships with raw, curated and consumption zones and the usual stage layers.

### Flows and presentation

- A flow step can highlight a whole group, or a whole layer, as well as individual blocks and edges.
- The player can collapse a group while telling the story at a high level, then expand it to show the detail.
- A step may zoom the view to fit a group, with a smooth animated move that respects the reduced motion setting.

### Build order

1. Add `parent`, group nodes and the `layers` array to the types and schema, with validation for cycles and unknown ids.
2. Render group nodes in React Flow using parent and child nodes, with resizing and moving the group together with its contents.
3. Add drag in and drag out, plus wrap selection in a group.
4. Add the group inspector and group kinds with default styling.
5. Add the layers panel and the layer bands, with explicit assignment.
6. Add collapse and expand, with edges redirected to the group border.
7. Add boundary-crossing detection and expose it to the rule engine.
8. Add group and layer highlighting and zoom to the flow player.
9. Add tests for cycle rejection, deleting a group, collapse with edges, and round-tripping through JSON download and upload.

### Acceptance criteria

- A user can draw a group around several blocks, move it, and see the blocks move with it.
- Dragging a block in or out of a group updates its parent.
- A collapsed group hides its children, keeps its connections, and expands back to the same layout.
- Layer bands show and hide, and highlighting a layer dims the rest.
- A file with a cyclic parent or an unknown layer loads with a warning and does not crash.
- Deleting a group never deletes its children without confirmation.
- Groups and layers survive reload and a JSON download and upload round trip.

### Open questions

- Should a block be allowed in more than one layer, for example a governance block that spans several stages?
- Should layers always be bands, or also be allowed as free-form coloured regions?
- How should edges to a collapsed group be labelled when several hidden children have different connections?

## UX guidelines

The diagramming experience is the product. If drawing is not fast and pleasant, nobody reaches the rules or the flows. This section is the reference for how the editor should feel and behave. Apply it to every story, and treat the checklist at the end as part of each story's definition of done.

### Principles

1. **Zero friction.** Open the page and draw within seconds. No sign-up, no setup, no tutorial required.
2. **Direct manipulation.** Every change is made by acting on the object itself. Dragging, resizing and connecting give immediate visual feedback.
3. **Never lose work.** Autosave, unlimited-feeling undo, and recoverable deletes.
4. **Quiet by default.** Chrome stays out of the way. Findings and hints inform without nagging.
5. **Forgiving.** Every action is undoable, destructive actions confirm only when they cannot be undone, and invalid files never corrupt the current diagram.
6. **Predictable.** Follow conventions from tools people already know, such as Figma, Excalidraw and draw.io, instead of inventing new gestures.
7. **Usable by everyone.** Keyboard access, readable contrast and reduced motion are requirements, not extras.

### Screen layout

- **Top bar:** diagram name, undo and redo, zoom control, present button, and a menu for file actions and settings.
- **Left panel:** the palette, with search and categories. It collapses to icons.
- **Centre:** the canvas, which takes all remaining space.
- **Right panel:** an inspector with tabs for properties, findings, flows, layers and comments. It shows the selection's properties by default and collapses fully.
- **Bottom bar:** a status line with zoom level, selection count, saved state, and the active packs.
- **Panels:** both side panels are resizable, collapsible, and remember their state. A single shortcut hides all panels for a clean canvas.
- **Responsive:** the editor targets desktop and laptop screens. On a narrow screen the side panels become overlays. Presentation mode must work on any screen size and on a projector.

### Canvas and navigation

- **Infinite canvas** with smooth pan and zoom. The canvas has no visible edge and content can be placed anywhere.
- **Pan:** hold space and drag, drag with the middle mouse button, two-finger scroll on a trackpad, or use the hand tool.
- **Zoom:** pinch, control or command with scroll, plus and minus keys, and a zoom menu with fit all, fit selection, 100 percent and zoom in and out. Zoom is clamped to a sensible range.
- **Fit to screen** runs on load and after opening a file, and is always one key away.
- **Minimap** is optional and togglable, shown only when the diagram is large.
- **Grid and snapping:** a subtle dot grid that can be toggled. Snap to grid and snap to other blocks' edges and centres, with alignment guides while dragging. Snapping can be turned off by holding a modifier key.
- **Zoom to detail:** at low zoom levels, hide small labels and properties so the diagram stays readable. At high zoom, show full detail.
- **Scroll position and zoom** are remembered per diagram and restored on reopening.

### Selection and manipulation

- Click to select, shift click to add to the selection, and drag on empty space to box-select. Select all with the standard shortcut.
- Move with the mouse or the arrow keys, with larger steps when shift is held.
- Resize from the corner and edge handles, with aspect lock on a modifier key. Minimum sizes keep labels readable.
- Multi-selection shows a shared bounding box and supports move, delete, align, distribute and group.
- **Copy, cut, paste and duplicate** work across the same diagram and across browser tabs, with pasted items offset slightly and given new ids. Edges between copied items are kept.
- **Align and distribute** actions in the toolbar and context menu for multiple selections.
- **Bring to front and send to back** for overlapping items.
- **Lock** an item to prevent accidental moves, shown with a small lock icon.
- **Context menu** on right click, with the actions that fit the item, and the same actions reachable from the keyboard.

### Connecting blocks

- Connection handles appear on hover or selection, not permanently, to keep the canvas clean.
- Drag from a handle to another block to connect. Dropping on empty space opens a small menu to create and connect a new block in one step.
- Valid targets highlight while dragging, and invalid ones are dimmed.
- Edges re-route smoothly when blocks move. Offer straight, curved and stepped edge styles, and allow adding a waypoint by dragging the middle of an edge.
- Edges carry a label, a direction arrow, and a visible sync or async style. Clicking an edge selects it and opens its properties.
- Reconnect an edge by dragging its end to another block. Delete with the key.
- Parallel edges between the same two blocks are offset so that they do not overlap.

### Palette

- Searchable by typing anywhere on the canvas, which opens a quick-add box. Pressing enter places the block at the cursor or connects it to the selected block.
- Grouped by category, with recently used blocks at the top.
- Drag to place, or click to place at the centre of the view.
- When a block is selected, a small suggestions strip shows likely next blocks, reordered from the active packs' suggestion data, with a one-line reason on hover.
- Each block has an icon, a short name, and a tooltip with a one-line description.

### Properties and inspector

- Forms are generated from each block's property schema, with the right control for each type: toggle, number, select, text.
- Edits apply immediately and are undoable, with no save button.
- Show defaults in a subtle style, so users can see what they have set versus what is automatic.
- Inline editing of a block's name by double-click or by pressing enter. Escape cancels and enter commits.
- Multi-selection edits show shared properties only, and mark mixed values clearly.
- Validation messages appear inline next to the field, in plain words.

### Findings and hints

- Findings appear in the panel and as small markers on affected blocks. They never block an action and never use modal dialogs.
- Severity is shown by icon and text as well as colour.
- Findings are phrased as questions, with the why one click away.
- A dismiss action asks for an optional reason. Dismissed findings can be shown again from a filter.
- Avoid alert fatigue: group repeated findings, cap how many markers show at once, and let users filter by severity or pack.

### Toolbar and tools

- A compact toolbar with the select tool, hand tool, comment tool and connect tool, plus a quick access group for the most-used blocks.
- Tools have single-key shortcuts, with a tooltip showing the key. The toolbar highlights the active tool.
- The comment tool and the present button are always visible, so reviewing and presenting are first-class.

### Keyboard shortcuts

The app follows common conventions, and every shortcut appears in a searchable shortcut help dialog opened with a question mark.

| Action | Shortcut |
| --- | --- |
| Undo and redo | Ctrl or Cmd Z, and Shift Ctrl or Cmd Z |
| Copy, cut, paste, duplicate | Ctrl or Cmd C, X, V, D |
| Select all | Ctrl or Cmd A |
| Delete selection | Delete or Backspace |
| Pan | Hold Space and drag |
| Zoom in, out, fit | Plus, minus, and 1 for fit |
| Group, ungroup | Ctrl or Cmd G, and Shift Ctrl or Cmd G |
| Quick add block | Start typing on the canvas, or press slash |
| Comment mode | C |
| Present | Ctrl or Cmd Enter |
| Hide all panels | Backslash |
| Shortcut help | Question mark |

### Files and sharing

- **Autosave** to local storage after every change, with a subtle saved indicator. Multiple diagrams can be kept, with a simple list to open, rename, duplicate and delete them.
- **Download and upload** the JSON file, and drag a file onto the page to open it.
- **Export** to PNG, SVG and Mermaid, with a choice of background and scale.
- **Recovery:** if the page crashes or a file is corrupt, offer the last good autosave.
- **Share link** for read-only view is a later feature, and needs a clear note that the data is in the link or on a server, whichever design is chosen.

### Presentation mode

- A clean fullscreen view with all editing chrome hidden, a slim control strip that fades after a few seconds, and a progress indicator.
- Large readable captions at the bottom, with at least a minimum font size that stays legible on a projector.
- Next and back by key, click, or on-screen buttons. Escape exits, and the editor position is restored on exit.
- Optional laser pointer and highlight, for pointing at parts of the diagram.
- Presenter notes are visible only to the presenter, if the later feature is built.

### Onboarding and empty states

- First launch opens nothing and offers a walkthrough of a first review — one question of a sample, resolved step by step — which opens the sample only when it is chosen; a linked or shared diagram a person came for is never offered over, and the offer is marked so their next visit of their own is offered still. A tip bar is dismissed with one press, and there is no forced tour.
- An empty canvas shows a friendly prompt, with the quick add shortcut and a few example starters, such as a web service with a database.
- A short examples gallery, including the data lake example, lets people see what good looks like.
- Contextual hints appear once, the first time a feature is used, and can be turned off.

### Visual design

- A calm, neutral design with generous whitespace, so the diagram is the focus. One accent colour for selection and actions.
- Light and dark themes, following the system setting by default, and a theme that is suitable for projectors.
- A consistent set of icons with a distinct shape per block category, so that blocks are recognisable without colour.
- Block colours come from category and pack, and use colours with enough contrast for the label text.
- Edges and labels stay legible at all zoom levels, with text that scales sensibly.
- Motion is short and purposeful, and is disabled when the user prefers reduced motion.

### Performance targets

- First load under two seconds on a normal connection, with packs and rarely used features loaded lazily.
- Dragging and zooming stay smooth with at least 300 blocks and 500 edges on a normal laptop.
- Rule evaluation re-runs in the background and never blocks typing or dragging. Debounce it, and keep findings from flickering.
- Autosave is debounced, and the file size stays modest for large diagrams.

### Accessibility

- Everything reachable by keyboard, including adding blocks, connecting, editing properties and moving through findings.
- Visible focus outlines, and a logical tab order across panels.
- Screen reader labels on controls, blocks and findings, with the selected block's name and type announced.
- Colour is never the only signal: use icons, shapes and text as well.
- Meets standard contrast ratios in both themes. Respects the reduced motion and reduced transparency settings.
- Touch support for tablets: tap to select, two-finger pan and pinch zoom, and large enough touch targets.

### Error handling and edge cases

- Invalid or very old files open with a clear message and a repair attempt where possible, and never overwrite the current diagram.
- Unknown block types and missing pack ids degrade to a generic block with a warning.
- Local storage full or unavailable shows a visible warning and offers to download the file.
- Messages use plain words and say what the user can do next, never internal error codes alone.

### Telemetry and privacy

- The app works fully offline once loaded. A local copy or the offline link editor asks for nothing beyond its
  own files, and the measurement is told to ignore pages that are not on the hosted addresses.
- The hosted site counts pages and, as feature events are added, features used through Umami, a cookieless
  service: no cookies, nothing stored in the browser, page addresses without their query or fragment, and
  nothing that names a visitor. The owner accepted counting on by default on 27 December 2026, replacing
  the earlier opt-in promise; the privacy page documents exactly what is sent.
- Because users may draw sensitive internal systems, the tool states clearly that data stays in the browser and the file. The names a visitor gives their diagrams and systems never leave the browser.

### UX checklist for every story

- Can it be done with the keyboard alone?
- Is it undoable, and does undo restore the exact previous state?
- Does it look right at low and high zoom?
- Does it work with reduced motion and in the dark theme?
- Is there a sensible empty state and a clear error state?
- Does it feel instant, with no visible lag on a diagram of 100 blocks?
- Would a first-time user find it without being told?

### Open questions

- How much touch and tablet support is worth building for the first release?
- Should there be a dedicated hand-drawn look as an optional style, to soften diagrams for early-stage discussions?
- Which one or two existing tools should be the explicit benchmark for how the canvas feels?

## Nice to have: collapse, expand and drill-down

> Preferred alternative: `07-linked-diagrams.md` has a block or a group open another diagram as a whole page, with the way back in the header, so nothing is re-laid out. That much is built; the modal the file proposes is not. The in-place collapse below stays optional.

**Status:** optional. Not required for the data lake talk, and not in the one-week order. Layout issues make this harder than it looks, so build it only after the core canvas, groups, flows and the GCP pack are solid.

The idea is a top-down walkthrough: show the system at a high level with groups collapsed, then expand them one at a time to reveal detail. The manual approach below avoids auto-layout entirely.

### How manual collapsing works

- Each group stores two sizes, an expanded size and a collapsed size, plus a flag for which one it shows.
- Collapsing shrinks the group to a small box showing its name and a child count. The children are hidden, not deleted, and keep their saved positions.
- Expanding restores the group to its stored size, with every child exactly where it was.
- Each group's state is independent. The visible diagram is a function of which groups are open, so any mix of open and closed groups must render correctly.

### Edge rule

- An edge always ends at the nearest visible item. If its child block is hidden, it ends at the border of the closest collapsed group above it.
- Several edges that land on one collapsed group may be drawn separately, or merged into one line with a small count. Start with separate lines and add merging only if it looks cluttered.
- Edges between two hidden items inside the same collapsed group are not drawn.

### Known difficulties

- **Overlap:** expanding a group makes it larger, so it may overlap its neighbours, because the author arranged the diagram with it collapsed. The first version only warns and lets the author drag neighbours away. A later version may push neighbours aside while expanded and restore them on collapse.
- **Edge routing:** edges rerouted to group borders can cross or bunch together, and may need manual waypoints.
- **Nested groups:** a group inside a collapsed group is hidden regardless of its own flag, and its flag is kept for when the parent opens.
- **Combinations:** with many groups, the number of open and closed combinations grows quickly. Test with a few representative combinations, not all of them.

### Using it in flows

- A flow step can store its own set of open groups, so the exact view for each step is saved and not clicked live.
- Moving to the next step animates the change, and respects the reduced motion setting.
- Add a default for a flow, such as start with all groups closed.

### Build order

1. Store collapsed and expanded sizes and the collapsed flag on each group, and validate them.
2. Add the collapse and expand button, hiding and showing children.
3. Redirect edges to the nearest visible item, with separate lines.
4. Add the overlap warning when expanding.
5. Add the per-step open group sets to flows.
6. Optionally add merged edges and push-apart behaviour.
7. Test a few combinations, including nested groups and edges that cross group boundaries.

### Acceptance criteria

- Collapsing and expanding a group restores every child to its previous position.
- Edges stay attached and never point at hidden blocks.
- A flow step can set the open and closed state of its groups, and playing the flow reproduces it.
- Files with collapse flags on missing groups load with a warning and do not crash.

### Open questions

- Is the overlap warning enough, or will push-apart be needed for the talk's diagram?
- Should the collapsed box be a fixed style, or show a small preview of its contents?
- Should drill-down eventually become a separate zoom-in view, like C4 levels, instead of in-place expansion?
