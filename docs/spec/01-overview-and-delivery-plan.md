# Overview and delivery plan

> Sections referred to by name are listed per file in `README.md`.

## Start here (for the coding agent)

The instructions for the coding agent are in `README.md`, under Start here, and are not repeated here. In short: read this whole document first, then follow the One-week execution order inside the Delivery plan, working from the top, one story at a time, and stopping where the time ends. Do not start a later item before the earlier ones are working, and do not start Phase 2 (packs, the healthcare pack and comments) until the items above it are done.


A browser-based, no-install canvas where you draw a cloud backend system from building blocks. A rule engine asks the awkward design-review questions: what happens at ten times traffic, when the cache dies, when this call hangs. Animated flows then walk any audience through how the system works, step by step, without building it.

## Who uses it

**The senior engineer or architect** is the primary user. They draw the system, own the model, and use the review questions to find gaps before a design meeting.

**The tech lead or staff engineer** uses it as a design review aid, walking a small group through the diagram and the open questions.

**The junior or mid-level developer** uses it as a learning tool. The questions teach them what experienced architects check for, without needing a mentor in the room.

**The product manager or engineering manager** is a reader, not an author. They look at the flow and the risk list to understand trade-offs and ask better questions.

**The platform or security team** contributes rule packs that encode their standards, so every team gets the same checks.

## Greenfield stories

1. As an architect starting a new service, I want to drag in a service, a database, a queue and a cache, and immediately see what I haven't thought about, so my first design is already stronger.
2. As a tech lead preparing a design review, I want a list of open questions generated from the diagram, so I walk in with the gaps already identified instead of discovering them live.
3. As a junior developer designing my first system, I want each question to explain why it matters, so I learn the reasoning and not just the answer.
4. As a product manager, I want to see the main flows animated on the diagram, so I can follow how a request travels and where it can fail.
5. As a team in a workshop, I want to answer each question on the canvas, such as adding a circuit breaker or a replica, and see the question disappear, so the review feels like progress.

## Brownfield stories

6. As an engineer inheriting an existing system, I want to sketch what exists today and see the risks, so I know where it is fragile before I change anything.
7. As a tech lead proposing a change, I want to model the current design and the proposed design side by side, and compare the open questions in each, so the case for the change is concrete.
8. As an architect planning for growth, I want to mark expected traffic growth on an entry point and see which components the rules flag first, so I know what to scale or redesign.
9. As an engineer after an incident, I want to model the failing path and confirm the rules would have flagged it, then keep the rule in our pack so it never happens again.
10. As a new joiner, I want to open the team's diagram and read the open questions and past decisions attached to it, so I get context faster than from a wiki.

## Team and community stories

11. As a platform team, I want to publish a rule pack with our standards, such as every external call needs a timeout and every database needs a backup, so teams get consistent checks without manual policing.
12. As a security engineer, I want a security pack that asks about authentication between services, secrets, and data at rest, so security gets raised at design time.
13. As an open source contributor, I want to add a rule as a small declarative file, without touching the core, so contributing is easy.
14. As a user working with an AI assistant, I want the model to be clean JSON with a schema and a linter, so my assistant can read, edit and validate the diagram on my behalf.
15. As a team, I want the diagram and its exact layout saved in a text file in git, so reviews and history work like any other code.

## Where it adds value

**Versus diagramming tools** such as draw.io, Lucidchart, Excalidraw and Structurizr: those draw boxes and stop. Here the boxes carry meaning, so the tool can reason about them and ask questions. The diagram becomes a checkable model.

**Versus load testing and chaos tools** such as k6, Gremlin and similar: those need a real running system. This works at design time, before anything is built, and costs nothing to try.

**Versus simulators** such as CloudSim and SimGrid: those are research tools that need numeric models and expertise. This is deliberately qualitative: it asks questions and does not predict numbers.

**Versus asking a chatbot**: a chat review is one-off and forgets. A structured model gives repeatable checks, regression detection when the design changes, and a place to keep decisions. An AI assistant can sit on top of it rather than replace it.

