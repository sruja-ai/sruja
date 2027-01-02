# Docs index

| Document | What it is |
| --- | --- |
| [spec/](spec/README.md) | Product specification: overview, canvas UX, flows, rule packs, palettes, animation, linked diagrams, evaluation |
| [guide.md](guide.md) | Every task in the app with its steps and keys, how share links work, and Google Drive setup |
| [concepts.md](concepts.md) | The words the app, the CLI and these docs use, one line each |
| [Review an AI draft](ai-import.md) | Generate a diagram from sanitized service facts and check the evidence locally before import |
| [diagram-file.md](diagram-file.md) | The shape of a diagram file, key by key |
| [block-library.md](block-library.md) | Define a team's services and resources once and use them in every diagram |
| [resource-inventory.md](resource-inventory.md) | Compare an exported company inventory with a diagram |
| [company-extensions.md](company-extensions.md) | One worked example of custom blocks, a resource mapping and team policies used together |
| [policies.md](policies.md) | Write design checks as JSON data, trace each check to its control owner, and keep evidence and decisions with the diagram |
| [Retry walkthrough](retry-walkthrough.md) | Follow a checkout question from the editor to a failed CI check and verify the correction over MCP |
| [Review your first architecture](first-review.md) | Start with one checkout risk in the browser, trace a repository flow, or sketch what you know |
| [cli.md](cli.md) | The headless review: `check`, `questions`, `diff` and the MCP server, their exit codes and what they may read |
| [Remote MCP](remote-mcp.md) | Authorize Claude Code or Codex to read one published diagram in the browser. |
| [agent-plugin.md](agent-plugin.md) | The plugin for coding agents: install it in Claude Code or Codex, then ask the agent to map this project into `architecture/` |
| [core-pack-questions.md](core-pack-questions.md) | Every question the core pack asks, how strongly, and when |
| [packs.md](packs.md) | How to write a pack, and the guidance-only note |
| [development.md](development.md) | How the code is arranged, and why each package is here |
| [testing-tips.md](testing-tips.md) | Browser, CI and release problems already met, and how to avoid them |
| [design-system.md](design-system.md) | The look as a system: the tokens, the scales, and how to add to it without the look drifting |
| [decisions.md](decisions.md) | Every choice made where the specification was silent, by area |
| [build-status.md](build-status.md) | Which of the specification's stories are done, and what is not built |
| [Diagramming UX review](diagramming-ux-review.md) | Coding agent handoff with prioritized fixes, reproduction steps and acceptance checks |
| [accessibility-audit.md](accessibility-audit.md) | The interactive components checked against WCAG 2.2 AA, with what is fixed and what follows |
| [portfolio.md](portfolio.md) | Review local systems and listed Workspace designs, track policy rollout and plan peak traffic |
| [team-links.md](team-links.md) | Who can publish, how to invite teammates and how to hand over a team link |
| [app-hosting.md](app-hosting.md) | The owner-only steps that let CI publish the app and the home page to Firebase Hosting |
| [sharing-deploy.md](sharing-deploy.md) | The owner-only steps that put the share service out on Google Cloud |
| [standalone-deploy.md](standalone-deploy.md) | Serving the editor inside a private network from the standalone bundle |
| [Offline editing trial](evaluation/offline-editing.md) | Restart, update and recovery tests and the desktop packaging decision |
| [evaluation/](evaluation/SUMMARY.md) | What came of drawing real systems with the app: a report for each, and a summary across them. [Outside testing](evaluation/outside-testing.md) is the task, the form and the notes for trying it on engineers who did not build it |
| [../server/README.md](../server/README.md) | The share service: what it refuses, how it is run from here, and how it is put out |
| [security/assurance-case.md](security/assurance-case.md) | Summary of trust boundaries, threats, secure design principles, and mitigations across Sruja |
| [security/share-links.md](security/share-links.md) | A review of the security of share links: what holds, five faults found and fixed, and six decisions for the owner |
| [security/mcp.md](security/mcp.md) | The trust boundary of the MCP server: what it may read, what it returns, and what it cannot protect against |
| [images/](images/) | Pictures used by the README and the docs |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | Setup, what a change must satisfy, the code map, and how to add a pack |
| [../GOVERNANCE.md](../GOVERNANCE.md) | Project roles, single-maintainer governance model, and how decisions are made |
| [../CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | How people taking part are expected to treat each other |
| [../SECURITY.md](../SECURITY.md) | How to report a vulnerability privately |

## Reading order

1. Product intent: `spec/README.md`
2. What it is and how to use it: the [README](../README.md)
3. The words: `concepts.md`
4. Why it is as it is: `decisions.md`
5. Where the build stands: `build-status.md`
6. Before changing how it looks: `design-system.md`
7. What the app can and cannot say yet, found by drawing with it: `evaluation/SUMMARY.md`
