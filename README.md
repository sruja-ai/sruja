# Sruja

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/sruja-logo-dark.svg">
  <img src="docs/brand/sruja-logo.svg" alt="Sruja" width="240">
</picture>

[![Check](https://github.com/sruja-ai/sruja/actions/workflows/ci.yml/badge.svg)](https://github.com/sruja-ai/sruja/actions/workflows/ci.yml)
[![Coverage Status](https://coveralls.io/repos/github/sruja-ai/sruja/badge.svg?branch=main)](https://coveralls.io/github/sruja-ai/sruja?branch=main)
[![Latest release](https://img.shields.io/github/v/release/sruja-ai/sruja)](https://github.com/sruja-ai/sruja/releases/latest)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg)](#licence)
[![CodeQL](https://github.com/sruja-ai/sruja/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/sruja-ai/sruja/actions/workflows/github-code-scanning/codeql)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18413/badge)](https://www.bestpractices.dev/projects/18413)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sruja-ai/sruja/badge)](https://scorecard.dev/viewer/?uri=github.com/sruja-ai/sruja)
[![Good first issues](https://img.shields.io/github/issues/sruja-ai/sruja/good%20first%20issue?label=good%20first%20issues)](https://github.com/sruja-ai/sruja/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)

**Draw your system, spot design risks, and review changes with your team.**

[Try Sruja in your browser](https://app.sruja.ai) · [Getting started](#getting-started) · [CLI and MCP](docs/cli.md) · [Try the hosted connector](docs/remote-mcp.md) · [Coding agents](docs/coding-agents.md) · [Draft from a local repository](docs/architecture-proposals.md) · [Review skill](docs/cli.md#install-the-optional-review-skill) · [Documentation](docs/README.md) · [Contributing](#contributing) · [Slack](#contributing)

![Sruja highlights the Orders to Payments connection. Changing Retries from 2 to 0 clears the stacked retries question.](docs/images/review-demo.gif)

Paste a Mermaid flowchart, **import a file** you already have, or choose **Try a review** for the **Orders system example** shown here.
Select a question in **Review** to find the block or connection it concerns. Change a setting and the review updates as you draw.

## What is Sruja?

Bring the system you already have — [import it](docs/guide.md#getting-started) from a Mermaid flowchart, a Compose file or a Kubernetes manifest — or draw it block by block, then read what the review asks about it. Each block and connection has a type and settings, so Sruja can ask what happens when one part fails; a picture alone cannot. Use Mermaid or Excalidraw when a picture is all you need. Add [the check](docs/cli.md) to CI and it exits 1 on a pull request that adds a problem the rules can prove, such as stacked retries.

The words the app and these docs use are in [docs/concepts.md](docs/concepts.md). Four you will meet here:

- A **pack** is a set of blocks, properties and rules the app can switch on. The core pack is always on.
- A **policy** is a rule pack that is only data: a team writes its own checks as JSON.
- An **invariant** is a fact the rules can prove from the drawing, such as retries multiplying along a path.
- An **advisory** question is one a person has to answer, such as who may call a block.

## Who is it for

- **Working on your own?** Draw without signing in. Sruja saves your work in the browser. Download a JSON file to keep a separate copy or save to [Google Drive](#google-drive) where configured.
- **Reviewing as a team?** [Share a copy or publish a version](#share-links) where sharing is enabled. Anonymous links carry the decryption key. [Workspace team links](docs/team-links.md) require sign-in and the service can read the diagram; readers, publishers and version history are managed there.
- **Reviewing a pull request?** [Add the gate to CI](#check-a-diagram-change-in-ci): it exits 1 on a new invariant, and advisory questions stay available for discussion.

## One order, nine payment attempts

The card processor approves a payment. The ledger records it. Then the response gets lost.
**How many times could Payments see the same request?** Checkout and Orders each allow
two retries. If each attempt fails to return a usable response and neither circuit breaker
opens, three attempts at each hop can produce **nine calls to Payments** from one click.
That is an upper bound on calls, not a count of successful charges.

![Checkout incident in Sruja. The review explains how retries multiply across Checkout, Orders and Payments. The ledger has a separate ownership warning.](docs/images/checkout-incident.png)

This incident is its own diagram, not the one **Try a review** opens. The walkthrough in
[docs/retry-walkthrough.md](docs/retry-walkthrough.md) follows a third, `checkout-retries.json`. The raw file is
[docs/examples/checkout-incident.json](docs/examples/checkout-incident.json).

1. Open [the incident in Sruja](https://app.sruja.ai/?example=checkout-incident); its review opens with it. In **Flows**, select **Lost payment response** and press its play button. Step through both retry loops, then press **Esc** to return.
2. In **Review**, open **What happens when retries stack on retries?** and **Why this question** to see the calculation. Set **Retries** on **Orders → Payments** to **0** so only Checkout retries. The incident also embeds the [finance policy](docs/examples/finance-policy.json); its ledger warning is advisory. The [fixed diagram](docs/examples/checkout-fixed.json) removes the inner retries and assigns the ledger to Money, clearing both questions. [Adapt the policy](docs/policies.md) for your team.
3. [Try both comparisons in the CLI without cloning the repository](docs/cli.md#try-a-review-without-cloning-the-repository). To see CI catch the regression and accept the repair, see [Check a diagram change in CI](#check-a-diagram-change-in-ci).

## Getting started

Draw a small system and see what the review asks about it. Each row is the short version; [the full steps](docs/guide.md#getting-started) have every path and key. Everything else the app can do is under [Everything you can do](#everything-you-can-do).

| To | Do this |
| --- | --- |
| Start from an example or import your own system | **Import existing system** for a file you already have, or choose **Try a review** for the Orders example. [Full steps](docs/guide.md#getting-started). |
| Add a block | Drag it from the left panel, click it, or type on the canvas to search. To add one joined to another, take it from **Likely next**. |
| Connect two blocks | Drag from the dot on a block's right edge onto the other block, or press `Shift+L` and click each. [Keyboard-only path](docs/guide.md#getting-started). |
| Change a block | Click it. Its properties open on the right. |
| Change a block's type | **Properties → Change type**. Review the settings it removes, then **Apply type**. Undo restores the type and settings together. |
| Say what a connection does | Click it and choose under What it does: call and wait, send, read, write, stream, use, depend on, implement. A dashed line means no wait. |
| Read the review | Choose **Questions**. **Start here** highlights three; **Design only** groups operational questions; **All questions** restores the list. |
| Find a blocking check | In **This diagram**, **Show CI blockers** visits proven violations and **Show unverified checks** the assumptions to confirm. |
| Describe your system | On an empty canvas or under **More**: write one thing a line, or paste a Mermaid flowchart. Types are guessed from names; **Draw it** creates it. |
| Undo, redo | Ctrl/Cmd+Z; Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y. |
| Delete | Select, then press Delete or Backspace. |
| Find a key or a guide | Press `?` or choose Help and shortcuts under **More**. A letter searches for a block; Shift and a letter picks a tool. |

## Run it

To run a local copy, install Node.js 26 or newer and run these commands from the repository root.

```sh
npm install
npm run dev        # opens http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | The app, with hot reload. |
| `npm test` | The unit tests, once. `npm run test:watch` keeps them running. |
| `npm run build` | Type-check, then build into `dist/`. `npm run preview` serves that build. |
| `npm run check` | Lint, type-check (app, share service and CLI), tests and build. What a change should satisfy before it is called done. |
| `npm run cli -- check <file>` | The review without a browser: `check`, `questions`, `diff` and an MCP server. [docs/cli.md](docs/cli.md). |

The [maintainer scripts](CONTRIBUTING.md#maintainer-scripts) — `schema`, `icons` and `budget` — are in CONTRIBUTING.md.

## Check a diagram change in CI

The same review the browser makes can run on diagram files without a browser. Three tools cover the cases; the last bullet is how this repository uses the first.

- **`npm run cli -- diff --gate before.json after.json`** — the gate. It exits **1** when the change adds an invariant the earlier drawing did not have, or loses the retry count behind one it did have; **2** when a file cannot be read. It names each finding by rule, target and outcome; the incident's is `core-retry-amplification@e2:violated`. On the incident above, from the repository root:

  ```sh
  npm run cli -- diff --gate docs/examples/checkout-fixed.json docs/examples/checkout-incident.json
  npm run cli -- diff --gate docs/examples/checkout-incident.json docs/examples/checkout-fixed.json
  ```

  The first reintroduces the incident, adds `core-retry-amplification@e2:violated`, and exits **1**. The second applies the repair, settles both questions, and exits **0**. The ownership question is advisory; only the retry invariant blocks. The gate checks diagram changes, not deployed services. [Walk through the same repair in the editor, CLI and MCP](docs/retry-walkthrough.md).
- **`npm run compare -- --base a.json --head b.json`** — the summary. Two single diagrams, the core pack only. Advisory: it exits **0** even with findings. `--fail-on "rule:target"` exits **1** only for a named finding that is new since the base (note the colon: this tool writes the key differently from the gate). Exit **2** when a file cannot be read. A finding from another pack is not in it. [docs/cli.md](docs/cli.md) documents the CLI's review, which covers all bundled packs, policies and files of several diagrams.
- **`npm run cli -- architecture-check origin/main`** — the report a pull request can carry. It scans the `*.json` files that changed since the merge base, a file of several diagrams by name. Exit **0** with differences, **1** when a drawing that was readable no longer is (or, with `--project`, the HEAD project is invalid), **2** when it cannot run. The current command also appends an advisory summary of source changes when no diagram changed. To run it as an optional pull-request check, copy [docs/architecture-check.example.yml](docs/architecture-check.example.yml) to `.github/workflows/architecture-check.yml`: it runs on pull requests that change a JSON file, pins a commit of the CLI (which may predate that summary), needs only read permission, and writes the report to the job summary. To move to a newer release, change the pinned commit to the one its release tag names; delete the file to remove the check.
- **This repository's own gate.** [`.github/workflows/architecture-gate.yml`](.github/workflows/architecture-gate.yml) runs `sruja diff --gate` on each changed JSON diagram under `examples/` (except `payments-platform.json`; deletions are skipped), checks that a new example parses with `questions`, and reports `sruja freshness` where a saved review exists. The commands and exit codes are in [docs/cli.md](docs/cli.md).

## More guides

| To | Read |
| --- | --- |
| Connect Codex, Claude, OpenCode, Ollama, Cursor, VS Code Copilot, or Gemini CLI | [Coding agents](docs/coding-agents.md) |
| Check an AI-generated diagram before importing it | [Review an AI draft](docs/ai-import.md) |
| Follow a retry problem from the editor through `diff --gate` and MCP | [Retry walkthrough](docs/retry-walkthrough.md) |
| Write a policy as data, and keep its control source, owner, evidence and decisions | [Policies](docs/policies.md) |
| Invite readers and publishers, watch versions and remove access | [Who can open a team link](docs/team-links.md) |
| Browse a multi-file project without importing it | [Browse a local project](docs/guide.md#browse-a-local-project) |
| Compare a block library, a resource inventory or deployed files | [Block library](docs/block-library.md), [resource inventory](docs/resource-inventory.md) and [the user guide](docs/guide.md#everything-you-can-do) |

## Everything you can do

Group blocks, play scenarios, compare designs, present and export. The [user guide](docs/guide.md#everything-you-can-do) lists every task with its steps and keys.

## Share links

Send an encrypted copy to anyone with the link, or publish versions to your team. See [how sharing works](docs/guide.md#share-links), [who can open a team link](docs/team-links.md), what the server can read and how long links last.

## Google Drive

Where it is configured, open and save diagrams in Google Drive. See [how to set it up](docs/guide.md#google-drive).

## Packs

Blocks, properties and rules all come from packs. Six ship with the app.

| Pack | What it adds |
| --- | --- |
| **Core cloud backend** | Always on. User, client app, service, job, database, file store, cache, CDN, queue, event log, load balancer, API gateway, external system, identity provider and software system, their properties, and thirty-nine rules. |
| **Healthcare and DPDP compliance** | Two blocks (patient record store, model or analytics), properties about personal data on every block and connection, and ten rules. Switch it on under **Packs**. |
| **GCP data lake** | 24 blocks in seven categories, six layers, a starter with three zones, likely-next suggestions, six questions and a sample diagram with five scenarios. Design prompts only: switch it on under **Packs**. |
| **Component design** | The inside of one program: five blocks (component, interface, adapter, domain model, in-memory state), four layers, likely-next suggestions, six questions and a sample diagram. A service opens the diagram of its parts. Switch it on under **Packs**. |
| **AWS** | Sixteen services for an ordinary system on Amazon Web Services: compute, storage, databases, messaging, networking and identity. Each name was checked against Amazon's documentation on 14 December 2026, and the page is beside the block. A starter and a sample diagram. Switch it on under **Packs**. |
| **Azure** | The same sixteen for Microsoft Azure, each name checked against Microsoft's documentation on 14 December 2026, with the page beside the block. A starter and a sample diagram. Switch it on under **Packs**. |

Switching a pack on or off is a change to the diagram like any other: it is saved with the diagram
and it can be undone. Switching one off never removes a block. A block of a type the pack defined
stays, drawn as a plain block with a warning.

![A block's properties, with the section the healthcare pack adds](docs/images/pack-properties.png)

How to write a pack is in [docs/packs.md](docs/packs.md), with the guidance-only note. How to write a policy — a rule pack that is only data — is in [docs/policies.md](docs/policies.md), and the ones the app ships with are under **More → Check against a policy**.

### What the core pack asks

Timeouts, retries, single points of failure, backups, caches, queues and access. [Every question](docs/core-pack-questions.md) is listed with its strength and the condition that raises it.

## The diagram file

A diagram is one JSON file: `nodes` and `edges` say what the system is, `layout` where each block
sits, `packs` which packs it was drawn with, `flows` its scenarios. Every key is described in
[docs/diagram-file.md](docs/diagram-file.md), and `src/model/schema.json` is the schema of the core
pack alone, for editors and assistants.

Real systems, each drawn to find what the app could not say, are in [`examples/`](examples/),
each as the file the app keeps. [The evaluation](docs/evaluation/SUMMARY.md) says what drawing them
showed, what was changed because of it, and what the app still cannot say.

## Sruja, drawn in Sruja

[![How Sruja works: the web app, the command line and the share service, with the outside services they use.](docs/images/sruja-architecture.png)](https://app.sruja.ai/?example=sruja)

[Open it in Sruja](https://app.sruja.ai/?example=sruja) or [go through it step by step](https://app.sruja.ai/?example=sruja&present=1).
The web app, the command line and the share service open to show their parts, and three flows follow
sharing, signing in and accepting a coding agent's suggestion. Press **Questions** to see what the
review still asks about our own design. The file is [`architecture/system.json`](architecture/system.json).

## How the code is arranged

The model, rules and packs are plain TypeScript, kept separate from the React interface. The [developer notes](docs/development.md) have the code map and the reason for each package.

## Contributing

New to Sruja? [Browse open good first issues](https://github.com/sruja-ai/sruja/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) and leave a comment on the one you pick.

Read the [specification](docs/spec/README.md), [build status](docs/build-status.md) and [design decisions](docs/decisions.md).

Changes are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, what a change should
satisfy before it is called done, and where to add a pack.

Questions? [Join our Slack workspace](https://app.sruja.ai/slack) or [open an issue](https://github.com/sruja-ai/sruja/issues).

## Licence

Sruja is available under either the MIT Licence or the Apache Licence 2.0, at your choice. The text
of each is here: [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
