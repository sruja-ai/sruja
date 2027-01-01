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

**[Try a review in your browser](https://app.sruja.ai/?example=shared-document&review=1)** · [Explore other systems](https://sruja.ai/examples/)

In the shared-document example, set a 1.5-second timeout on the highlighted
connection and watch one question disappear. No installation or sign-in required.

## Sruja reviews itself

How long should our share service wait for a notification to go through?
Our diagram had one arrow for three calls. Sruja asked what happens if
the other end stops replying.

[![Watch Sruja review itself in 33 seconds. Email has a seven-second timeout. Slack and Teams default to five seconds each.](docs/images/sruja-review.png)](docs/images/sruja-review.mp4?raw=1)

[Watch the review (MP4, 33 seconds)](docs/images/sruja-review.mp4?raw=1) · [Open the full review](https://app.sruja.ai/?example=sruja&review=1) · [See what we checked in the code](docs/evaluation/sruja-on-sruja.md#dry-run-on-the-notices-connection)

We checked the code and found two answers. [Email](server/src/mailer.ts)
gets seven seconds. [Slack](server/src/slackProvider.ts) and
[Teams](server/src/teamsReviewTransport.ts) default to five.
One timeout on the diagram would misrepresent at least one call.

**Try it yourself.** Download the [three-connection example](docs/examples/sruja-notices.json?raw=1)
and import it through **Library** in [Sruja](https://app.sruja.ai/).
Open **Questions**, select the **Sign-in notice** connection and enter
`7000` in **Timeout (ms)**. Return to **Review**. The timeout question
disappears. What happens if the share service itself fails?

## Who can open a forwarded diagram link?

You choose **Anyone with the link** and send a diagram to a teammate.
They forward it. Can the next person read it? Can Sruja’s share service?

[![The browser encrypts the diagram before upload. The share service stores the encrypted copy. The browser puts the key in the link.](docs/images/sruja-share.svg)](https://app.sruja.ai/?example=sruja&present=1)

**Anyone with the full link can open the diagram.** The key travels with
the link, so the share service can store the copy without seeing its contents.

[Step through the flow](https://app.sruja.ai/?example=sruja&present=1) · [Explore Sruja’s architecture](https://app.sruja.ai/?example=sruja) · [Download the video (MP4, 17 seconds)](docs/images/sruja-share.mp4?raw=1)

To reproduce this animation, import [the four blocks from Sruja’s architecture](docs/examples/sruja-share.json?raw=1)
and choose **More → Export → Animated SVG**. Select **Share a diagram** and turn off **Legend**.

## Getting started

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
