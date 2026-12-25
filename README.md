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

| To | Do this |
| --- | --- |
| Count what the review has asked | **What the review has asked, counted**, at the foot of the review. For every diagram kept in this browser: how many questions were asked, how many were put aside, and how many a change settled. The counts are made in the browser and sent nowhere; a button downloads them as a JSON file, to send to whoever collects them by hand. |
| Change a connection's ends or look | Click it. Under Joins pick another block or swap the two ends; under Appearance choose how the line runs and give it a label. |
| Say a connection is safe to repeat | Click it and switch on Safe to repeat where arriving twice does the same as once. A connection that retries is asked what happens if it goes through twice until you do, unless it only reads or takes. |
| Say how long a call waits | Click the connection. Under Timeout (ms), leave it empty until you have decided: the question about the call hanging is then a gentle one. Enter `0` if the call has no timeout at all, and the question is a firm one. On a stream, the timeout says how long it may send nothing, and the question is about the stream stalling. |
| Draw who uses the system, work that starts from a clock, or a store of files | **User** is a person and **Client app** the program on their device, joined by a line that says the person uses it. Nothing is asked about the two blocks themselves: they are outside the system. A line of theirs that retries is asked about like any other. **Job** is work that starts from a clock or a trigger and ends. **File store** keeps files, not rows. |
| Rename a block | Double-click it, or press Enter with it selected. |
| Add a note | "Note" in the left panel, under Annotations, or type "note" on the canvas. It opens for writing at once: Enter starts a new line, Ctrl/Cmd+Enter or a click elsewhere finishes, and Escape puts back what was there. A note is drawn in the picture and left out of Mermaid. Nothing joins to it, and the rules ask nothing about it. |
| Resize a block | Select it, then drag a corner or an edge. |
| Select several | Hold Shift and drag on the canvas, Shift-click, or press `Shift+B` and drag a box on empty canvas. Ctrl/Cmd+A, or Select everything under **More** (top right), selects everything. |
| Line blocks up | With several selected, use the bar under them to align or spread them out. Right-click for more: order, lock, copy. |
| Put blocks in a group | Select them and press Ctrl/Cmd+G, or choose Group in the right-click menu. Or drag "Group" from the left panel onto the canvas. |
| Move a block into or out of a group | Drag the block until its middle is inside the group, or outside it, and let go. The group lights up while the block is over it. |
| Say what a group stands for | Click it and pick a Kind: Region, Zone, Project, Network, Team or Group. Each has its own colour and line. |
| Show stages as bands behind the diagram | **Layers** in the diagram's own Properties (with nothing selected): add a layer, name it, choose whether its band runs down or across. Drag a block onto a band to put it in that layer, or pick the layer in the block's properties. Under **More** (top right), "Hide the layer bands" shows or hides them. |
| Highlight one layer | Its eye button in Layers. Everything else is dimmed until the eye is pressed again, or Escape. |
| Take a group away | Select it and press Ctrl/Cmd+Shift+G. What is inside stays where it is. Deleting it asks whether the blocks inside go too. |
| Find blocks that sit on top of each other | They get a dashed amber outline, and the status line says how many ("3 blocks overlap"). Click it to see them. The Review tab offers Move apart: each one goes down below what it covers, in one step that can be undone. |
| Move around | Hold Space and drag, press `Shift+H` for the hand tool, or drag with the middle button. Press `1` to fit the diagram, or use the buttons at the foot of the canvas. While the whole diagram is on show it stays on show as panels open and close and the window changes size, until you move or zoom the view yourself; `1` or the fit button brings that back. |
| Put a question aside | The card's × button, which puts the whole question aside in one step; or the × beside one block in its list, which puts that one alone aside. "Show N put aside" at the end of the list brings them back. |
| Keep several diagrams | The diagram's name at the top opens the **Library**: every diagram in one list — the ones on this device, most recently used first, with your links, the ones you watch and the examples. New and Open a file stand at its head, and each device row carries open, rename, duplicate and delete in its own menu. Each diagram keeps its own view. A new diagram starts with the core blocks alone; "New with the same packs" (under New's small arrow) starts one with the packs that are on. |
| Find systems that need attention | Open **Needs attention** from the Library to see which systems kept in this browser have review, ownership, deployment comparison or link expiry work. Filter by owner or reason and open the relevant part of the diagram, or its Share sheet to update or stop the link. |
| Open another diagram from a block | Click the marker on a block's corner, or select the block and press `Shift+O`. That diagram opens, and the header shows the way back: click a name there to return, landing on the block. |
| Begin a diagram for a block | Click the block and, under Another diagram, choose "Start a new diagram for this block…", or right-click it. The new diagram opens with what feeds the block on the left, what it feeds on the right, and an empty frame for its parts. Lay it out by hand. |
| Move a busy area to a diagram of its own | Select the blocks, then the last button in the bar under them, or "Move to a new diagram…" in the right-click menu. One group takes their place and opens the new diagram, and every connection to the rest is kept. Scenarios go on playing here: their steps light the group in place of the blocks. |
| Keep a file, open a file | Download under **More** (top right), beside Save to Google Drive… where Drive is set up. Open a file… stands at the head of the **Library**. A file dropped anywhere on the page opens as a new diagram, and Ctrl/Cmd+S saves the open one as a file. The line under the diagram's name says where the open diagram lives — only in this browser, saved to its file, its link and how far your changes have gone out — and a click on it goes there: the Library, the save, the download, Share, or the newer version beside this one. A save that could not be kept is said first, with the download beside it. When blocks open other diagrams, the file holds them all, and opens whole. |
| Share a link, or publish to your team | The labelled button on the top bar — **Publish** where this diagram's team link is your own, **Share** for anyone else. Share asks one thing: who is the link for? Anyone with the link opens an encrypted copy (the key is in the link; the server that keeps it cannot read it); My team makes a link your Workspace opens, each publish a new version. A link made here is copied from the sheet, brought up to date after the diagram changes, and stopped. A link works for a year from the last time it was made. |
| Keep a picture, or Mermaid text | Export under **More** (top right), or in that list. SVG, PNG or Mermaid, with a choice of background and scale for the pictures, and of whether a picture carries a legend under it. The sheet shows what comes out before it is saved, and the Mermaid text can be copied from it. |
| Show what the colours mean | "Legend" in the status line. It is off until you ask for it, and it stays on in a presentation. It is worked out from what is in the diagram, so it never disagrees with the drawing. |
| Add blocks and questions for a domain | **Packs** in the diagram's own Properties (with nothing selected) — reached too from the foot of the blocks panel and the head of the review, where the packs that ask are named. |
| Show or hide the panels, the layer bands or the mini-map | **More** (top right), under Show and hide. The mini-map is off until you switch it on, and the app remembers that. In a window under 1100 wide both panels start put away, so the canvas has room, and they follow the window until you show or hide one yourself. At 1440 wide and narrower the blocks panel is a rail of icons while the review panel is open, so the diagram has room; its header button brings the names back for that visit. The app remembers only what you show or hide yourself. The empty canvas offers to show the blocks panel, and the count of questions in the status line opens the review: it is a button whenever the review is not on show, and works from the keyboard too. **Review panel** in the top bar shows and hides the review panel, and is lit while it is on show. |
| Change the theme | **More** (top right), under Theme: match the computer, light, dark or projector. |
| Find what the top bar keeps | Seven controls at most stay on it: the diagram's name — the button that opens the Library, with a dot when watched links have news — Undo, Redo, Share or Publish, Present, the review panel and **More**. Everything else is under More, with its key beside it. Present is there only when the diagram has a scenario to play, and Share/Publish only where a share service is set up. |
| Find the documentation or the source code | **Documentation** and **Source code** in the status line, at the foot of the window. Each opens on GitHub in a new tab: the guide in the README, and the repository. Under 900 wide only Documentation stands, and the source is beside the guide. |
| See what comes after a block | Select it. The blocks panel lists **Likely next** at the end of its list, after the categories, which stay where they are; its header says so, and takes you there when pressed. Each comes with its reason. Click one to add it beside the selected block, joined to it, in a clear spot. The new line says what it does from the first moment: a line to a queue sends, one from a queue is taken, and one from a person to their app is a use. The box that opens from a block's dot puts them first too. |
| Start from a piece | Under "Start from a piece" in the blocks panel, or on an empty canvas. The piece lands in the middle of the view. |
| Send someone straight to an example | A link. `https://sruja.ai/?example=orders` opens the order example. `?example=order-saga` opens any of the twenty drawings of [the evaluation](docs/evaluation/SUMMARY.md), each by the name of its file in `examples/`. It opens beside what the person has kept, never over it, and the link then leaves the address, so a reload opens no second copy. A name that is no example gets a short message, and the normal start. |
| Send someone straight into a talk | Add `&present=1` to a link to an example, or to a shared link, before its `#`. The talk starts at the first step, in the window: a page that has just loaded is never given the whole screen. The bar has the button that fills it. |
| Learn by fixing a design | Challenges under **More** (top right). Change the diagram until every goal says Done, then read why it matters. |
| Walk an audience through the diagram | The Flows tab on the right: Record a scenario, then click blocks on the canvas in the order things happen. Each click becomes a step with a line to edit. Hold Shift for a step that happens at the same time as the last. |
| Show what happens when a step goes wrong | Choose a step and press "What if something goes wrong from here?". The new scenario plays the same steps up to there, then its own: record them, or start from "The call times out" or "The block it reaches is down". |
| Present | The play button in the top bar, the one on the canvas, or Ctrl/Cmd+Enter. The screen fills with the diagram and a caption bar: click, Space or → goes on, ← goes back, the marks along the bottom jump to a step, and Esc leaves. F stops the view following each step. While presenting, no message and no question count is on show; what was unread is there again afterwards, and the view is as it was before the talk. |
| Go into another diagram while presenting | In the Flows tab, a step that lights a block with a marker has "Go into “…”" under it: the talk closes in on the block, shows that diagram, and comes back on the next step (up to three levels deep). While recording, click a block's marker to record steps inside its diagram, and press **Back up** in the Flows tab to end the visit. Or click a marker during the talk; use Next or Back, the bar's button, or the marker of a block that opens the diagram you came from to return. |
| Navigate the whole system | Open the **Map** tab (`Shift+M`) in the left panel to see the system as a tree, filter by owner, or spot diagrams unchecked for 90+ days in amber. Press `Ctrl/Cmd+K` to search blocks across every diagram, use the browser's Back/Forward (`Alt+←/→`) or `Shift+U` to move between levels, rest on a marker to peek beneath, or choose **Copy link to here** from a block's right-click menu. |
| Record ownership and operational links | Select any block and open **About** in the inspector for Owner, Repository, Docs, API, Dashboard and Runbook. Empty fields store nothing, links open in a new tab, and none appear in exported pictures. Switch on "Who owns this service?" under **Packs** if you want the review to ask about missing owners. |
| Link to a record in another tool | Select a block or a connection, or nothing for the diagram itself, and press **Add a link** under **Links** in the inspector. A scenario open in the **Flows** tab has the same section. Any HTTP or HTTPS address works, including an internal one, and its host is always shown. Sruja never opens or reads the address by itself. When the same address is linked from other places in the diagram, they are listed under it: press one to go there, or **Show all on the diagram** to select the blocks and connections together. **What this link touches** lists every place in the system with that link, in any of its diagrams, and apart from them what depends on those blocks and connections. Links stay in your own files and are left out of shared copies. |
| Mark a diagram as checked | In the inspector, with nothing selected, press **Mark as checked** to record who checked the diagram and when. |
| See how two designs differ | Choose **More → Compare designs**, pick the other diagram, then **Show on the diagram**. Solid outlines are only in this design, dashed ones are set differently, and the rest is dimmed. |
| Compare or start from what is deployed | Choose **More → Compare with what is deployed…** (or the **From deployed file** tab in **Describe a system**) and pick a `docker-compose.yml`, Kubernetes manifest, or `terraform show -json` file. Everything is read in the browser and nothing changes until you accept a difference. |
| Use the layers a pack brings | Layers offers them in one click while that pack is on and the diagram lacks them, such as "Add 6 layers from GCP data lake". |

