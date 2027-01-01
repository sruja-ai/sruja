# Sruja

[![Check](https://github.com/sruja-ai/sruja/actions/workflows/ci.yml/badge.svg)](https://github.com/sruja-ai/sruja/actions/workflows/ci.yml)
[![Coverage Status](https://coveralls.io/repos/github/sruja-ai/sruja/badge.svg?branch=main)](https://coveralls.io/github/sruja-ai/sruja?branch=main)
[![Latest release](https://img.shields.io/github/v/release/sruja-ai/sruja)](https://github.com/sruja-ai/sruja/releases/latest)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg)](#licence)
[![CodeQL](https://github.com/sruja-ai/sruja/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/sruja-ai/sruja/actions/workflows/github-code-scanning/codeql)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18413/badge)](https://www.bestpractices.dev/projects/18413)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sruja-ai/sruja/badge)](https://scorecard.dev/viewer/?uri=github.com/sruja-ai/sruja)
[![Good first issues](https://img.shields.io/github/issues/sruja-ai/sruja/good%20first%20issue?label=good%20first%20issues)](https://github.com/sruja-ai/sruja/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)

**Draw your architecture. See where it can fail.**

Sruja reviews your architecture as you draw. It points to the connection
that needs a decision and shows what changes when you make one.

## Would you approve two retries?

Payments is timing out. Your coding agent suggests that Orders retry twice.
Follow the proposal through [Sruja’s own architecture](https://app.sruja.ai/?example=sruja),
then count how many calls a single checkout could send to Payments.

![Sruja’s CLI passes the agent’s suggestion to the web app for review. Checkout already tries Orders up to three times. If Orders also gets three tries, one checkout could reach Payments nine times instead of three.](docs/images/sruja-agent-review.svg)

**[Try the proposed design](https://app.sruja.ai/?example=checkout-incident&review=1)**. On a phone, choose **Resume diagram** then **See 6 questions**.
In **Review**, open **What happens when retries stack on retries?**
Set **Retries** on **Orders → Payments** to **0**. The warning clears,
and Checkout still gets its two retries.

[Download the video (MP4, 21 seconds)](docs/images/sruja-agent-review.mp4?raw=1) · [Explore other systems](https://sruja.ai/examples/)

To make your own version, import [the flow (JSON)](docs/examples/agent-retry-review.json?raw=1)
and choose **Export → Animated SVG**. We added call counts and close-ups to the export above.

## Getting started

Free and open source. No installation or sign-in required.

In the [shared document example](https://app.sruja.ai/?example=shared-document&review=1),
the edit log never replies. Set a 1.5-second timeout on the highlighted
connection. Watch one question disappear. The other two are still worth asking.

[Open Sruja](https://app.sruja.ai/) and pick one request your app handles.
Connect a service to a database, or choose **Import existing system** to bring
in a Mermaid flowchart, Docker Compose file or Kubernetes manifest.

Open **Review** and select a question to see the connection behind it.
What would you change before shipping?

[Read the guide](docs/guide.md)

## What is Sruja?

Sruja is a browser-based diagram editor that reviews software architecture as you draw.
It checks the properties you assign to blocks and connections. It can flag a missing
timeout, but only your team can decide how long a request should wait.

## Who is it for?

Use it on your own to sketch a design, or walk your team through a flow before you
build it. Your diagrams stay in this browser unless you share them or save them elsewhere.

[Play Sruja’s sharing flow](https://app.sruja.ai/?example=sruja&present=1)

## Go deeper

<details>
<summary>Share a design or save it elsewhere</summary>

### Share links

Send an [encrypted snapshot](docs/guide.md#share-links) or publish [team versions](docs/team-links.md) to compare changes. Anyone with the full snapshot link can open it.

### Google Drive

Where configured, [open and save diagrams in Google Drive](docs/guide.md#google-drive).

</details>

<details>
<summary>Choose blocks and review rules</summary>

### Packs

The core pack includes cloud blocks and thirty-nine rules. Add AWS or Azure services, model a GCP data lake,
look inside a component, or review healthcare data handling. Turning a pack off keeps
the blocks you already drew.

[Core questions](docs/core-pack-questions.md) · [Write a pack](docs/packs.md) · [Add a team policy](docs/policies.md)

</details>

<details>
<summary>Repeat a review in CI or with an AI assistant</summary>

### Check a diagram change in CI

Once your team saves diagrams in Git, use the [CLI](docs/cli.md) to check a change
on every pull request. Compare two saved versions to flag only new violations.

```sh
npx @sruja/cli diff --gate base.json draft.json
```

[How Sruja gates changes](.github/workflows/architecture-gate.yml) · [Connect an MCP client](docs/cli.md#mcp-server) · [Review an AI draft](docs/ai-import.md)

[Connect coding agents](docs/coding-agents.md) · [Try hosted MCP](docs/remote-mcp.md) · [Draft an architecture proposal](docs/architecture-proposals.md)

</details>

<details>
<summary>Run Sruja locally or contribute</summary>

### Run it

From the repository root with Node.js 26 or later, run

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). Run `npm test` for unit tests.
[Contributing](CONTRIBUTING.md) covers the full checks, including server setup.

[Developer guide](docs/development.md) · [Diagram format](docs/diagram-file.md) · [Good first issues](https://github.com/sruja-ai/sruja/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)

</details>

[All documentation](docs/README.md) · [Join Slack](https://sruja.ai/slack) · [Report a problem](https://github.com/sruja-ai/sruja/issues)

## Licence

Choose [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE).
