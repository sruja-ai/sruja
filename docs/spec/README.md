# Sruja

A browser-based, no-install canvas where you draw a cloud backend system from building blocks. A rule engine asks the awkward design-review questions: what happens at ten times traffic, when the cache dies, when this call hangs. Animated flows walk any audience through how the system works, step by step, without building it. Planned, and not yet scheduled: optional JSON policies that let anyone check a diagram against a published standard and see coverage with suggestions.

## Start here (for the coding agent)

1. Read this README, then `01-overview-and-delivery-plan.md`.
2. Follow the Delivery plan and its one-week execution order, from the top, one story at a time.
3. Each story's details live in the file it names (see the index below).
4. Apply the UX guidelines in `02-core-canvas-and-ux.md` to every story and check the UX checklist before calling a story done. When a story touches groups, layers or the GCP pack, follow the matching section for its data model and acceptance criteria.
5. Build the core blocks and rules so they fit the pack format described in `04-policies-and-rule-packs.md`. Do not build the full pack system until Phase 2, and do not build the optional policies until the pack format exists.
6. Respect the non-goals: no custom language, no auto-layout, no backend, no AI, no simulation.
7. Compliance content is guidance and coverage only. Never use the words compliant, pass or fail.
8. When something is unspecified, choose the simplest option and record the choice in the project README.
9. After each story, run the build and tests, and write a short note on what changed and what is left. Stop when the time ends, and summarise what you built, what you chose, and what remains.
10. For going deeper into a system, build `07-linked-diagrams.md`: a block or a group opens another diagram as a whole page, with the way back in the header, and the current diagram is never re-laid out. Humans place every block; do not add auto-layout or in-place expand. This was built on 6 December; the modal the file proposes was not, and [Another diagram](../decisions.md#another-diagram) says what was chosen instead.
11. Once a story from 07 works, draw real systems with it as `08-evaluation.md` describes, write the reports, fix what the drawing shows, and repeat until the stumbles stop. Judge quality by looking at the result in the browser, at laptop and projector sizes, not only by tests.

## File index

| File | What it covers | Sections in it |
| --- | --- | --- |
| `01-overview-and-delivery-plan.md` | Personas, user stories, value, risks, build decisions, phases and the one-week execution order | Start here, Build plan, Delivery plan (which holds the user stories) |
| `02-core-canvas-and-ux.md` | Coding agent brief, data model, groups and layers, UX guidelines, collapse and drill-down | Coding agent brief, Groups and layers, UX guidelines, Nice to have: collapse, expand and drill-down |
| `03-flows-and-presentation.md` | Flow model, authoring, presentation mode, failure variants, export | Flows and presentation mode |
| `04-policies-and-rule-packs.md` | Rule engine, packs and the healthcare pack built; the optional JSON policies and coverage built on 14 December 2026; review comments are spec 15 | Rule engine, Packs, Optional JSON policies and coverage |
| `05-palettes.md` | GCP data lake palette and a template for future palettes | GCP data lake pack, Template for future palettes |
| `06-animation-and-scenarios.md` | Playing, recording, variants and the follow camera built; the timeout, retry and breaker motions and the six what-if drafts built on 14 December 2026 | Animation and scenarios |
| `07-linked-diagrams.md` | Partly built: a block or a group opens another diagram as a whole page, a selection moves to a diagram of its own, presenting across diagrams; the section modal and presenting aids are proposed | Linked diagrams, Presentation across diagrams, Stories L.1 to L.7 |
| `08-evaluation.md` | E.1 and E.2 have run — twenty real systems drawn and three passes of fixes; E.3, the outside testing, is next | Systems, Measures, The loop, Stories E.1 to E.3 |
| `09-auto-layout.md` | Built on 14 December 2026: a diagram tidied when the person asks, with elkjs. The lines keep their look after a tidy; right angles along the library's routes stay for the owner to judge | Tidy diagram |
| `10-custom-blocks.md` | Built on 14 December 2026: block types defined in the app or in the file, saved with the diagram | Custom blocks |
| `11-common-blocks.md` | Built on 14 December 2026: API gateway, CDN, search index, event log and identity provider in core | Common blocks in core |
| `12-more-diagrams.md` | Built on 14 December 2026: the sequence view read from a scenario, the level of a diagram from C4, the software system block, and the cluster kind of group | Three more kinds of diagram |
| `13-cloud-packs.md` | Built on 14 December 2026: AWS and Azure packs, each name checked against the provider's documentation, with the page beside it | Cloud packs |
| `14-numbers.md` | Built on 14 December 2026: four numbers on blocks and connections, and the questions they ask | Numbers on blocks and connections |
| `15-comments.md` | Built on 14 December 2026: comments in the file and on the canvas, and a question answered with one | Comments |
| `16-component-design.md` | Built on 13 December 2026: a pack for the inside of one service, where lines inside one process are never asked about timeouts, retries or instances | Component design |
| `17-challenges.md` | Built on 14 December 2026: five challenges, each a small drawing to change until the review has nothing left to ask; the file's own header now says so | Challenges |
| `18-accounts-and-team-sharing.md` | Proposed on 14 December 2026, for approval: Firebase sign-in beside Drive, two kinds of link, My links, team-only shares the server can read | Accounts and team-only sharing |
| `19-navigate-the-whole-system.md` | N.1 to N.6 built on 15 December 2026, with the audit's gaps closed: stand-ins name the block they stand for and follow its name and type; a Map tab shows the system as a tree of diagrams with their level and open questions; history, keys, peek (owner, Space, a touch's long press) and copy-link-to-here are in, on the breadcrumb as well as the menu; a smoke walks Back and Forward in three browsers and a copied link is tried in a private window; the move and the peek are timed at the spec's margins on a development build; search across levels, requests traced down and back, what a block says about itself, and a check against what is deployed, the readers tried on real public samples | N.1 to N.6 (with N.2b, moving and finding), What the owner decides |
| `20-watching-team-links.md` | Proposed on 15 December 2026, for approval: team links that stay up to date with versions, what changed with each, watching in the app, a chat channel told, and an email digest | W.1 to W.5, What the owner decides |

The owner asked for the whole queue, and it was built on 14 December 2026: `04` (the optional policies), `06` (its remaining motions and drafts), `09` (all three pull requests, with right angles along the routes still for the owner to judge), `10`, `11`, `12`, `13`, `15` and `17` — each with what was built said in its own file, and each place the build went past the proposal named there. `16` was approved and built on 13 December 2026. What is proposed and waiting is `18` and `20`.

Where a document refers to a section by name, the last column says which file holds it.

## Working agreements

- Work story by story. Run build and tests after each story and write a short note.
- Keep model and rule code free of React imports.
- Prefer small, readable code over abstraction, and keep every rule independent.
- Never add a dependency without a one-line reason in the [developer notes](../development.md#packages).
- Check the latest stable version of every dependency before installing.
- If a task is unclear, choose the simplest option, record it, then continue.

## Licence and contribution

Open source. Rule packs and policies are plain JSON files contributed through pull requests, with no code in them.