**The honest gap it fills**: structured, repeatable, design-time architecture review that anyone can run and anyone can extend with their own rules.

## Risks to watch

- Rules that are too generic produce noise, and people stop reading them. Quality over quantity.
- If setting properties on blocks feels like paperwork, people will not do it. Sensible defaults matter.
- It must be useful in the first five minutes, with one or two blocks, or it will not get tried.
- Scope is the biggest risk. The plan holds groups, flows, packs, comments and a data lake palette. The earlier project stalled for this reason, so treat everything after the core canvas as a menu, and let real feedback decide what is built next.
- Facts in domain packs, such as cloud service names and compliance wording, can be wrong or go stale. Verify them against official sources, and keep compliance content as guidance only.

## Suggested first release

Cloud backend vocabulary only, starting with the core blocks (service, database, cache, queue, load balancer, external system) plus a GCP data lake palette. Groups and layers for zones and stages, animated flows with a presentation mode, and a small set of strong rules. Browser only, JSON model with schema, layout stored alongside the model, no AI at first. The Delivery plan has the exact order.

## Build plan

Start on React Flow, make the first thirty seconds delightful, and add rules only once the canvas feels good.

### Decisions so far

- **Audience and scope:** cloud-based distributed backend systems only. Embedded and hardware get their own rule packs later.
- **Canvas:** React Flow (MIT licence). Excalidraw (MIT) is the fallback if drawing does not feel good (see First prototype slice); tldraw is dropped because production use needs a licence key.
- **Vocabulary:** C4 naming and zoom levels, with our own properties on top (sync or async, timeout, replicas, statefulness).
- **Model:** plain JSON with a schema, plus a linter. Layout positions are stored separately so the diagram reloads identically.
- **Hosting:** browser only, no sign-up, no backend. The model lives in local storage or a downloaded file.
- **AI:** not in v1. Add a bring-your-own-key chat or an MCP server later, on top of the same JSON.
- **Exports:** Mermaid, SVG and PNG for the diagram, and a standalone HTML file for a flow. Structurizr DSL export and Mermaid import are later ideas.
- **Packs:** bundled with the build, loaded lazily on selection, with no loading from files or URLs. New packs arrive through pull requests.
- **Comments:** file-based, stored in the diagram JSON, with discussion left to chat tools.
- **Compliance:** guidance only, phrased as questions, never as a verdict.
- **Presenting:** flows are a custom player inside the canvas, not an adopted slide framework.

### First prototype slice

1. A React Flow canvas with the core node types, a side palette, and edges that carry a sync or async property.
2. An inspector for editing properties, plus undo and redo and save and load.
3. Basic groups and layers, so zones can be drawn.
4. One or two rules that fire, shown in a review panel.
5. Check: does it feel good to open and draw in? If not, try Excalidraw before going further.

This list is a summary. The Delivery plan and its One-week execution order are the source of truth for what to build and in which order.

### Next steps after the prototype

1. Flows and presentation mode, to explain a system step by step to any audience.
2. A GCP data lake palette with zones and layers, which also serves as the first example pack.
3. About ten strong rules, such as missing timeouts, single points of failure, and no circuit breaker.
4. Context-aware palette suggestions, and the rule pack format: declarative files with TypeScript functions for complex rules, all bundled with the build.
5. The healthcare compliance pack and file-based review comments.
6. Mermaid export and shareable links, then an optional AI layer via MCP or a bring-your-own-key chat.

The Delivery plan has the exact order and the stories behind each item.

### Open questions

- What is the one thing that makes the first thirty seconds feel different from every other canvas?
- How much do we have to fight React Flow for resizing, grouping and copy and paste?
- Which two or three rules are strong enough to make someone say "oh, that's useful"?

### Competitors to look at before committing

Tracewire, Breakscale, SysSimulator, Preempt, and Microsoft's open-source architecture review agents. The simulators focus on traffic and chaos; the gap we are aiming at is a free, browser-based, rule-pack-driven design review.

## Delivery plan