Everything is saved in the browser as you work. A reload brings back the open diagram, its view, the
theme, whether the mini-map is on, its undo steps, and the way back to it when a block led there. A
browser set to block what sites keep gives the app nowhere to save. The app still runs, the status
line reads **Not saved**, and a message offers the diagram as a file. If that message is dismissed,
the next change brings it back.

Messages belong to the diagram they are about. One that says something went wrong stays until it is
read, and goes when another diagram is opened or a new one is started. The same message is never
shown twice over: the one that came later takes the first one's place.

## Share links

Opening a shared diagram creates a local copy. Editing it leaves the published version unchanged.
For team links, Sruja tells you when a newer version is available.

- **Anonymous links** let anyone with the full link open a copy. The browser encrypts the diagram
  before uploading it. The key follows the `#` in the link. Treat the full link as private.
- **Team links** let signed-in teammates in the same Workspace open published versions.
  The [share service](server/README.md) can read these diagrams.
- **Keep a backup.** Download a JSON file so you can reopen it if the link expires or is revoked.
- **What is shared is what a downloaded file holds**: the open diagram, and every diagram its blocks open, each
  with its name. It opens the way a file opens.
- **This browser remembers each link it made**, so the sheet can show it again, bring it up to date under the
  same link, or stop it. A link works for a year from the last time it was made or brought up to date.
