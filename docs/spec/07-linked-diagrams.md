# Linked diagrams, modal expand and smart presentation

Status: partly built on 6 December, and not in every way this file proposes. [Where the build stands](../build-status.md) says which stories are done, and [Another diagram](../decisions.md#another-diagram) records what was chosen instead. In short: a block opens another diagram as a whole page with the way back in the header, not in a modal; it opens from the marker on the block, or with `O` when the block is selected, while double-click and Enter rename as they do everywhere; a block carries `opens`, the id of the diagram it opens; a step carries `into`; and a moved selection leaves one group that is joined like a block, while the outside blocks joined to it get a stand-in in the new diagram, not ports. Extends `02-core-canvas-and-ux.md` (groups, and the collapse nice-to-have), `03-flows-and-presentation.md` and `06-animation-and-scenarios.md`.

## The idea

Humans lay out every diagram. The tool never expands, collapses or re-lays out anything in place. Going deeper works like a modal popup on a web page: the diagram you are on stays exactly as it is, dimmed and frozen underneath, and the deeper view opens above it on its own layer. Close it and you are back where you were, same camera, same selection, nothing moved.

Two things can open in that modal:

1. **A linked diagram.** A block carries a link to another saved diagram ("Ingestion, in detail"). The modal shows that whole diagram.
2. **A section.** A group, shown on its own. The modal shows only the group's contents, at the positions already stored for them, with its own camera. Nothing is re-laid out, so there is no layout problem to solve. This replaces in-place collapse (02, "Nice to have") as the preferred way to drill down.

Either one can be promoted to the full page ("Open full"), which is a normal diagram view with a back button.

## Why this and not auto-layout or in-place collapse

- Expanding a block in place pushes its neighbours around, or overlaps them. That is the layout problem the product refuses to take on.
- A modal needs no space on the parent canvas, so the parent's layout is never disturbed.
- Every level can be drawn once, well, by a person, and reused.
- For a talk, "dive in, look, come back" is the natural story shape.

## Behaviour

- **Opening:** double-click a block that has a link or a group, press Enter on it, or use the Open button in the inspector. A block with a link shows a small badge in its corner.
- **The modal** covers most of the screen, with the parent visible and dimmed at the edge. Its header has the title, a breadcrumb, Open full, and Close. Esc, clicking outside, or Close return to the parent. The parent's camera and selection are not changed.
- **Stacking:** a modal may open another from inside it, to a depth of three. The breadcrumb shows the path; clicking a crumb closes down to it.
- **View only first.** In the first version the modal pans, zooms, selects and presents. It does not edit. Editing happens in Open full, where undo already works. This keeps one undo history per open diagram.
- **Section modal:** shows the group's descendants and the connections among them. A connection that crosses the group's border is drawn as a stub ending in a labelled port on the modal's edge, such as "from Streaming job" or "to BigQuery". Ports are derived, never stored.
- **Linked-diagram modal:** shows that diagram as saved, with its saved view.
- **Broken links:** if the target diagram is gone, the block shows a warning badge and the inspector says so. Nothing else breaks.
- **Reduced motion** replaces the open and close animation with a cross-fade. The animation is a short zoom from the block into the modal, about 200 ms.

## Data model

Optional and additive. Old files load unchanged.

```json
{ "id": "n7", "type": "gcp.dataflow", "name": "Ingestion", "link": { "diagram": "d_3f9a", "name": "Ingestion, in detail" } }
```

- `link.diagram` is the stored diagram id. `link.name` is kept so a link can be repaired by name when ids change.
- Stored ids are generated in the browser, so a single downloaded diagram cannot carry stable links. Linked work is shared as a **bundle** (a file holding several diagrams and the links among them; see L.7). A single file with links that point nowhere loads, shows the broken-link badge, and can be re-linked by name.
- A section needs no new field. It is a group's id.
- Fold selection into a sub-diagram (L.4) creates a new stored diagram and replaces the selection with one linked block. Ports on the new diagram are positioned by the author and stored as ordinary blocks of type `port` named after the crossing connection; they are the one case where the modal view is not purely derived.

## Presentation across diagrams

The step shape in `src/model/types.ts` is unchanged except for optional fields. Reconcile with 06: its what-if drafts and variants (`base`, `branchAfter`) stay as they are and work with these.

```ts
Step = {
  // existing: id, type, caption, actor?, edge?, nodes?, failedNodes?, parallel?
  open?: string            // id of a block with a link, or of a group, in the diagram being presented
  camera?: { fit?: string[]; zoom?: number }   // optional override of the follow camera
  callouts?: { node: string; text: string }[]  // short labels pinned to blocks for this step
}
```

- While a step has `open`, the modal is up and the step's `edge`, `nodes` and `failedNodes` refer to blocks **inside** the opened diagram or section. The next step without `open` closes it.
- Recording: clicking a block that has a link or a group during recording offers "Dive in" and records an `open` step. Clicking inside the modal records hops as usual.
- Present mode: arrow keys step through, and opening and closing happen as part of the steps. Esc leaves, as now. Following the camera inside the modal uses the same fit logic as 06.
- A step whose `open` target is missing plays as a note with the caption, and a warning is shown while authoring.

## Smart diagramming and presenting (tiers)

**Tier 1, the core of this file** (stories L.1 to L.5): section modal, linked modal, stack and full-page route, fold selection, cross-diagram steps.

**Tier 2, after Tier 1 has been used on real systems** (L.6, L.7):
- Callouts, laser pointer, spotlight on a block, and a pen to draw on the screen while presenting.
- Executive and Engineer views: a view hides blocks tagged as detail, without moving the rest.
- Peek: hovering a linked block shows a small preview of the target diagram.
- Findings roll-up: a block with a link shows the count of open review questions inside the target.
- Command palette: jump to any block or diagram by name.
- Presenter window: a second window with notes and the next step, kept in step through `BroadcastChannel`. Move this to Tier 1 if the talk uses a projector on a second screen.
- Auto tour: draft a flow that dives into each linked diagram in turn, for the author to edit.
- Bundle export and import.

**Tier 3, only if people ask:** trace and what-if across diagrams with connection `relation` kinds (calls, feeds), a rule that checks a port's contract against the other side, reusable sub-diagrams, flatten a link back into the parent, zoom-to-dive.

## Stories

Each is checked against the UX checklist in `02-core-canvas-and-ux.md` before it is done.

### L.1 Expand a section in a modal
As a presenter, I open a group in a modal to show its inside, so that I do not disturb the layout.
- Given a group with blocks and connections, when I double-click it, the modal shows its descendants at their stored positions, and Esc closes it.
- The parent's camera, selection and positions are the same before and after.
- Connections crossing the border show as labelled ports. An empty group opens and says it is empty.
- Tests: the section view is a pure function of the model and the group id.

### L.2 Link a block to a diagram and open it
As an author, I link a block to another saved diagram, so that each level is drawn once.
- The inspector has a Link field listing saved diagrams, and Remove link. A linked block shows a badge.
- Opening shows the target in the modal, view only. A missing target shows the warning badge and a message.
- Setting or removing a link is one undo step. Links round-trip through the file, and a file without links loads as before.

### L.3 Stack, breadcrumb and full page
- A modal may open another to depth three. The breadcrumb works. Open full switches to that diagram as the open one, with a Back button to return to the one before.
- The address records the open diagram and the modal path, so a reload restores them. Nothing here changes saved files.

### L.4 Fold a selection into a sub-diagram
- With blocks selected, "Move into new diagram" creates a stored diagram with those blocks and the connections among them, and leaves one linked block at the selection's centre.
- Connections that crossed the boundary are kept on the linked block. The new diagram gets a `port` block per crossing connection.
- It is one undo step on the parent. Undo removes the link; the new diagram is kept in the list and named so it can be found.

### L.5 Presenting across diagrams
- A flow may contain `open` steps. Presenting plays the dive in, the steps inside, and the return, with the camera following as in 06.
- Recording a dive records an `open` step. Variants and what-if from 06 work on flows that contain `open` steps.
- Reduced motion is respected. A missing target is a note step.

### L.6 Presenting aids (Tier 2)
Callouts, spotlight, laser and pen, Executive and Engineer views, peek on hover. Each is its own small story with its own acceptance line, written when it is scheduled.

### L.7 Bundles and roll-ups (Tier 2)
Export and import several linked diagrams as one file with stable ids; findings roll-up on a linked block; rules may read the whole workspace, read-only, for cross-diagram questions such as "this block is linked but the target has no entry point".

## Order of building

L.1, then L.2, L.3, L.5, L.4, then the Tier 2 items in the order a real talk needs them. L.1 first because it needs no new data and proves the modal.

## Quality loop for the agent

After each story, draw a real system that uses it (see `08-evaluation.md`), look at it in the browser at laptop and projector sizes, and fix what feels clumsy before moving on. Count clicks for the common paths (dive in, come back, record a dive). If a path takes more than two actions, simplify it.

## Not in scope

Auto-layout, in-place expand or collapse, editing inside the modal in the first version, a backend, sharing by link.

## Open questions

- Does the talk use a projector on a second screen? If so, the presenter window moves into Tier 1.
- Should a section modal be editable later, or always view only?