Three phases. They are built in the order of the One-week execution order below, which differs from the phase order in one way: Stories 3.1 to 3.3, the first part of Phase 3, come before Phase 2 because they depend only on the model and the canvas. Other than that, do not start a phase until the previous one meets its exit criteria. Each story below has a short list of tasks. Where a story needs more detail, it points to the section that has it.

**What fits in a weekend:** Stories 1.1 to 1.4, which give a canvas with the six blocks, an inspector and a valid model, plus a first pass at Story 1.6 with one or two rules. That slice is enough to judge whether the drawing experience feels good. The rest of Phase 1 follows over the next few sessions.

| Phase | Theme | Detail lives in |
| --- | --- | --- |
| 1 | Core canvas, core rules, persistence | Coding agent brief |
| 2 | Packs and the healthcare compliance pack | Packs and the healthcare compliance pack |
| 3 | Flows and presentation mode | Flows and presentation mode |

### One-week execution order

The owner plans to present a data lake architecture talk about one week after this plan was written, using this tool in place of slides if it is ready. Slides already exist as a fallback, so there is no pressure and no scope is cut. This is only an order of execution: work through the list from the top, and stop wherever the week ends. Anything not reached stays in the plan for later.

1. **Stories 1.1 to 1.5 and G.4:** project foundation, model, canvas and palette, inspector, undo and redo, save and load, plus the UX baseline (layout, pan and zoom, snapping, shortcuts, copy and paste). This is the base everything else needs.
2. **Story G.1:** basic groups and layers, so zones and stages can be drawn. The data lake needs them.
3. **Story G.2:** the GCP data lake bundled palette, with its default zones, layers and suggestions, without waiting for the full pack system.
4. **Stories 3.1 to 3.3:** the flow model, the flows panel with recording, and presentation mode. This is the part the talk needs most.
5. **Story G.3:** the data lake sample diagram and its flows, rehearsed in presentation mode.
6. **Story 1.8:** first-use polish, plus a clean look suitable for projecting on a screen.
7. **Stories 1.6 and 1.7:** the rule engine, the five core rules and the findings panel.
8. **Stories 3.4 and 3.5:** failure variants, then export and sharing, including a standalone HTML export of a flow.
9. **Phase 2, Stories 2.1 to 2.8:** packs, the healthcare pack, the context-aware palette, the contributor guide and review comments.
10. **Story G.5, optional:** collapse, expand and drill-down, only if everything above is solid.

Story numbers refer to the stories in the phases below, and the G stories are in the Cross-cutting stories subsection.

Guidelines for this order:

- Phase 3 Stories 3.1 to 3.3 depend only on the model and canvas, not on rules or packs, so they can be built early without rework.
- Keep the model free of any coupling between flows and rules, so the order can change later without a rewrite.
- Test presentation mode on a projector-sized screen and at a large font size, because the audience will be reading from a distance.
- Do a full rehearsal with the real data lake diagram a day or two before the talk, and fix only what breaks the flow of the demo.
- If the player is not solid by the day before the talk, fall back to slides, and keep building afterwards.

### Phase 1: Core canvas and rules

Goal: a user opens the page, draws a small system, and sees review questions within thirty seconds.

**Story 1.1: Project foundation**

- Scaffold Vite, React 19 and TypeScript 7, with strict mode, linting and formatting.
- Install React Flow, Zustand and Vitest, checking each package's latest stable version first.
- Set up the folder layout from the brief and a README with the commands to run, build and test.
- Add a GitHub Actions workflow that runs build and tests.

**Story 1.2: Model and validation**

- Define TypeScript types for nodes, edges, layout and findings.
- Write the JSON Schema and a validator that returns clear error messages.
- Add defaults for each core node type so a new block is valid with no editing.
- Unit test the validator with good and bad files.

**Story 1.3: Canvas and palette**

- Render the React Flow canvas with a custom node component for each of the six core types.
- Build the palette with drag to add.
- Add connectable handles, a node resizer, delete by key, and snapping.
- Style sync edges as solid with animation, and async edges as dashed.

**Story 1.4: Inspector**

