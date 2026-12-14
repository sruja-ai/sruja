# 12. Three more kinds of diagram

Proposed on 13 December 2026, and built on 14 December 2026 in the order the proposal asks for.
What was built, and the one place the build stopped short of the proposal, are in
[What was built](#what-was-built).

From plan 2, task 2.4: "**C4 levels:** person, software system, container, component, using the
existing 'opens another diagram' link between levels. **Sequence view:** generated from an existing
flow (its steps already name connections), shown as lifelines. Export to SVG and Mermaid.
**Deployment view:** regions, zones, clusters and networks as group kinds. Not planned unless the
owner asks: class, state and database schema diagrams."

## What there is now

- A block or a group opens another diagram, with the way back in the header. Beginning a diagram
  for a block opens it with what feeds the block on the left, what it feeds on the right, and an
  empty frame for its parts ([decisions](../decisions.md#another-diagram)). This is a step down a
  level, without the levels named.
- A scenario is a list of steps. Each step has a line to read and names a connection, which a dot
  travels along while both of its blocks light; or names blocks; or holds steps that play at the
  same time; or shows blocks as out of action. A variant plays another scenario's steps up to one,
  then its own ([the diagram file](../diagram-file.md)).
- A diagram is exported as SVG, PNG and Mermaid. A scenario is not.
- Groups have five kinds: zone, project, network, team and a plain group.
- The inside of one program is drawn with the Component design pack, in four layers, and a service
  opens the diagram of its parts ([16](16-component-design.md)).

## Sequence view

**Shown.** Under a scenario on the Flows tab, **Show as a sequence** opens a sheet with the
scenario drawn as lifelines.

- One lifeline for each block the scenario touches, in the order of first appearance.
- Each step: its line to read, and under it an arrow from the block at the tail of its connection
  to the block at its head. A line that waits for an answer is a full arrow. One that sends, takes
  or streams is dashed.
- A step that names blocks and no connection is a note across them. Steps that play at the same
  time are boxed side by side. Blocks out of action are crossed from that step on.
- A step that goes into another diagram is a box of its own, with the diagram's name.

**Exported.** Mermaid, as a `sequenceDiagram`: the blocks as participants, the arrows, `Note over`
for notes, `par` for steps at the same time. A variant is exported with the steps it shares, and a
note where it branches. SVG from the app's own writer, as the diagram is, and PNG from that.

**Not kept.** Nothing is written to the file. The sequence is read from the scenario each time, so
it cannot disagree with it.

**Left out.** Playing it, as the canvas plays a scenario: the talk stays on the canvas. Editing a
step from the sequence view. Bars for how long a block is busy. A block that calls itself.

## C4 levels

**A level for each diagram.** One of system context, containers, components, or none. It is set with
nothing selected, in the inspector, and is written in the file with the diagram. The header shows it
beside the diagram's name.

**Going down a level.** Beginning a diagram for a block gives the new diagram the level below. What
is outside stands in at the edges, as it does now: at the container level, the person and the other
systems.

**The blocks.** A person is a user block, a container is a service, a database or another of core's.
One block is added: **software system**, for the system in the middle of a context diagram. The
component level is [the Component design pack](16-component-design.md), which was built before
this and is that level.

**The review** is asked at every level as it is now, and at the component level as
[16](16-component-design.md) says: nothing inside one process is asked about timeouts, retries or
instances.

**Left out.** The technology line C4 writes under a container's name. It is a note for now.

## Deployment view

Kinds for groups: **region**, **cluster**, and the zone and network there are, drawn inside one
another. A block inside a cluster runs there. The legend already says what each kind is.

Its question, of how traffic moves to a standby and how much data can be lost, is plan 2's task 0.4.
That was decided on 13 December: a region is a kind of group, and it is asked what moves traffic
to a standby and how much data is lost when one region takes over. So the region kind is built,
and the cluster kind is what is left.

## What the owner decides

1. **The order of the rest.** The component pack of [16](16-component-design.md) came first, and
   is built: it used what was there, and mends the evaluation's noisiest result. Then the sequence
   view, which is the only one here that shows something at a review the app cannot show now, is
   built from what a scenario already holds, and writes nothing to the file. Then the context and
   container levels of C4, which are a property and one block. The deployment view last: its region
   kind is built, and its cluster kind is not.
2. **Whether the technology line of a container is wanted** in the first pull request of the levels.

## Pull requests, one change each

1. The sequence view in its sheet, from the Flows tab.
2. Its export to Mermaid, and to SVG and PNG.
3. The level of a diagram: the inspector, the header and the file.
4. The software system block, and the level below when a diagram is begun for a block. A service
   opens its component diagram as a block opens another diagram today.
5. The cluster kind. The region kind came with 0.4.

## Done when

- A scenario with steps of every kind is shown as a sequence, and its Mermaid opens in a Mermaid
  renderer with nothing lost but its exact places. Seen at 1440 by 900 and at 1920 by 1080, in the
  three themes.
- A diagram has its level, keeps it through a save and a share link, and a diagram begun for a block
  has the level below.
- The twenty examples and the trap drawing are asked what they were.
- Files from before open unchanged.

## What was built

Built on 14 December 2026, one pull request per part, in the order above:

- **The sequence view.** Under a scenario on the Flows tab, **Show as a sequence** opens a sheet
  with the scenario drawn as lifelines: one for each block the steps touch, in the order of first
  appearance; an arrow for each step that travels a connection, full when it waits for an answer and
  dashed when it sends; words across the blocks a step names; the steps that play at the same time
  in a frame with each part's words in a box of its own, side by side; a step that goes into another
  diagram as a box with that diagram's name; and a block marked down crossed out from its step on.
  A variant shows the steps it shares, then a divider where it goes its own way. The picture is a
  plain function of the diagram and the scenario, in `src/model/sequence.ts` and `src/io/sequence.ts`,
  so it cannot disagree with them.
- **Its exports.** The sheet offers the Mermaid to copy and `.mmd`, `.svg` and `.png` to download:
  `participant`, the arrows, `Note over` for the words, `par`/`and` for the steps at the same time,
  `deactivate` for a block crossed out, and a note where a variant branches. Nothing is written to
  the file.
- **The level of a diagram.** `level` after `version` in the file: `system-context`, `containers` or
  `components`, left out when it is none of them. Set with nothing selected in the inspector, shown
  beside the diagram's name. One this version does not know is left out when the file opens, with a
  warning, so a file from a newer version still loads. The review is asked as it was at every level.
- **The software system block, and the level below.** Core has a **Software system** block in a
  Systems category, for the system in the middle of a context diagram: a black box the rules ask
  nothing about on its own, since what it is made of belongs in the diagrams its parts open. A
  diagram begun for a block is given the level below the one it is drawn at — the component level
  from a diagram with no level, none from a component-level diagram — so a service still opens the
  diagram of its parts as it does today.
- **The cluster kind.** A group can be a cluster, with its own colour and a whole edge, like a
  region. The legend, the picture and the inspector offer it where every kind is.
- Where the build stopped short of the proposal: the done-when asks for the sequence to be judged
  at 1440 by 900 and at 1920 by 1080 in the three themes; it was judged at the window's own size,
  and the picture is the same drawing the exports keep, so what was seen is what is kept.
  The technology line under a container's name stays out, as the proposal leaves to the owner.
