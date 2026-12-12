# Where the build stands

Against the stories in [the delivery plan](spec/01-overview-and-delivery-plan.md):

| Story | State |
| --- | --- |
| 1.1 to 1.7: foundation, model, canvas, inspector, undo and saving, the rule engine, the questions panel | Built. |
| 1.8: polish and first use | Partly. The first screen is empty, with the example, each pack's sample diagram and starters one click away. Not built: the example on first launch, with a tip bar. |
| 2.1 to 2.4 and 2.6: pack format, registry, palette and inspector from packs, the packs menu, the rule evaluator, the healthcare pack | Built. |
| 2.5: context-aware palette | Built. With one block selected the palette leads with likely next blocks and the reason; clicking adds it beside and joined to the selected block. |
| 2.7: contributor guide | Partly. "Add a pack" above is the guide. There is no template folder and no command that checks a pack. |
| 2.8: review comments | Not built. |
| 3.1 to 3.5: flows, presentation mode, failure variants, export and sharing | Built: the Flows tab, recording by clicking blocks, variants, presenting in full screen, and the diagram export (SVG, PNG, Mermaid). Not built: a share link and a standalone HTML file of a flow. |
| G.1: groups and layers | Built. Groups: drag in and out, wrap a selection, kinds, the group inspector, and a question before the contents of a group are deleted. Layers: bands, the Layers tab, a highlight, the inspector field. Not done: bands in exported pictures, and a link that crosses between layers marked for the rules. |
| G.2: the GCP data lake palette | Built: 24 blocks, a starter with three zones, six layers, suggestions, seven questions and a sample diagram. |
| G.3: the data lake sample diagram and flows | Built. The sample opens in one click and carries five scenarios, one for when the pipeline stops. |
| G.4: the UX baseline | Mostly built. What is left is in the list below. |
| G.5: collapse, expand and drill-down | Drill-down is built, by another way than the specification's collapse and expand: a block or a group opens another diagram, laid out by a person (see L.2 to L.5 below). Collapse and expand in place are not built, and are not planned: nothing in the canvas moves its neighbours. |
| Optional JSON policies | Not built. The specification does not schedule them. |
| On request, 5 December: blocks that sit on top of each other are found, outlined and moved apart | Built. Not in the specification. |
| On request, 5 December: the fixes asked for after testing across the four personas | Built: three critical bugs, seven improvements of impact, four of polish. |
| L.1 to L.7: modal expand of a section, linked diagrams, fold into a sub-diagram, presenting across diagrams, presenting aids, bundles ([spec 07](spec/07-linked-diagrams.md)) | Partly built, on 6 December, and differently from the spec in places: see [Another diagram](decisions.md#another-diagram). Built: L.2 a block or a group opens a saved diagram, from its marker or with `O`, with the way back in the header, the way back kept across a reload, and a missing target shown; L.3 the way back, which is a whole page and not a modal; L.4 moving a selection to a new diagram, which leaves one group that opens it and gives each outside block a stand-in there, not ports; L.5 a step that goes into another diagram, recorded by clicking the marker, and the presenter's return from it; L.7 a file of several diagrams. Not built: L.1 the section modal; a talk going deeper than one diagram; Tier 2. |
| On request, 7 December: a review of visual quality, code quality, ease of use, what a diagram can say and what it is like to draw one, agreed with a second reviewer | Built, ten changes: type around the canvas one step larger, with the type on the canvas held as it was; heavier connections in the projector theme; the count of open questions on a connection that has them; a mark on a block that has notes; layer bands that lie side by side, with names that are not written over each other; the reason under "Likely next" in two lines; zoom controls drawn like the tool dock; another icon for Cloud Composer; a user block in core, with no timeout question on a call a person makes; and a copy of the project under `.claude/` left out of the tests. Then three more, agreed the same way: an empty timeout is asked about gently, and only `0`, which says there is none on purpose, firmly; Download and Export are named buttons in the top bar; and a letter on its own always searches, the tools having moved to Shift and a letter. The reasons are in [the decisions](decisions.md). |
| The expression pass, agreed the same way on 7 December | Built: a connection says what it does and how it is carried, with a sentence in the inspector and the words on the line; a free note beside the blocks; and a legend, in an exported picture by default and on the canvas when asked for, leaving room in every fit. [The decisions](decisions.md) say why, including the three faults found only on screen: a key that was not a well-formed picture, a writing box that did not grow, and a note whose height lagged behind its width. |
| E.1 to E.3: draw real systems, fix, someone else draws ([spec 08](spec/08-evaluation.md)) | E.1 done once, by one agent, on 7 December: a checkout with a payment provider, change-capture ingestion, and a mobile app with live updates. What they showed is under "What a diagram can say" below. Nothing has been fixed from it, and nobody else has drawn. |
| On request, 7 December: a second review of the interface, by an agent that walked through it in a browser and was checked against the code by another | Built, fifteen changes: the best match of a search comes first; the view moves to show a block just added; messages stand above the bar for aligning; fits leave room for the small map; a selected dashed group has no second border; the Flows tab says what to do while recording; the blocks panel's search does not outlive its diagram or work unseen; a group's kind is written in an exported picture; the quick-add list ends on a row's edge; no question is counted while presenting; the mark of the end looks apart from the steps; the severity of a question sits level with the first line of its target; every form field has an id; and two icons. The reasons are in [the decisions](decisions.md). Four points from the same review are left for a design pass: see the list below. |
| On request, 7 December: a quieter interface, with nothing removed | Built, one commit for each change and `npm run check` green after each: the top bar keeps six buttons and everything else is under More with its key beside it; no dock of tools on the canvas, the keys said in the status line; the small map off until it is switched on under More and remembered; one card for a question asked of several blocks, which opens to list them; messages go with their diagram, are never shown twice over, and are not on show while presenting; every diagram opens on the Review tab. The rule and each choice are in [the decisions](decisions.md#panels). Not done from the same brief, by its own leave: the simpler editor for a scenario step. |
| On request, 12 December: the look as a system | Built. Colour, radius, shadow and duration were already tokens. Space, weight, the space between lines, the height of a control, the size of an icon, what lies over what and the width of a window are scales now too, and `src/styles/system.test.ts` finds a value written by hand. The look is as it was, a pixel here and there. Found while looking at the result, and fixed: the key of an exported picture wrote one meaning of a line over the other. [The design system](design-system.md) says what each scale holds, and [the decisions](decisions.md#the-look-as-a-system) why. |
| On request, 12 December: the site published from this repository | Built. sruja.ai is served by GitHub Pages from this repository alone: the workflow that checks every push and pull request publishes `main` as the site. There is one site and no staging site. [The decisions](decisions.md#the-site) say why. |

What the specification asks for and the built parts do not have yet. All of it is in the UX
guidelines unless another section is named.

- **Canvas:** a toggle for the grid; snapping to other blocks' edges and
  centres, with guides, and a key that switches snapping off; hiding small labels at low zoom; a
  zoom menu; a waypoint added by dragging a connection; a connection's end dragged to another block;
  aspect lock while resizing.
- **Layout:** side panels that resize; a tab and a tool for comments; a group of most-used blocks,
  which now has no place on the bar and would go under More; the suggestions strip.
- **Questions:** an icon for each severity (today a word and a colour); a reason when a question is
  put aside; a cap on the markers; filtering by severity or pack. A question asked of several blocks
  is one card since 7 December; questions from different rules that read alike are not grouped.
- **First use:** the example on first launch, with a tip bar.
- **A design pass on four points from the second review of the interface (7 December)**, to be
  agreed with the second reviewer as the rest was before any is built: connections that route
  around blocks, or waypoints dragged by hand and the side a connection leaves chosen by hand;
  layer band names that stay in view while the diagram is panned; more canvas on a laptop screen,
  between 1024 and 1280 pixels wide, where the panels leave under half the window; and a click on a
  question that leaves the Review tab open instead of opening Properties.
- **Files:** a share link; a standalone HTML file of a flow.
- **Access:** a screen reader is told each block's name, and whether it is a block or a group, but
  not its type; two existing blocks cannot be joined from the keyboard alone, except through the
  inspector; touch targets are not reviewed.
- **The file:** the `comments` array. The `flows` array is built.
- **Not measured:** first load under two seconds; 300 blocks and 500 connections.
- **What a diagram can say**, from drawing three real systems. Each needs a decision with the
  second reviewer before it is built:
  - **No block for a client app.** A mobile or web app had to be a service, so the rules asked what
    happens when "this instance dies" about an app on someone's phone, and about a timeout on the
    store on the device.
  - **No way to say a connection is a long-lived stream rather than a request.** Subscribing over a
    WebSocket is a call with no timeout on purpose, which the rules raise as firmly as they can.
  - **Managed stores.** A warehouse run by the provider is a database with one replica, which the
    rules ask about. Core has no way to say someone else replicates it.
  - **Timeout, retries and the breaker are offered on every connection**, including those that send
    or take, where they are the broker's or the receiver's and mean little here.
  - **The words on a line** can land nearer the other line when two connections join the same pair,
    and can be hidden when a line passes behind a block: the router does not route around anything.
  - **`db-no-cache` asks about a read that is a change capture**, where a cache is beside the point.
  - **"takes" names the head of its arrow**, the one that takes, where "sends" names the tail.
  - **Delivery guarantees** (at least once, in order, exactly once) have nowhere to go but the label.

Also not built, from the specification's open questions: an export of answered questions as design
notes, labelled as notes and never as a record of an audit; and clause-level references in the
healthcare pack, which need legal and compliance colleagues.

## Design notes

Why the code is as it is is in [the decisions](decisions.md), by area, and how it is arranged is in
[the README](../README.md#how-the-code-is-arranged).