- **A diagram larger than 512 kB cannot be shared.** Download it and send the file.
- **A link can open straight into a talk.** Put `?present=1` in it, before the `#`.
- **A team link is a line of versions.** The first make publishes version 1, from Share's My team choice. After that the bar says **Publish**: its sheet asks what changed, in a line, shows you what your team will be told before it goes — the blocks and connections that came, went or changed, and the questions the change settles — and sends the next version under the same link. If someone published while you were drawing, your publish is stopped and the sheet offers to reload the latest, so nothing is quietly written over. **Share a copy…** still makes an encrypted link for anyone, and **Link settings…** holds the title, the lifetime, the channels and the stop.
- **A team link keeps its last twenty versions.** **History** on the bar lists them: when each was published, by whom, the note, and what changed, in full. Any version opens beside your own diagrams as a new diagram of its own.
- **A copy of a team link knows where it came from.** When the link moves on, a bar above the status line says so — "A newer version, 4, was published on 15 December: the new worker" — with **Open it beside this one**, **Watch** and **History**. Opening the link says how far you have seen.
- **Watch a team link.** Watch stands on the bar, in the history, and under the link of a copy in the Share sheet. My links keeps a second list, **Watching**: each row shows how far the link has come, and a dot with the summary of what changed where there is a version you have not seen. Opening the link takes the dot away. A dot on the diagram's name at the top counts the watched links that have one. The owner of a link watches it from the first publish, and may stop like anyone else — every row carries a **Stop**.
- **Tell a channel.** The owner of a team link can tell its publishes to chat channels, from **Link settings** (on the Publish sheet, and on every link's row in the Library): incoming webhooks of Google Chat, Slack, Teams and Logic Apps, and no other host. **Send a test** posts one straight away. Every publish is told on every channel that is on, once your save is done. A channel that misses three publishes in a row is switched off; the only way back is to remove it and add it again. The address of a channel stays on the server; the sheet shows its host and its last four characters.

The site offers Share only where a share service is set up for it. Someone running their own copy of the app can
put out their own: [sharing-deploy.md](docs/sharing-deploy.md) is the checklist of the owner-only steps and every key, beside [`server/README.md`](server/README.md). While no service is named, Share is hidden and a diagram is kept in this browser only.

## Google Drive

A diagram stays in this browser first. When Google Drive is configured, the **Library** also offers **Open from
Google Drive…** and **Save to Google Drive…**, and `Ctrl/Cmd+S` saves back to the linked Drive file. Access tokens
are kept in memory only and never written to browser storage.

A page without the three Google variables set shows no Google Drive buttons. To turn it on for your own deployment
or local copy:

1. Create a Google Cloud project.
2. Turn on the **Google Drive API** and the **Google Picker API**.
3. Set up the OAuth consent screen: **External**, with only the `https://www.googleapis.com/auth/drive.file` scope,
   and links to a privacy policy and home page.
4. Create a **Web** OAuth client whose authorised JavaScript origins are the app's addresses and
   `http://localhost:5173`.
5. Create an API key restricted to the **Google Picker API** and to the app's HTTP referrers.
6. Note the project number — that is the Picker app id.
7. Put `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY` and `VITE_GOOGLE_APP_ID` in the repository's Actions
   variables (`vars`), or in `.env.local` to try it locally.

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