- Show an editable form for the selected node or edge properties.
- Generate form fields from each type's property definitions, not hard-coded per type.
- Update the model on every change.

**Story 1.5: Undo, redo and persistence**

- Keep a history stack of model snapshots, capped at 100.
- Support undo and redo by keyboard and button.
- Save to local storage on change, and restore on load.
- Add JSON download and upload, with a clear error on invalid files that leaves the current diagram untouched.

**Story 1.6: Rule engine and core rules**

- Define the finding type and a rule registry, with one file per rule.
- Implement the five core rules from the brief, each with a firing test and a non-firing test.
- Recompute findings on every model change, efficiently enough to feel instant.

**Story 1.7: Findings panel**

- List findings sorted by severity, with the question, the why and any suggestion.
- Clicking a finding selects its target on the canvas.
- Allow dismissing a finding, stored in the model.

**Story 1.8: Polish and first-use experience**

- Start with a small example diagram so the first screen is not empty.
- Add sensible empty states, keyboard shortcut hints, and a fit-to-screen control.
- Check that the first thirty seconds feel fast and uncluttered.

**Phase 1 exit criteria:** every acceptance criterion in the Coding agent brief passes, build and tests are green, and one person who has not seen the tool can draw a small system and understand the findings without help.

### Phase 2: Packs and the healthcare pack

Goal: the same app, with switchable packs that add blocks, properties and rules, plus file-based review comments. Details are in the packs section and the Review comments section.

**Story 2.1: Pack format and registry**

- Define the pack manifest type and schema.
- Move the core palette, properties and rules into a built-in core pack that uses the same format.
- Build a registry that validates and activates packs.

**Story 2.2: Dynamic palette and inspector**

- Build the palette and inspector forms from active packs.
- Show unknown block types as generic blocks with a warning, so files always load.
- Group palette blocks by category.

**Story 2.3: Pack selection UI**

- Add a packs menu with a toggle per pack, with core always on.
- Save active pack ids in the diagram file.
- Load bundled packs lazily with dynamic imports when switched on.

**Story 2.4: Declarative rule evaluator**

- Implement conditions over the graph, such as type matches, property comparisons and connected-to checks.
- Support tags, so one rule can apply to many block types.
- Allow a rule to be a TypeScript function inside the pack folder when a condition is not enough.
- Group findings by pack in the panel.

**Story 2.5: Context-aware palette**

- Add weighted suggestions between block types in packs.
- Reorder the palette when a block is selected, showing likely next blocks first with a one-line reason.

**Story 2.6: Healthcare compliance pack**

- Add the data properties and the ten starter rules from the packs section.
- Show the guidance-only notice, with questions phrased as prompts, and no scores or pass and fail wording anywhere.
- Add optional reference links on rules, after review by your legal and compliance colleagues.

**Story 2.7: Contributor guide**

- Document how to write a pack, with a worked example and a template folder.
- Add a validation command that checks a pack's manifest and rules.

**Story 2.8: File-based review comments**

- Add comment types and the `comments` array to the schema, with validation and orphaned-target handling.
- Add comment mode, an author name setting, badges on blocks, and a comments panel with filters.
- Add resolve and reopen with notes, and link findings to comments, including dismiss with a reason.
- Add import comments from another file, with a merge summary and no duplicates.
- Details are in the Review comments section.

**Phase 2 exit criteria:** every acceptance criterion in the packs section and the Review comments section passes, a new pack can be added by creating one folder with no change to core code, and the healthcare pack has been shown to at least one colleague.

### Phase 3: Flows and presentation

Goal: explain a system to non-technical people with an animated, step-by-step walkthrough. Details are in the flows section.

**Story 3.1: Flow model**

- Add flow and step types and the `flows` array to the schema, with validation.
- Handle missing node or edge ids gracefully.

**Story 3.2: Flows panel and recording**

- Add create, rename, duplicate and delete for flows.
- Add record mode, where clicking nodes and edges adds steps, and a caption editor with drag to reorder.

**Story 3.3: Presentation mode**

