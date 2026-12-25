# Sruja

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/sruja-logo-dark.svg">
  <img src="docs/brand/sruja-logo.svg" alt="Sruja" width="240">
</picture>

[![Check](https://github.com/sruja-ai/sruja/actions/workflows/ci.yml/badge.svg)](https://github.com/sruja-ai/sruja/actions/workflows/ci.yml)
[![Coverage Status](https://coveralls.io/repos/github/sruja-ai/sruja/badge.svg?branch=main)](https://coveralls.io/github/sruja-ai/sruja?branch=main)
[![Latest release](https://img.shields.io/github/v/release/sruja-ai/sruja)](https://github.com/sruja-ai/sruja/releases/latest)
[![CodeQL](https://github.com/sruja-ai/sruja/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/sruja-ai/sruja/actions/workflows/github-code-scanning/codeql)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18413/badge)](https://www.bestpractices.dev/projects/18413)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg)](#licence)

**Draw your system, spot design risks, and review changes with your team.**

[Try Sruja in your browser](https://sruja.ai) · [Getting started](#getting-started) · [CLI and MCP](docs/cli.md) · [Documentation](docs/README.md)

Choose **Try a review** on an empty canvas or paste a Mermaid flowchart. Select a question in **Review**
to find the block or connection it concerns. Change a setting and the review updates as you draw.

![Sruja highlights the Orders to Payments connection. Changing Retries from 2 to 0 clears the stacked retries question.](docs/images/review-demo.gif)

**Why can one checkout reach Payments nine times?** In the [checkout example](docs/examples/checkout-retries.json),
both connections allow two retries. That gives Checkout up to three attempts, each of which
can trigger three more calls from Orders to Payments.

1. Download the example JSON and drop it onto the canvas.
2. In **Review**, select the question about stacked retries and open **Why this question**.
3. Open the properties of **Orders → Payments** and set **Retries** to **0**.
4. Return to **Review**. Checkout can still retry, but the stacked retries question is gone.

- **Working on your own?** Draw without signing in. Sruja saves your work in the browser.
  Download a JSON file to keep a separate copy or save to [Google Drive](#google-drive) where configured.
- **Reviewing as a team?** [Share a copy or publish a version](#share-links) where sharing is enabled.
  Anonymous links carry the decryption key. Workspace team links require sign-in and the service can read the diagram.
- **Reviewing a pull request?** Run `npm run cli -- diff --gate before.json after.json`
  to [fail CI on new invariant violations](docs/cli.md). Advisory questions stay available for discussion.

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
| `npm run check` | Lint, type-check, tests and build. What a change should satisfy before it is called done. |
| `npm run cli -- check <file>` | The review without a browser: `check`, `questions`, `diff`, and an MCP server for agents. [docs/cli.md](docs/cli.md) says what each does and what the exit codes mean. |
| `npm run schema` | Write `src/model/schema.json` again after a change to the core pack. |
| `npm run icons` | Write `public/favicon.ico` and the phone's icon again, from the two drawings of the mark in `public/`: `favicon.svg`, and `favicon-16.svg` for 16 pixels. |
| `npm run budget` | Hold the build in `dist/` to the byte budgets in `scripts/bundle-budget.json` — today's entry-chunk sizes plus ~15% headroom, and over it the run fails. Lazy-loaded elkjs sits under a warn-only budget: reported, never failed. CI runs it on the build its check made. |

Every package is here for one reason:

| Package | Why |
| --- | --- |
| `react`, `react-dom` | The interface. |
| `@xyflow/react` (React Flow) | The canvas: pan, zoom, dragging, selection. Used as it is, not forked. |
| `zustand` | The model as one plain object in a store, which makes undo a matter of keeping earlier copies. |
| `ajv` | Checks an opened file against the schema built from the packs. Fetched only when a file is opened. |
| `elkjs` | Lays a drawing out when the person asks for it ("Tidy diagram", spec 09). Chosen over dagre because it lays out blocks inside groups, gives each line a route and a place for its words, and crosses 39% fewer lines on the twenty examples; 467 KB gzipped, fetched the first time Tidy is used and never with the first page. |
| `lucide-react` | One set of icons (ISC licence) for the toolbar, the blocks and the questions. |
| `vite`, `vitest`, `@vitejs/plugin-react` | Build, tests and hot reload. |
| `typescript` | The native compiler, 7.0.2. |
| `oxlint` | Linting. [Tooling](docs/decisions.md#tooling) says why. |
| `@resvg/resvg-js` | Renders the icons from the drawings. A development dependency: none of it is in the app. |
| `npm` (in `server/`, installed separately) | Runs the share service from here, and its tests. |

## Getting started

Draw a small system and see what the review asks about it. Everything else the app can do is under [Everything you can do](#everything-you-can-do).

| To | Do this |
| --- | --- |
| Add a block | Drag it from the left panel, click it, or start typing anywhere on the canvas to search for it. One that is clicked or typed lands in the middle of the view, joined to nothing. To add one joined to another, take it from **Likely next**, or drag from the other block's dot. |
| Connect two blocks | Drag from the dot on a block's right edge and drop anywhere on the other block. Let go on empty canvas to add a block right there, joined to the first. Or press `Shift+L` and click one block, then another; with a block already selected, the connection starts there and one click on the other finishes it — or, with the connect tool chosen, pick the blocks with the arrow keys and press Enter, which joins the two without a mouse. |
| Change a block | Click it. Its properties open on the right. |
| Change a block’s type | Select the block and choose **Properties → Change type**. Review the settings that will be removed and check the listed connections before choosing **Apply type**. The block keeps its location, notes and connections. Undo restores the original type and settings together. |
| Say what a connection does | Click it. Under What it does, choose whether it calls and waits for an answer, sends a message or an event, takes them, reads, writes, reads and writes, streams, is a use, depends on the other, or implements it. A sentence under Joins says what the arrow means, and the same is written on the line unless you give the connection a label. Protocol says how it is carried. A dashed line means the sender does not wait. A dotted line means the interaction is **Unspecified**. A line that depends on the other, or implements it, has no timeout or protocol to choose, since nothing travels on it. Where the gap between the blocks is narrower than the words, they go on more lines, or stand over the two blocks. |
| Read the review | Every diagram opens on the Review tab. Each question is one card, with the most serious first. Press a question to see what it is about on the canvas. The review stays open, and the card then offers the properties of the block or connection picked. A question asked of several blocks says how many, and opens to list them: click a block there to see it on the canvas the same way. The list is still open when you come back to the Review tab. From the canvas, the badge on a block or a connection lists its questions while the pointer rests on it; press the badge to come to those cards, marked. The end of the review, with questions or without, says what the rules do not check. |
| Describe your system | On an empty canvas, or under **More** (top right). Write one thing a line, and put what it hands its work to on a deeper line — or take the Paste Mermaid tab and paste a flowchart in Mermaid's words, whose boxes become blocks and whose arrows become connections. Name the drawing. The kind of each is guessed from its name — the word the name ends on is heard first, so "Payments service" and "Email worker" are drawn as your own, and a system is outside only when a word says someone else runs it, as "Stripe" is. **Show types and connections** (**Show types** for a flowchart) previews the suggested block types. For an outline, you can also review each arrow and choose its interaction. Choose **Unspecified** if you haven’t decided yet. Press **Draw it** to create the diagram. |
| Start from an example | Choose **Try a review** to explore the order example, or **Add a block** to draw your own. On a first visit, a bar offers a walkthrough of a first review — one question of the sample, resolved step by step — which opens nothing until you choose it. **More ways to start** offers other examples and **Describe your system**. Examples are also in the **Library** (the diagram's name at the top) or on an empty canvas: the order example, and the sample diagram of each pack that has one. Each opens as a new diagram, or takes the place of an empty, unnamed one. |
| Undo, redo | Ctrl/Cmd+Z; Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y. |
| Delete | Select, then press Delete or Backspace. |
| Find a key or a guide | Press `?`, or choose Help and shortcuts under **More** (top right), under Learn. The search box finds both. A letter on its own always searches for a block; a tool is chosen with Shift and a letter. The tools have no buttons: the status line says their keys while nothing else is being done. |

## Everything you can do

Group blocks, play scenarios, compare designs, present and export. The [user guide](docs/guide.md#everything-you-can-do) lists every task with its steps and keys.

## Share links

Send an encrypted copy to anyone with the link, or publish versions to your team. See [how sharing works](docs/guide.md#share-links), what the server can read and how long links last.

## Google Drive

Where it is configured, open and save diagrams in Google Drive. See [how to set it up](docs/guide.md#google-drive).

## Packs

Blocks, properties and rules all come from packs. Six ship with the app.

| Pack | What it adds |
| --- | --- |
| **Core cloud backend** | Always on. User, client app, service, job, database, file store, cache, CDN, queue, event log, load balancer, API gateway, external system, identity provider and software system, their properties, and thirty-eight rules. |
| **Healthcare and DPDP compliance** | Two blocks (patient record store, model or analytics), properties about personal data on every block and connection, and ten rules. Switch it on under **Packs**. |
| **GCP data lake** | 24 blocks in seven categories, six layers, a starter with three zones, likely-next suggestions, six questions and a sample diagram with five scenarios. Design prompts only: switch it on under **Packs**. |
| **Component design** | The inside of one program: five blocks (component, interface, adapter, domain model, in-memory state), four layers, likely-next suggestions, six questions and a sample diagram. A service opens the diagram of its parts. Switch it on under **Packs**. |
| **AWS** | Sixteen services for an ordinary system on Amazon Web Services: compute, storage, databases, messaging, networking and identity. Each name was checked against Amazon's documentation on 14 December 2026, and the page is beside the block. A starter and a sample diagram. Switch it on under **Packs**. |
| **Azure** | The same sixteen for Microsoft Azure, each name checked against Microsoft's documentation on 14 December 2026, with the page beside the block. A starter and a sample diagram. Switch it on under **Packs**. |

Switching a pack on or off is a change to the diagram like any other: it is saved with the diagram
and it can be undone. Switching one off never removes a block. A block of a type the pack defined
stays, drawn as a plain block with a warning.

![A block's properties, with the section the healthcare pack adds](docs/images/pack-properties.png)

### The architecture comparison on your own machine and in CI

The same comparison the browser makes can run as a local command, on two diagram files (roadmap #177):

```sh
npm run compare -- --base main.json --head branch.json
```

It prints the change summary a pull request would carry, and lists the findings that are new since the base. Findings are advisory: the command never blocks a merge on its own. To make named findings block, pass them: `--fail-on "core-db-no-backup:db1"`. A file that cannot be read is exit code 2 — a different thing from a question worth answering.

To run it as an optional pull-request check, copy [docs/architecture-check.example.yml](docs/architecture-check.example.yml) to `.github/workflows/architecture-check.yml`. The workflow fetches the pinned release of the CLI from this public repository when it runs and installs only its runtime dependencies in the runner's temporary directory, so your repository adds no install step and needs only read permission; its summary lands in the job summary. The tool decides which changed files hold a diagram it can read. A changed diagram is shown, not made to fail. A file that held no diagram on the base branch, including invalid JSON, a commented `tsconfig.json` or JSON from another tool, is listed as skipped with the reason. A Sruja file that holds several diagrams is listed as not compared, not an error. A file that held a diagram on the base branch and can no longer be read as one is reported as an error, as are a failed fetch, a failed install and a file the tool cannot classify. A diagram that had no readable base version is noted as having no readable earlier version to compare with. To move to a newer release, change the pinned commit in the workflow to the commit its release tag names. Delete the file to remove the check. Limitations: the command reads the two files you give it, compares one drawing per file, and is the browser's review, not a second opinion.

This repository runs the stricter comparison itself: [.github/workflows/architecture-gate.yml](.github/workflows/architecture-gate.yml) compares each changed diagram under `examples/` with its version at the PR’s merge base using `sruja diff --gate`, and fails the pull request when the change adds an invariant. Where a diagram carries a saved review, the workflow also runs `sruja freshness` and writes what changed since that review to the summary. The command and the exit codes are in [docs/cli.md](docs/cli.md).

How to write a pack is in [docs/packs.md](docs/packs.md), with the guidance-only note. How to write a policy — a rule pack that is only data — is in [docs/policies.md](docs/policies.md), and the ones the app ships with are under **More → Check against a policy**.

### What the core pack asks

Forty-seven questions, from thirty-eight rules, and nine of them are new on 14 December. Three of the questions are off by default and stand together behind the Production readiness switch in Packs (roadmap #165), with thirty-eight rules in all. Seven of the rules are each asked at two strengths, and one at three. Each is
asked only where its condition holds, and each stops when the design says otherwise.
A cache, a queue or a job that nothing is joined to is asked nothing.

| Strength | Question | Asked of |
| --- | --- | --- |
| High | What happens when the downstream hangs? | A call, a read, a write or a use whose timeout is 0, on a line that does not start at a job. |
| Consider | What happens when the downstream hangs? | The same, while no timeout has been chosen; and any such line of a job. |
| High | What happens when this stream stalls? | A stream with a service or a job at one end, whose timeout is 0. |
| Consider | What happens when this stream stalls? | The same, while no timeout has been chosen. |
| High | What happens when this instance dies? | A service with one instance that something calls. |
| Consider | What happens when this instance dies? | A service with one instance that nothing calls, though a queue hands to it or something waits on it. |
| High | What happens when this load balancer goes down? | A load balancer with one instance that something is joined to. Two is what it starts with. |
| Consider | What happens to its state when an instance dies? | A service that keeps state, in more than one instance. |
| Consider | What moves traffic to the standby when this region fails? | A block drawn under one name in two regions, asked of each copy. |
| Consider | How much data is lost when one region takes over from the other? | A line between two stores that sit in two regions, whatever the line says. |
| High | What happens if the primary fails? | A database with one replica, whose data cannot be made again. |
| Consider | What happens if the primary fails? | A database with one replica, whose data can be made again. |
| Consider | How is this database brought back after a mistake? | A database that is not said to have backups, and whose data cannot be made again. |
| High | What happens if this store is lost? | A file store with one copy, whose files cannot all be made again. |
| Info | What happens if this store is lost? | A file store with one copy, whose files can all be made again. |
| Consider | What happens at ten times read traffic? | A database or a file store that a service reads with no cache beside that service. |
| Info | What happens at ten times read traffic? | The same, where every service that reads it has a cache beside it: nothing in the diagram says which of its reads that cache takes. |
| Info | Which service owns this database? | A database that more than one service or job writes to. One writer with any number of readers is not. |
| Info | What happens if the write and the event disagree? | A service that writes to a database and also sends to a queue. Asked once of the service, however many it writes to or sends to. |
| Consider | What happens when the data behind this cache changes? | A cache in use with no time to live. |
| Info | What happens when this cache is lost? | A cache in use with one instance. |
| Consider | What happens when this consumer stops? | A queue with one consumer, which a service or a job takes from. |
| Consider | What happens to a message that keeps failing? | A queue with no dead-letter, which a service or a job takes from. |
| Consider | What happens if this job stops halfway? | A job in use that cannot start again. |
| Consider | Who notices when this job does not run? | A job in use that nobody is told about. |
| Consider | What happens when retries pile onto a struggling dependency? | A connection that retries with no circuit breaker. |
| Consider | What happens if this goes through twice? | A connection that retries, is not said to be safe to repeat, and is not a read or a take. |
| High | What checks what this connection reads and writes here? | A line from a client app or a person straight to a database: one that writes, that does not say what it does, or that starts at a person. Also one to a cache that the line writes to. |
| Consider | What checks what this connection reads and writes here? | The same, to a store of files, where a direct upload or download may be what is meant; and from a client app that only reads a database, where a dashboard or a report may be what is meant. |
| Info | What checks what this connection reads and writes here? | The same, from a client app that only reads a database that can be made again, where the question is only about who may read. |
| High | What happens when these calls go round in a circle? | A group of blocks that call each other, each waiting for the next to answer. Asked once for each, of the first call in it. |
| Consider | What happens if this call takes longer than its caller waits? | A call from a service or a job whose timeout, times its retries plus one, is more than the longest timeout any caller gives that block. Not asked where either time is empty or 0. |
| Info | What happens if this call takes longer than its caller waits? | The same, where the call outlasts only the least patient of several callers: nothing in the drawing says whose requests reach it. |
| Consider | What happens when retries stack on retries? | A line that retries where, along a path of calls that wait, the tries of each line multiplied together come to more than four. Asked even with a circuit breaker set and the line safe to repeat. |
| High | What happens when the peak arrives and it has one instance? | A block that says how many requests a second it takes, and runs one copy. Asked gently where autoscaling is on, since what it holds itself to is then the question. |
| Consider | What happens if every call behind this takes as long as it promises? | A connection with a latency target, where a path of calls behind it, each waiting for the next, already promises more in sum than it does. Only calls that wait are followed, and only the targets that are given are added. Asked once, naming the path that is longest. |
| Consider | Has a person checked this value? | A block or connection with a property that was inferred or generated and not confirmed. Confirming it keeps its origin and ends the question; changing the value drops the confirmation. |
| High | How does it meet its availability target with one copy? | A block that says how much of the year it is up, and keeps data in one replica or runs in one instance. |
| Consider | Who is allowed to call this? | A block that a person or a client app reaches directly, where nothing says who it lets in. |
| High | How do people outside the system reach this block? Only this system may call it. | A block that says only the system may call it, reached directly by a person or a client app. |
| High | What stops anyone writing to this store? | A store that says anyone may call it, and that something is joined to. |
| High | How does one tenant’s data stay apart from another’s? | A store drawn for many tenants, written by more than one service. |
| Consider | Is this store for one tenant or many? | A store that more than one service writes to, where the tenancy is not said. |
| Consider | How much data does this hold over time? | A store that a block with a decided rate writes to, where the size is not said. |
| Consider | Who owns this service? | Off by default (switch on in Packs, alone or with the Production readiness profile). A service, job or data store with no owner under About — its own, its group's, or the diagram's default. |
| Consider | Where is the runbook? | Off by default (the same). A service or job whose runbook under About is missing, or a link that would not open. |
| Consider | Where can you check this service’s health? | Off by default (the same). A service whose dashboard under About is missing, or a link that would not open. |

The question about hanging is not asked of a line that starts at a person, a client app, a load
balancer or a system run by someone else: nothing of the system waits behind them. The one about a
stalled stream is asked only where a service or a job is at one end of the stream, for the same reason.
The one about a client reaching a store is not asked of a line that only reads a cache: fetching
pictures, tiles or packages from one is how content reaches an app, and nothing in a drawing says
when that is not so.
The one about calls going round in a circle counts only lines that wait, so a message sent, a
take and a stream cannot be in one. It is asked once for each group of blocks that call each other,
however many circles run through it.

## The diagram file

A diagram is one JSON file: `nodes` and `edges` say what the system is, `layout` where each block
sits, `packs` which packs it was drawn with, `flows` its scenarios. Every key is described in
[docs/diagram-file.md](docs/diagram-file.md), and `src/model/schema.json` is the schema of the core
pack alone, for editors and assistants.

Real systems, each drawn to find what the app could not say, are in [`examples/`](examples/),
each as the file the app keeps. [The evaluation](docs/evaluation/SUMMARY.md) says what drawing them
showed, what was changed because of it, and what the app still cannot say.

## How the code is arranged

```
src/
  model/     The diagram as plain JSON: its types, defaults, schema, validation, and the operations that change a diagram.
  rules/     The rule engine: what a rule and a finding are, and how a condition is evaluated. No rule lives here.
  packs/     Everything that can differ between domains.
    core/             The built-in pack: the common blocks of a system, the software system, the group, the note, their properties, and its thirty-eight rules, one file each.
    aws/              The AWS pack: sixteen services, each named as Amazon's documentation names it, with the page beside it, and a sample diagram.
    azure/            The Azure pack: sixteen services, each named as Microsoft's documentation names it, with the page beside it, and a sample diagram.
    healthcareIndia/  The healthcare pack, and its tests.
    gcpDataLake/      The GCP data lake pack: its blocks, starter, suggestions, rules and sample diagram.
    componentDesign/ The Component design pack: its blocks, layers, suggestions, six questions and sample diagram.
  state/     The diagram store (model, questions, undo history), the UI store (selection, tab, messages) and the diagrams kept in the browser.
  canvas/    React Flow: the surface, the block, the connection, the menu, and the translation to and from the model.
  panels/    The blocks panel, the properties and questions panel, the toolbar, messages.
  io/        Saving to the browser, download, upload, the example diagram, start-up and recovery; sealing a diagram for a link.
  styles/    The tokens, the style sheets, and the tests that hold the sheets to the tokens.
examples/   Real systems drawn with the app, each as the file it keeps. A test opens every one.
server/     The share service: one Cloud Run service in front of one private bucket. Its own README says how it is run and put out.
```

- The store holds the model, and the canvas is a view of it. Flow nodes and connections are derived
  from the model on every change.
- The look comes from one file, `src/styles/tokens.css`: every colour, space, weight and size in a
  style sheet is a token from it, and a test finds one written by hand.
  [docs/design-system.md](docs/design-system.md) says what goes where.
- Every lasting change goes through one `commit`, which keeps the previous model for undo and asks
  the rules again. So the questions are always about what is on screen.
- A drag or a resize is one undo step. It is recorded when the gesture ends, and not at all if
  nothing moved.
- What is on screen but not in the diagram (the selection, the open tab, the theme, messages) lives
  in a second store. It is never saved in the file and never in the history.
- `model/`, `rules/` and `packs/` import nothing from React. They are plain TypeScript and pure
  functions, tested in a node environment, and ready for an export format or an assistant later.

## Contributing

Read the [specification](docs/spec/README.md), [build status](docs/build-status.md) and [design decisions](docs/decisions.md).

Changes are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, what a change should
satisfy before it is called done, and where to add a pack.

## Licence

Sruja is available under either the MIT Licence or the Apache Licence 2.0, at your choice. The text
of each is here: [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
