# Docs index

| Document | What it is |
| --- | --- |
| [spec/](spec/README.md) | Product specification: overview, canvas UX, flows, rule packs, palettes, animation, linked diagrams, evaluation |
| [diagram-file.md](diagram-file.md) | The shape of a diagram file, key by key |
| [cli.md](cli.md) | The headless review: `check`, `questions`, `diff` and the MCP server, their exit codes and what they may read |
| [packs.md](packs.md) | How to write a pack, and the guidance-only note |
| [design-system.md](design-system.md) | The look as a system: the tokens, the scales, and how to add to it without the look drifting |
| [decisions.md](decisions.md) | Every choice made where the specification was silent, by area |
| [build-status.md](build-status.md) | Which of the specification's stories are done, and what is not built |
| [Diagramming UX review](diagramming-ux-review.md) | Coding agent handoff with prioritized fixes, reproduction steps and acceptance checks |
| [evaluation/](evaluation/SUMMARY.md) | What came of drawing real systems with the app: a report for each, and a summary across them. [Outside testing](evaluation/outside-testing.md) is the task, the form and the notes for trying it on engineers who did not build it |
| [../server/README.md](../server/README.md) | The share service: what it refuses, how it is run from here, and how it is put out |
| [security/share-links.md](security/share-links.md) | A review of the security of share links: what holds, five faults found and fixed, and six decisions for the owner |
| [security/mcp.md](security/mcp.md) | The trust boundary of the MCP server: what it may read, what it returns, and what it cannot protect against |
| [images/](images/) | Pictures used by the README and the docs |

## Reading order

1. Product intent: `spec/README.md`
2. What it is and how to use it: the [README](../README.md)
3. Why it is as it is: `decisions.md`
4. Where the build stands: `build-status.md`
5. Before changing how it looks: `design-system.md`
6. What the app can and cannot say yet, found by drawing with it: `evaluation/SUMMARY.md`