- Build the fullscreen player with next, back, keyboard control, dimming and a flow picker.
- Add the animated dot along highlighted edges, and the reduced motion fallback.
- Keep player state out of the undo history.

**Story 3.4: Failure variants**

- Add duplicate as variant, and failed node styling in red.

**Story 3.5: Sharing and export**

- Add export of the diagram as Mermaid, SVG and PNG, with a choice of background and scale, as the UX guidelines ask.
- Add export of a flow as a standalone HTML file, and optionally as an image or short video.
- Add a shareable link that opens straight into present mode.

**Phase 3 exit criteria:** every acceptance criterion in the flows section passes, and a non-technical person can follow a five-step flow without explanation.

### Cross-cutting stories: groups, GCP pack and UX baseline

These stories sit outside the three phases because the data lake talk needs them early. They appear in the One-week execution order. Each follows the matching section for its details.

**Story G.1: Groups and layers, basic**

- Add `parent`, group nodes and the `layers` array to the types and schema, with cycle and unknown-id validation.
- Render group nodes with parent and child behaviour, so moving or resizing a group works with its contents.
- Add drag in and out, wrap selection in a group, and the group inspector with kinds.
- Add the layers panel and the layer bands, with explicit assignment.
- Exit: a user can build a zone with blocks inside, move it, and show or hide layer bands.

**Story G.2: GCP data lake bundled palette**

- Create the palette file with about fifteen blocks, categories, colours, defaults and generic icons, in the pack file structure.
- Add the one-click starter that drops a data lake group with raw, curated and consumption zones.
- Add the suggestions file and show next-block suggestions when a block is selected.
- Exit: a recognisable GCP data lake can be built from palette blocks alone.

**Story G.3: Data lake sample diagram and flows**

- Build the talk's real data lake as the sample diagram, or the generic one if the real one is not ready.
- Add at least two sample flows, such as a new event arriving and a nightly batch load.
- Check that both read well on a projector in presentation mode.
- Exit: the sample loads in one click and plays two flows end to end.

**Story G.4: UX baseline**

- Implement the screen layout, the infinite canvas with pan, zoom and fit, the grid with snapping and guides, and the keyboard shortcuts in the UX guidelines.
- Add copy, paste, duplicate, align and distribute, and the context menu.
- Add the quick-add box and the shortcut help dialog.
- Exit: every item in the UX checklist passes for the core canvas.

**Story G.5 (nice to have): Collapse, expand and drill-down**

- Add per-group collapse and expand, with stored sizes and a collapsed flag. See the Nice to have: drill-down section.
- Optional and not part of the one-week order. Build it only if everything above is solid.

### Later ideas, not planned

Structurizr export, Mermaid import, an AI layer through MCP or a bring-your-own-key chat, an ethics pack, and timing and branching in flows. Revisit these after Phase 3, based on what real users ask for.

### Working agreements for the agent

They are in `README.md`, under Working agreements, and are not repeated here. Two of them bear repeating, because a story is not done without them: check each story against the UX checklist in the UX guidelines section before calling it done, and, when a story touches groups, layers or the GCP pack, follow the matching section for its data model and acceptance criteria.

## Added after the original plan

Two further files extend the plan. `07-linked-diagrams.md` (stories L.1 to L.7) covers going deeper into a system. It is built as a block or a group opening another diagram as a whole page, with a selection moved to a diagram of its own and presenting across diagrams; the modal it proposes was not built (see the status line at the top of that file). `08-evaluation.md` (stories E.1 to E.3) covers drawing real systems to test the tool. Suggested order, after the one-week order above is finished: L.1, L.2, L.3, L.5, L.4, then E.1 and E.2 alongside them, then the Tier 2 items in the order a real talk needs them, then E.3. If the talk comes first, use the existing flows and fall back to slides for anything not yet built.

Optional JSON policy import and coverage is described in `04-policies-and-rule-packs.md`. It is not yet scheduled in the Delivery plan or the one-week execution order. It lets users import policy files, which changes the "no loading from files or URLs" decision for data-only policies.
