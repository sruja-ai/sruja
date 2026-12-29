# Sruja

**Draw your architecture. See where it can fail.**

Your app calls a service. The service reads a database. What does the person using
your app see if the database never responds?

Sruja helps you follow a request through your system, spot decisions you haven't
made yet, and see how a change affects the rest of the design.

**[Open Sruja](https://app.sruja.ai/)** · [Explore examples](https://sruja.ai/examples/) · [Read the guide](docs/guide.md)

Free and open source. No installation or sign-in required to draw.

## Getting started

1. **Start with one request.** Pick something your app does every day. Add a service and a database, then connect them. Already have a design? Choose **Import existing system** and bring in a Mermaid flowchart, Docker Compose file or Kubernetes manifest.
2. **Open Review.** Select a question to find the connection behind it. For a slow database, look at how long the caller waits.
3. **Try a change.** Set a timeout on the connection and check the review again. Which question did you resolve? What still needs a decision?

Prefer to explore first? [Follow a ride request](https://sruja.ai/examples/ride-matching/) from one phone to another, then open the diagram and change it.

## What is Sruja?

Sruja is a browser-based diagram editor that reviews software architecture as you draw.
It checks the properties you assign to blocks and connections. It can flag a missing
timeout, but only your team can decide how long a request should wait.

## Who is it for?

Use it on your own to sketch a design, or walk your team through a flow before you
build it. Your diagrams stay in this browser unless you share them or save them elsewhere.

[Explore Sruja’s own architecture](https://app.sruja.ai/?example=sruja) · [Play the sharing flow](https://app.sruja.ai/?example=sruja&present=1)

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

[All documentation](docs/README.md) · [Join Slack](https://app.sruja.ai/slack) · [Report a problem](https://github.com/sruja-ai/sruja/issues)

## Licence

Choose [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE).
