# User guide

What the app can do, how sharing works and how to set up Google Drive. New here? Begin with [Getting started](#getting-started).

## Getting started

The [README](../README.md#getting-started) walks through a first review. Here are the controls for each step.

| To | Do this |
| --- | --- |
| Start a diagram | Choose **Add a block** to draw your system. To explore a sample or try the walkthrough, open **Library → Examples**. |
| Add a block | Drag it from the left panel, click it, or start typing anywhere on the canvas to search for it. One that is clicked or typed lands in the middle of the view, joined to nothing. To add one joined to another, take it from **Likely next**, or drag from the other block's dot. |
| Connect two blocks | Drag from the dot on a block's right edge and drop anywhere on the destination block. Let go on empty canvas to add a block right there, joined to the first. With a keyboard and nothing selected, press `Shift+L`, use the arrow keys to choose the source block, press `Enter`, then use the arrow keys to choose the destination and press `Enter` again. With a mouse, press `Shift+L` and click the source then the destination; if a block is already selected, one click on the destination finishes the arrow. |
| Change a block | Click it. Its properties open on the right. |
| Change a block's type | Select the block and choose **Properties → Change type**. Review the settings that will be removed and check the listed connections before choosing **Apply type**. The block keeps its location, notes and connections. Undo restores the original type and settings together. |
| Say what a connection does | Click it. Under What it does, choose whether it calls and waits for an answer, sends a message or an event, takes them, reads, writes, reads and writes, streams, is a use, depends on the other, or implements it. A sentence under Joins says what the arrow means, and the same is written on the line unless you give the connection a label. Protocol says how it is carried. A dashed line means the sender does not wait. A dotted line means the interaction is **Unspecified**. A line that depends on the other, or implements it, has no timeout or protocol to choose, since nothing travels on it. Where the gap between the blocks is narrower than the words, they go on more lines, or stand over the two blocks. |
| Read the review | Choose **Review**. When more than three questions are open in the visible groups, **Start here** highlights three, prioritizing broken rules and checks that need evidence. Imported values waiting for confirmation stay in the list below it. The remaining cards appear by rule pack. Select a card to see the affected blocks or connections. Open **Why this question** for the reason, a suggestion and plain meanings of the technical words. **Design only** groups operational questions such as backups separately. **All questions** restores the full list. |
| Find a blocking check | In **This diagram**, use **Show CI blockers** to visit proven violations or **Show unverified checks** to find assumptions that need confirmation. Press the same button again to move to the next matching card. Each list remembers its own position. Answering or putting a question aside leaves the check in force. Confirming an assumption can clear a check or reveal a violation. |
| Describe your system | On an empty canvas, or under **More** (top right). Write one thing a line, and put what it hands its work to on a deeper line — or take the Paste Mermaid tab and paste a flowchart in Mermaid's words, whose boxes become blocks and whose arrows become connections. Name the drawing. The kind of each is guessed from its name — the word the name ends on is heard first, so "Payments service" and "Email worker" are drawn as your own, and a system is outside only when a word says someone else runs it, as "Stripe" is. **Show types and connections** (**Show types** for a flowchart) previews the suggested block types. For an outline, you can also review each arrow and choose its interaction. Choose **Unspecified** if you haven't decided yet. Press **Draw it** to create the diagram. |
| Import a system you already have | On an empty canvas, choose **Import existing system**. The sheet says first where the system will be kept, then offers three ways in one row: **Sruja file** (a `.json` diagram saved by Sruja or its command line, which opens beside the systems kept here), **Mermaid** (paste a flowchart, with the guessed types shown before anything is drawn) and **Deployed file** (`docker-compose.yml`, a Kubernetes manifest, or `terraform show -json`; the row *Compare or start from what is deployed* under [Everything you can do](#everything-you-can-do) says how). A flowchart or a deployed file takes the place of an empty, unnamed system, and opens beside the rest otherwise. Files are read in the browser and nothing is uploaded. A file or a flowchart that cannot be read is said in the sheet, beside the way to choose or write another, and closing the sheet changes nothing. To keep what you opened, see the row *Keep a file, open a file* under [Everything you can do](#everything-you-can-do). |
| Undo, redo | Ctrl/Cmd+Z; Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y. |
| Delete | Select, then press Delete or Backspace. |
| Find a key or a guide | Choose **Help** at the bottom of the window or press `?`. Search for a shortcut or a guide. |

## Everything you can do

| To | Do this |
| --- | --- |
| Add a block | Use **Add a block** on the canvas. Search for a name, drag a result to the canvas, or open **Browse categories** for starters, recent blocks and suggestions. |
| Connect two blocks | Drag from the dot on the source block to the destination block. With nothing selected, press `Shift+L`, use the arrow keys to choose the source, press `Enter`, then choose the destination with the arrow keys and press `Enter` again. |
| Find a diagram | Open the Library and search by diagram or system name under **On this device**. Escape clears the search. |
| Ask a model about the diagram | Open **Ask AI**, choose an OpenRouter model and connect. [Choose a model, preview the data and send a question](#ask-ai-beside-your-diagram). |
| Copy context for an agent | Use **Copy context for an agent** on a block, scenario or review question. Check the copied names, decisions and owners before sharing them. |
| Review a proposed change | Open **Changes → Proposed change**. [Check the impact and apply selected edits](#review-a-proposed-change) to your local draft. |
| Count what the review has asked | **What the review has asked, counted**, at the foot of the review. For every diagram kept in this browser: how many questions were asked, how many were put aside, and how many a change settled. The counts are made in the browser and sent nowhere; a button downloads them as a JSON file, to send to whoever collects them by hand. |
| Change a connection's ends or look | Click it. Under Joins pick another block or swap the two ends; under Appearance choose how the line runs and give it a label. |
| Say a connection is safe to repeat | Click it and switch on Safe to repeat where arriving twice does the same as once. A connection that retries is asked what happens if it goes through twice until you do, unless it only reads or takes. |
| Say how long a call waits | Click the connection. Under Timeout (ms), leave it empty until you have decided: the question about the call hanging is then a gentle one. Enter `0` if the call has no timeout at all, and the question is a firm one. On a stream, the timeout says how long it may send nothing, and the question is about the stream stalling. |
| Draw who uses the system, work that starts from a clock, or a store of files | **User** is a person and **Client app** the program on their device, joined by a line that says the person uses it. Nothing is asked about the two blocks themselves: they are outside the system. A line of theirs that retries is asked about like any other. **Job** is work that starts from a clock or a trigger and ends. **File store** keeps files, not rows. |
| Rename a block | Double-click it, or press Enter with it selected. |
| Add a note | **Note** under Annotations in the block catalogue, or type "note" on the canvas. It opens for writing at once: Enter starts a new line, Ctrl/Cmd+Enter or a click elsewhere finishes, and Escape puts back what was there. A note is drawn in the picture and left out of Mermaid. Nothing joins to it, and the rules ask nothing about it. |
| Resize a block | Select it, then drag a corner or an edge. |
| Select several | Hold Shift and drag on the canvas, Shift-click, or press `Shift+B` and drag a box on empty canvas. Ctrl/Cmd+A, or Select everything under **More** (top right), selects everything. |
| Line blocks up | With several selected, use the bar under them to align or spread them out. Right-click for more: order, lock, copy. |
| Put blocks in a group | Select them and press Ctrl/Cmd+G, or choose Group in the right-click menu. Or drag "Group" from the block catalogue onto the canvas. |
| Move a block into or out of a group | Drag the block until its middle is inside the group, or outside it, and let go. The group lights up while the block is over it. |
| Say what a group stands for | Click it and pick a Kind: Region, Zone, Project, Network, Team or Group. Each has its own colour and line. |
| Show stages as bands behind the diagram | **Layers** in the diagram's own Properties (with nothing selected): add a layer, name it, choose whether its band runs down or across. Drag a block onto a band to put it in that layer, or pick the layer in the block's properties. Under **More** (top right), "Hide the layer bands" shows or hides them. |
| Highlight one layer | Its eye button in Layers. Everything else is dimmed until the eye is pressed again, or Escape. |
| See what a block connects to | Click it. Its connections and the blocks they reach are picked out. While you only look at a diagram, or are zoomed far out, the rest is faded: choose **Show all**, click the block again or press Escape to bring it back. |
| Take a group away | Select it and press Ctrl/Cmd+Shift+G. What is inside stays where it is. Deleting it asks whether the blocks inside go too. |
| Find blocks that sit on top of each other | They get a dashed amber outline, and the status line says how many ("3 blocks overlap"). Click it to see them. The Review tab offers Move apart: each one goes down below what it covers, in one step that can be undone. |
| Move around | Hold Space and drag, press `Shift+H` for the hand tool, or drag with the middle button. Press `1` to fit the diagram, or use the buttons at the foot of the canvas. While the whole diagram is on show it stays on show as panels open and close and the window changes size, until you move or zoom the view yourself; `1` or the fit button brings that back. |
| Answer a question | Choose **Answer** on its card and write the decision. The question moves to **Answered** and the words go into the design notes. An answer is a comment: it does not change the design, so a broken rule still blocks checks until you change the setting. Closing the form keeps what you wrote until you open another diagram or reload; **Cancel** discards it. |
| Put a question aside | The card's × button, which puts the whole question aside in one step; or the × beside one block in its list, which puts that one alone aside. "Show N put aside" at the end of the list brings them back. |
| Keep several diagrams | The Sruja button opens the **Library**: every diagram in one list — the ones on this device, most recently used first, with your links, the ones you watch and the examples. New and Open a file stand at its head, and each device row carries open, rename, duplicate and delete in its own menu. Each diagram keeps its own view. A new diagram starts with the core blocks alone; "New with the same packs" (under New's small arrow) starts one with the packs that are on. |
| Browse a local project without importing it | Open **Library → Browse a project…** and choose a folder. Select the overview JSON file, then use the open marker on a linked block or select the block and press **O**. **Back** returns to the previous view. See [the project example](#browse-a-local-project). |
| Get a weekly maintenance summary | In browsers with Web Locks, open **Library → Needs attention** and check **Show a weekly summary in this browser**. After seven days the next Library visit shows how many local systems need each kind of attention. A reason counts once per system. Systems with team links stay out of the summary. The browser stores only the next due time. Uncheck to stop. |
| Review systems together | Choose **[All systems](portfolio.md)** in the top bar to compare owners, review dates, policy versions and service capacity. Choose **Workspace directory** to scan listed team links. |
| Find systems that need attention | Open **Needs attention** from the Library to see which systems kept in this browser have review, ownership, deployment comparison or link expiry work. Filter by owner or reason and open the relevant part of the diagram, or its Share sheet to update or stop the link. |
| Open another diagram from a block | Click the marker on a block's corner, or select the block and press `Shift+O`. That diagram opens, and the header shows the way back: click a name there to return, landing on the block. |
| Begin a diagram for a block | Click the block and, under Another diagram, choose "Start a new diagram for this block…", or right-click it. The new diagram opens with what feeds the block on the left, what it feeds on the right, and an empty frame for its parts. Lay it out by hand. |
| Move a busy area to a diagram of its own | Select the blocks, then the last button in the bar under them, or "Move to a new diagram…" in the right-click menu. One group takes their place and opens the new diagram, and every connection to the rest is kept. Scenarios go on playing here: their steps light the group in place of the blocks. |
| Keep a file, open a file | Download under **More** (top right), beside Save to Google Drive… where Drive is set up. Open a file… stands at the head of the **Library**, and **Import existing system** on an empty canvas opens one too, saying first where it will be kept. A file dropped anywhere on the page opens as a new diagram, and Ctrl/Cmd+S saves the open one as a file. The line under the diagram's name says where the open diagram lives — only in this browser, saved to its file, its link and how far your changes have gone out — and a click on it goes there: the Library, the save, the download, Share, or the newer version beside this one. A save that could not be kept is said first, with the download beside it. When blocks open other diagrams, the file holds them all, and opens whole. |
| Share a link, or publish to your team | The labelled button on the top bar — **Publish** where this diagram's team link is your own, **Share** for anyone else. Share asks one thing: who is the link for? Anyone with the link opens an encrypted copy (the key is in the link; the server that keeps it cannot read it); **My team** lets you choose your Workspace or named readers. Each publish creates a new version. A link made here is copied from the sheet, brought up to date after the diagram changes, and stopped. A link works for a year from the last time it was made. |
| Share from a personal Google account | Sign in with Google and choose **Share → My team → Only people I name**. Enter verified Google account emails, choose **Make the link**, then confirm who will gain access and copy the link to send yourself (no email is sent). The first time they open it, access follows that account. Remove them in **Link settings** to revoke access. The link stays out of the Workspace directory. |
| Illustrate a diagram | **More → Illustrate** creates an [isometric SVG](#illustrate-a-diagram) of your diagram, a scenario or a stacked retry finding. |
| Keep a picture, or Mermaid text | Export under **More** (top right), or in that list. SVG, PNG or Mermaid, with a choice of background and scale for the pictures, and of whether a picture carries a legend under it. The sheet shows what comes out before it is saved, and the Mermaid text can be copied from it. |
| Show what the colours mean | "Legend" in the status line. It is off until you ask for it, and it stays on in a presentation. It is worked out from what is in the diagram, so it never disagrees with the drawing. |
| Add blocks and questions for a domain | Open **Packs** from the diagram settings or the block catalogue. |
| Check against a policy, or write one | Under **More → Check against a policy**, choose a built-in or saved policy, preview its questions, or choose **New policy** or **Change a copy** to edit one as data. **Use in this session** keeps it for the current session; **Add to this diagram’s review** keeps it with saved and shared copies. See [Policies](policies.md) for the format, where a check comes from, and how evidence and decisions are recorded. |
| Check a decision against the drawing | On an accepted decision under **Decisions**, choose **Check this decision against the drawing**, pick the database and the one service the decision permits, read what it means for the connections already drawn, then **Confirm**. The review asks about any other service that reaches straight into the database, and `sruja check` blocks on it. Renaming a block keeps the check. Removing one, or superseding the decision, leaves the check unresolved until you bind the replacement or choose **Stop checking this decision**. |
| Show or hide panels | Use **Show diagrams** for the diagram tree and **Review panel** for the inspector. **More** contains the layer bands and mini-map controls. |
| Change the theme | **More** (top right), under Theme: match the computer, light, dark or projector. |
| Move between views | Use **Diagram** for the canvas and selection properties, **Review** for questions, **Flows** for scenarios and **Changes** for comparisons and history. In **Overview**, use **Review** for system questions and **Changes** for the open drawing. The Sruja button opens the Library. |
| Find the documentation or source code | Open **Help** and choose **Documentation** for Getting started or **Source on GitHub** for the repository. Each opens in a new tab. |
| See what comes after a block | Select a block, open **Add a block → Browse categories** and find **Likely next**. Each suggestion explains why it might fit. |
| Start from a piece | Choose **Add a block → Browse categories → Start from a piece**, or use a starter on an empty canvas. |
| Send someone straight to an example | A link. `https://app.sruja.ai/?example=orders` opens the order example. `?example=sruja` opens Sruja's own architecture. `?example=order-saga` opens any of the twenty drawings of [the evaluation](evaluation/SUMMARY.md), each by the name of its file in `examples/`. It opens beside what the person has kept, never over it, and the link then leaves the address, so a reload opens no second copy. A name that is no example gets a short message, and the normal start. To open a particular diagram and select one of its blocks, use [the Charge API in the Payments platform example](https://app.sruja.ai/?example=payments-platform&d=pay-components&b=chargeApi). `d` is the diagram ID and `b` is the block ID in that example file. The **Payment service, inside** diagram opens with **Charge API** selected. |
| Send someone straight into a talk | Add `&present=1` to a link to an example, or to a shared link, before its `#`. The talk starts at the first step, paused, in the window: a page that has just loaded is never given the whole screen. The bar has the button that fills it, and Play starts the talk. |
| Embed a diagram in a web page | The player can sit inside your own page. For an example, open it in the player — [the order saga example](https://app.sruja.ai/embed.html?example=order-saga) — and use its **Embed this example** button, which gives the HTML to paste into your page. For your own diagram, **Embed player** appears in **Share** once there is an anyone-with-the-link copy; open it for the same HTML. Only embed drawings you can make public, because anyone with the page source gets the key and the entire shared copy. The embedded player follows updates to that link and stops loading when the link ends. In the player, Space plays and pauses, and ← and → move between steps. |
| Learn by fixing a design | Open **Library → Examples → Challenges**. Change the diagram until every goal says Done, then read why it matters. |
| Walk an audience through the diagram | The Flows tab on the right: Record a scenario, then click blocks on the canvas in the order things happen. Each click becomes a step with a line to edit. Hold Shift for a step that happens at the same time as the last. |
| Show what happens when a step goes wrong | Choose a step and press "What if something goes wrong from here?". The new scenario plays the same steps up to there, then its own: record them, or start from "The call times out" or "The block it reaches is down". |
| Present | Use the play button on the canvas or Ctrl/Cmd+Enter. The screen fills with the diagram and a caption bar: click or → goes on, ← goes back, the marks along the bottom jump to a step, and Esc leaves. **Play** on the bar, or Space, has the talk go on by itself: each step stays for as long as its caption takes to read, and **Pause**, a hidden tab, or any step taken by hand stops it. F toggles camera follow. A switches between the focused step and the whole architecture. While presenting, no message and no question count is on show; what was unread is there again afterwards, and the view is as it was before the talk. |
| Go into another diagram while presenting | In the Flows tab, a step that lights a block with a marker has "Go into “…”" under it: the talk closes in on the block, shows that diagram, and comes back on the next step (up to three levels deep). While recording, click a block's marker to record steps inside its diagram, and press **Back up** in the Flows tab to end the visit. Or click a marker during the talk; use Next or Back, the bar's button, or the marker of a block that opens the diagram you came from to return. |
| Navigate the whole system | Open the **Map** tab (`Shift+M`) in the left panel to see the system as a tree, filter by owner, or spot diagrams unchecked for 90+ days in amber. Press `Ctrl/Cmd+K` to search blocks across every diagram, use the browser's Back/Forward (`Alt+←/→`) or `Shift+U` to move between levels, rest on a marker to peek beneath, or choose **Copy link to here** from a block's right-click menu. |
| Record ownership and operational links | Select any block and open **About** in the inspector for Owner, Repository, Docs, API, Dashboard and Runbook. Empty fields store nothing, links open in a new tab, and none appear in exported pictures. Switch on "Who owns this service?" under **Packs** if you want the review to ask about missing owners. |
| Link to a record in another tool | Select a block or a connection, or nothing for the diagram itself, and press **Add a link** under **Links** in the inspector. A scenario open in the **Flows** tab has the same section. Any HTTP or HTTPS address works, including an internal one, and its host is always shown. Sruja never opens or reads the address by itself. When the same address is linked from other places in the diagram, they are listed under it: press one to go there, or **Show all on the diagram** to select the blocks and connections together. **What this link touches** lists every place in the system with that link, in any of its diagrams, and apart from them what depends on those blocks and connections. Links stay in your own files and are left out of shared copies. |
| Show that a block is another team's system | Select the block and press **Link to a published system** under **Another team’s system**, then choose from your Workspace directory. The block keeps its own name and shows the team on its top edge. Click that mark, or **Open system** in the inspector, to open a copy of what the team published; the message that follows takes you back. On a touch screen, use **Open system**. Someone without access sees that the system cannot be opened, and never its name. **Change** and **Remove link** are in the same place. |
| Mark a diagram as checked | In the inspector, with nothing selected, press **Mark as checked** to record who checked the diagram and when. |
| Find a risk and decide what to do next | Open **Overview**. **Review now** takes you to the first affected item in the highest-priority open question across the system. **All questions** opens the full review. The counts and tools under **Open diagram** cover only the drawing you have open. |
| Find diagram tools | Choose **All changes** in Overview or **Changes** on the canvas. **Plan and assess** groups target plans, code checks and maturity. **Compare and apply** covers proposals, other designs and deployment files. **History** opens diagram versions. For paired drawings, use **Current vs target → Plan history**. |
| Check a drawing against code | For a personal drawing, open **Changes → Check against code**. Select up to ten items and review the prompt before copying it to your coding agent. Paste its JSON reply to inspect references. Agent findings do not confirm diagram facts. For team diagrams use an [approved MCP connection](remote-mcp.md). |
| Assess architecture maturity | Open **Changes → Architecture maturity** and [check the evidence for each area](#architecture-maturity). |
| Plan a target architecture | In **Changes → Current vs target**, choose a saved diagram. Use **Swap roles** if the open drawing is your target. [Compare the two designs](#current-vs-target) without applying edits. |
| See how two designs differ | Choose **More → Compare designs**, pick the other diagram, then **Show on the diagram**. To try a change, duplicate the diagram in the **Library** first and change the copy. The diagrams above and inside the open one are not offered, because they show another level of the same design. Solid outlines are only in this design, dashed ones are set differently, and the rest is dimmed. |
| Compare or start from what is deployed | Choose **More → Compare with what is deployed…**, or to start a diagram from it take the **Deployed file** tab of **Import existing system** on an empty canvas (or the **From deployed file** tab in **Describe a system**), and pick a `docker-compose.yml`, Kubernetes manifest, or `terraform show -json` file. Everything is read in the browser and nothing changes until you accept a difference. A file that only says one service depends on another, or gives it the other's address in an environment setting such as `CART_ADDR: cart:7070`, gives an unspecified connection: click it to say what it does. Only the name of the service is taken from a setting, never its value, and settings kept in a Secret, a ConfigMap or an env file are not read. A value the file gives differently, such as 3 instances against 1, is listed with a button to take it. **Add all missing** only adds: these files often leave connections out, so renames and removals are accepted one at a time. |
| Use the layers a pack brings | Layers offers them in one click while that pack is on and the diagram lacks them, such as "Add 6 layers from GCP data lake". |

Everything is saved in the browser as you work. A reload brings back the open diagram, its view, the
theme, whether the mini-map is on, its undo steps, and the way back to it when a block led there. A
browser set to block what sites keep gives the app nowhere to save. The app still runs, the status
line reads **Not saved**, and a message offers the diagram as a file. If that message is dismissed,
the next change brings it back.

Messages belong to the diagram they are about. One that says something went wrong stays until it is
read, and goes when another diagram is opened or a new one is started. The same message is never
shown twice over: the one that came later takes the first one's place.

## Illustrate a diagram

Open **More → Illustrate** and choose what to show.

- **Whole diagram** lays out blocks and connections on an isometric grid.
  Moving dots show the direction of calls. Notes and group boundaries are omitted.
- **Scenario** follows the steps you recorded in **Flows**, including replies,
  timeouts and retries. Choose a scenario on the current diagram lasting up to
  60 seconds. The still shows the participating blocks together.
- **Stacked retries** compares the maximum number of calls on a path before
  and after removing retries from the final connection. You can also select
  **Animate this finding** in Review. The preview leaves your diagram unchanged.
  To make the change, edit the connection in the diagram.

Choose **Animated** for a loop or **Still** for a single picture. **Download SVG**
saves the preview locally. Animated files show a still when the viewer requests
reduced motion. Check the preview before sharing. The file includes block names
and can include the full text of scenario captions even when the picture shortens them.

To play the animation on GitHub, commit the SVG and reference it as a Markdown
image, for example `![Checkout retries](docs/images/checkout-review.svg)`.

## Ask AI beside your diagram

Open **Ask AI** in the web editor, or **More → Ask AI** on a smaller screen. Choose **Try sample draft** to explore the review flow without connecting an account or sending a request.

1. Choose how to use AI. Personal users can copy a prompt to their existing Claude or Codex session, or connect OpenRouter and pay with their own credits. Workspace accounts see only models enabled by the [service operator](../server/README.md#optional-hosted-architecture-assistant). If temporary hosted access is enabled, use sample data and complete the Cloudflare check.
2. Ask a question such as “What happens if the receipt worker fails?” or choose **Draft a diagram** and describe a new system.
3. Start with just the prompt, or add selected blocks, the current diagram or a related local diagram. Check the preview before sending. Documentation and schema URLs are optional and the assistant does not fetch their contents. Team-linked diagrams stay out of this picker. Use an [approved MCP connection](remote-mcp.md) for team context.
4. For a connected model, choose **Send question** or **Generate proposal**. The selected provider receives readable text, including any context you chose. Hosted requests also pass through the Sruja service. Remove secrets first. Check assumptions with your team before acting on an answer.
5. Review the proposal, download it or choose **Open in Sruja** to create a separate diagram. Your original stays intact. Publish the new diagram yourself when it is ready for review.

Minimize to continue editing. Reopen the panel to resume. Including the last question and answer in a follow-up is optional. **End chat** clears the conversation from the panel. Provider billing and retention policies still apply.

### Use your existing Claude or Codex session

Choose **Use Claude or Codex by copy and paste**. For a new system, start without diagram context. For an existing system, select the relevant blocks and use **Compare with** to include one related local diagram. Sruja describes explicit links between visible blocks and diagrams, including blocks that stand in for a block in the other diagram. Matching names alone do not establish a link.

Choose **Include accepted decisions in scope** to include eligible decision statements. Selected blocks include only their decisions. A whole diagram can also include diagram-wide decisions. Check the preview for sensitive information or omitted details.

1. Choose **Draft a diagram** and describe the change. For example, “Check how our checkout code sends receipts and propose a design that still works when the email provider fails.”
2. Expand **Preview full prompt**, then choose **Copy prompt**. Your clipboard may sync across devices. Paste into an authorized coding agent session with the appropriate repository open. The agent can cite files it has inspected. Sruja does not upload your repository. For a question alone, read the response in your agent.
3. Paste the JSON response in **Paste proposal JSON**. Review the proposed drawing and verify code references against the intended revision. If the preview changes, regenerate the prompt and response.
4. Keep the relevant checks. Download the JSON and choose **Download review notes** for the companion Markdown checklist. Commit both files to the team’s proposal folder and request review. The notes start with a pending decision and leave ownership, verification and approval to the team.

For a direct agent connection or approved team diagrams, use [Sruja MCP](remote-mcp.md). The copy workflow is available for personal use outside managed workspaces.

## Ask with your own OpenRouter account

For personal diagrams outside managed workspaces, the same **Ask AI** panel can send questions through your own OpenRouter account. Sruja's regular review runs locally and works without this connection. The standalone bundle omits this feature.

1. In **Ask AI**, choose a model under **Your OpenRouter account**, or **Other OpenRouter model** for any ID.
2. Choose **Connect OpenRouter**. In the popup, check the site, workspace, spending limit and expiry before authorizing. Sruja suggests a $1 limit and one hour. You can change both in OpenRouter. Connecting creates an API key without sending any diagram content.
3. For **Other OpenRouter model**, copy an ID from [OpenRouter's model list](https://openrouter.ai/models) in `provider/model` format, or a listed `:free` variant. Check the model's price and [provider data policies](https://openrouter.ai/docs/guides/privacy/provider-logging).
4. Choose what the panel may read under **Diagram context**. **Exclude current diagram** leaves out the current snapshot. An included previous question and answer may still contain diagram details. For a targeted question, choose **Selected blocks** and check the preview. **Current diagram** sends up to 30 eligible blocks in drawing order with up to 50 connections between those blocks; a selection has no priority there. A related local diagram can be added under **Compare with**. **Include accepted decisions in scope** adds decision statements you have accepted, and **Include documentation and schema URLs** adds reference links from the chosen scope; the assistant never fetches their contents. With a previous turn in the chat, you can also include that question and answer. Numbers stand for blocks in the preview. Notes, groups, owner details, internal IDs and edge labels are left out. Names themselves can contain sensitive data. Only send what you have permission to share. The exact text is shown in the preview above the send button before anything is sent — check it.
5. Choose **Send question** for an answer in plain text, or **Draft a diagram** and **Generate proposal** for a proposed diagram to review before opening. Either choice transmits the question and the chosen context directly to OpenRouter for processing by a model provider. Your OpenRouter account pays for usage. Sruja requests providers that deny data collection. Account settings and provider retention policies still apply. The model has no editing tools.

**Stop** cancels the local request. An already sent request can still be billed. **End chat** discards the conversation and cancels pending work. Switching diagrams or ending the chat also puts the context choice back to **Exclude current diagram**, so a follow-up never silently carries the previous diagram with it. The OpenRouter connection stays in this tab until you **Disconnect**, reload, close the tab or change your Sruja sign-in. Signing in, switching accounts or signing out cancels pending requests. To disable the key at OpenRouter, [delete the Sruja key](https://openrouter.ai/settings/keys). Signing out of Sruja does not revoke the key at OpenRouter.

To work in Claude Code or Codex, [connect to a published diagram](remote-mcp.md), or choose **Use Claude or Codex by copy and paste** above. The **Connect via MCP** link in the panel opens [MCP connections](https://app.sruja.ai/?mcp=1), where you can also revoke access. These tools work independently of OpenRouter.

The [OpenRouter PKCE flow](https://openrouter.ai/docs/guides/overview/auth/oauth) requires HTTPS or local development on localhost, popups and a browser with BroadcastChannel. The site host receives a one-time code and state in the callback URL. The dedicated return page clears them from the address. Only the tab with the matching verifier can redeem the code. The verifier and key stay in memory. If you close or deny the popup, choose **Stop**. The browser waits up to two minutes to connect and 45 seconds for a response. If a request times out, check your OpenRouter activity before retrying.

## Architecture maturity

Open **Changes → Architecture maturity** for the current diagram. Assess components, connections and scenarios separately. Inspect the listed items and sources to see which claims still need confirmation. Item counts can overlap when a block has both an assumption and an unknown setting.

| Stage | What supports it |
| --- | --- |
| Concept | No component, connection between components or scenario with steps is drawn for that area. |
| Designed | At least one example is drawn. This says nothing about completeness or implementation. |
| Reviewed | You cite who reviewed the design, when and with what outcome. |
| Validated | You also cite a passing test or source check with the revision and result. |
| Operationally verified | You also cite a dated observation in a named running environment and its outcome. |

For example, the Sruja sharing flow describes how a link is created. A reviewer could check who encrypts the snapshot. A test could check that the browser sends ciphertext. To make a claim about a deployed environment, the reviewer would still need evidence from that environment.

The last three stages are self-reported. Record evidence that covers the area under review and describe any limits. A citation does not resolve a question, confirm a fact or approve a version. Use **Undo last stage** to correct an entry and **Copy assessment** to keep a summary with the references you submitted. Use **Save assessment** to keep a dated snapshot of all three areas. Only submitted references are included. Closing discards unsaved changes. Keep secrets out of references.

Open **Assessment history** to see the stages, summaries and references from each save. Compare each entry with the one before it. A lower stage can reflect missing evidence after a revision. It does not establish that the running system changed. Only the latest save can prefill the assessment, and only if the diagram revision still matches. Even a layout edit can change the revision.

History stays with this diagram in this browser profile. It is visible to others using the same profile and is separate from downloaded diagrams, shared links and team versions. Clearing browser data can remove it. **Clear assessment history** requires confirmation and leaves the open assessment unsaved. Diagram deletion follows the local version recovery period.

## Current vs target

Open the current drawing and choose **Changes → Current vs target**. Pick a saved design at the same level. To explore a new direction, duplicate your system in the Library, edit the copy and use **Swap roles** to make that copy the target. The comparison covers one pair of diagrams at a time.

Read settings from current to target. For example, **Instances · 1 (default) → 2** means the current design relies on a default and the target specifies two instances. Check the deployment before making claims about running instances. The review separates new and shared questions from those no longer raised, hidden by review changes or missing retry evidence.

Turn on **Show implementation status** to label individual changes. A target-only block starts with its status unspecified. **Highlight** marks differences on the open diagram. Expand **Implementation status** in the canvas banner to see your labels. **Copy plan** includes the change list. A local copy includes visible labels. An account plan includes all labels, even when hidden, so you can recover edits after a conflict. Hiding the controls keeps the labels. They are self-reported and do not confirm evidence, record approval or change either diagram.

**Save plan** remembers the two diagrams, their roles, revision identifiers, change list and labels in this browser profile. **Save progress** adds a dated entry. Save before closing, changing diagrams or swapping roles. Anyone using this profile can read these plans. Shared links and diagram exports exclude them.

Reopen **Current vs target** from either diagram. A single saved plan opens automatically. Use **Saved plans** to choose between several. **Plan history** shows the changes in status between saves. If either drawing changes, including layout edits, earlier statuses stay in history and the new comparison starts with unspecified statuses. A change that disappears does not count as built.

**Forget plan** removes the selected direction and its history after confirmation. Both drawings remain in the Library. Deleting a drawing also puts its plans on the local version recovery schedule.

### Sync a plan across devices

When sign-in and the share service are configured, open **Changes → Current vs target**. Save the local plan first. Expand **Sync across devices**, check the account, then choose **Create account plan**. This sends both selected diagrams, including notes, and the complete saved change history to the service. The service can read these records. Nested diagrams, local file connections and the rest of your Library stay on this device.

On another device, sign in to the same account and choose **Current vs target → Open account plans**. Pick an account plan. Status edits sync automatically after a one-second pause. **Sync progress** sends them immediately. While the plan is open and visible, Sruja checks for newer drawings and progress every 20 seconds and when you return to the tab or reconnect.

Different changes merge automatically when both devices have the same diagram revisions. If the same item has two different edits, compare the earlier status with **Mine** and **Account**. Choose **Keep mine** or **Use account** for each conflict, then **Apply choices**. When a diagram has changed, copy your unsynced edits before choosing **Discard edits and review latest**. No statuses carry over automatically to a new diagram revision.

#### Recover an earlier account drawing

Open an account plan, then expand **Plan history**. Choose **Preview revision** to compare each open drawing with the result of a restore. Switch between **Current** and **Target** to inspect both sides of the plan. The numbers on the buttons count changed items and diagram-level categories.

The preview reads from **Open drawing** to **After restore**. A red minus marks a removal, a green plus marks an addition and a blue delta marks a change. Select a block or connection in the list to focus both views. **Show all** returns to the full drawing. Items match by ID, so a rename or move can appear as one change. A diagram change says nothing about deployment.

Use **Download diagram** for a separate JSON copy of the selected drawing. **Cancel preview** leaves the plan unchanged.

Select one or more blocks and connections to recover together. Switch between **Current** and **Target** without losing your selection. Click a selected row again to deselect it. **Show all** resets the zoom and **Clear selection** removes all choices.

For a changed item, choose the entire item or an individual setting. Use **Also include** to select additional settings. Each setting keeps the evidence recorded with its historical value. Connection interaction and call mode stay together. If the endpoints or block type changed, restore the whole item to keep evidence in context.

Choose **Review selection**. Inspect both previews and the **Required changes** list. For example, restoring a missing connection can also restore its endpoint blocks and their parent groups. Removing a block can remove or rewire its connections. Check for changes to group contents, too. If a flow, comment or review record would be left without its subject, the restore stops. **Back to changes** keeps your choices so you can adjust them without saving.

**Confirm restore** saves the selection and its dependencies together as one revision. Earlier progress reports stay in history. The new revision starts with unspecified statuses.

With no row selected, choose **Restore as new revision** and **Confirm restore** to restore both drawings. This starts a fresh set of unspecified implementation statuses and keeps earlier reports. The replaced drawings become the newest recovery point. To undo a restore, preview that point and restore it in turn. The local Library stays unchanged.

A restore uses the same device queue as diagram edits. Finish pending edits first. Offline, wait for the device save message. A competing drawing change pauses sync for review. If the plan cannot retain the replaced drawings within its size limit, download the earlier pair instead.

Account plans retain up to five distinct earlier drawing pairs within 700 KB, including the active drawings and progress history. The number can shrink as the plan grows. Several edits made before sync can form one revision. Older entries without stored drawings show progress only. Update Sruja on your other devices before editing these plans. Older editors cannot read the new recovery format.

#### Working offline

While online, open an account plan and choose **Offline access → Make available offline**. Wait for **Available offline**. On this browser, reopen the editor under the same account and go to **Changes → Current vs target → Available offline on this device**. Choose the plan and expand **View diagrams** to switch between current and target, zoom or download a drawing. The saved version can be out of date. You can update implementation statuses offline.

To edit a saved account drawing, select **Current** or **Target** and choose **Open canvas**. The canvas works on a separate draft. Your local Library drawing stays unchanged. For small changes you can also use **Edit diagram**.

- Choose a block type and press **Add block**, or drag the button onto the canvas. Move a block by dragging it and resize it from the lower right corner. Drag a connection from the right dot of one block to the left dot of another.
- On a phone, use **Details** to select a block or connection, edit settings, set its position and size or choose a destination and press **Connect**. Hide Details for more drawing space.
- Use **Auto layout** to arrange the drawing, **Fit all** to see it, and Undo or Redo to step through edits. Locked blocks stay in place. Deleting a group keeps its contents.

**Open canvas** saves edits automatically after a short pause (about half a second). Finish a number or property field by pressing Enter or leaving the field. **Done**, Close, Escape and Ctrl/Cmd+S save pending changes before closing the canvas. The compact **Edit diagram** form still requires **Save diagram**.

Both editors store the diagram pair and history on this device and queue the change for automatic sync. Wait for **Saved on this device** or **Synced** before reloading. Closing a tab earlier can lose the latest edits. If saving fails, fix the field or retry. Download a copy before leaving if the error persists.

An open plan checks for account updates on focus, reconnect and about every 20 seconds while visible. A clean canvas can adopt a new drawing and reset its undo history. Additional offline saves update the pending revision. Implementation statuses start fresh on the new revision. Finish syncing one kind of edit before switching between progress and drawing changes.

If another device revises the diagrams first, automatic sync pauses. Expand **View account version** to compare it with your pending diagrams. Download your work before choosing **Discard diagram edits** to use the account version. Download and discard are also available from the comparison if the account plan is removed.

Use a trusted browser profile. **Remove offline copy** deletes the saved plan on this device and leaves pending edits and the account plan intact. Signing out hides copies but retains them. Clearing site data or browser storage eviction can erase copies and unsynced edits. You need a connection if you have to sign in again.

If you lose connectivity while editing an open account plan, wait for **Saved on this device** before leaving. Pending statuses, change labels and revision references stay in this browser across reloads and sign-out. If a request may already have reached the service, Sruja pauses editing until it checks the result. Copy your edits before leaving if browser storage is unavailable.

When the editor is running online with the original account signed in, pending progress and diagram edits retry even with the comparison closed. For plans made available offline, browsers with Background Sync may also retry after the editor closes while your session is valid. Timing depends on the browser. Reopen Sruja online to resume if necessary. Open **Current vs target → Pending edits on this device** to copy or discard edits, or choose **Review plan** to resolve conflicts. A removed plan is never recreated automatically. Plans you haven’t saved for offline access require a connection to open.

To upload changes from your separate local Library, edit the original local drawing and save the updated comparison. Under **Sync across devices**, use **Find existing plan** and choose the original destination, then **Update account plan**. New diagram revisions start with fresh statuses. Earlier progress stays in history. Unrelated plans and conflicting edits cannot replace each other.

Each account can store up to ten plans of 700 KB each. Uploading local diagrams and revising account diagrams require your explicit action. Local saves remain independent, so you can still work during an outage. **Plan history → Delete from account** removes the account copy. Offline copies can remain on other devices. Forgetting a local plan or signing out leaves the account copy intact. If a plan cannot be opened, **Delete unopened plan** lets you confirm removal from the list.

## Review a proposed change

Open **Changes → Proposed change** and choose a source.

- **Agent handoff** accepts JSON with a `baseRevision` and a version 1 `proposal` patch. Use the exact standalone diagram export or the revision from an active browser review. A different revision stops the preview. Request a fresh patch against the current draft and re-check it.
- **Another diagram** compares a copy in your Library. The editable list covers block and connection changes. You can also compare a matching published version with your current diagram in **Version history**.
- **What is deployed** reads a Compose, Kubernetes or Terraform file. An absent service may still exist. Review removals and possible renames individually.

Check how many questions the proposal settles and how many blockers it adds or makes worse. Choose **Accept** or **Reject** on each item. Once you accept an item, the summary shows the selected combination. **Accept the rest** checks the remaining changes together and skips structural edits, uncertain values, lost evidence and new or worse blockers. If you change a decision, run it again.

**Apply to local draft** records one undoable edit. Open **Review** to check it. Generated values stay unconfirmed until a person checks them. Publishing and approving a version are separate actions. To stop an active browser review, use **Agent can read this · Stop**.

## Save and restore a diagram version

Open **Changes → Version history** or **More → Version history**. Enter a name such as *Before rollout* and choose **Save version**. On a phone, choose **More → Edit diagram** first to make changes.

- Choose **From** on an older version to compare it with the current drawing. Choose **To** on another version to compare two points in time.
- Choose **Restore this version** and confirm to replace the drawing, comments and review records. Sruja saves the current drawing as **Before restore** first. You can also use **Undo**. Use **Choose individual changes** to apply only the edits you want.
- A review baseline shows structural changes only. Published versions appear when signed in to a linked diagram. Restoring changes only the local copy and never publishes it.

This browser keeps named versions, the last 20 automatic snapshots and the last 5 restore backups per diagram. When you edit a saved drawing, Sruja captures its previous state at most once every ten minutes. Local versions stay on this device, outside the diagram export. Clearing site data removes them. Deleted diagrams’ history is eligible for cleanup after seven days so undo can recover it.

## Review cost, performance and technical debt

Open the [checkout example](examples/checkout-concerns.json) from the Library.
Choose **Overview** and expand the performance concern. The load test is
old. Check its date before using it to guide a change. The source address
is a placeholder. Open **Orders** or the **Place an order** flow, then use
the browser’s Back button to return to the expanded item.

In **Properties**, choose **Team concerns → Add concern** on a block or
with nothing selected for the whole diagram. Record the impact, owner,
assessment date and evidence URL. Choose **Open question** for an unknown,
**Hypothesis** for a suspected impact, **Observed** for a result someone
saw, or **Resolved** when the team has addressed it. Edit an item when
new evidence changes the assessment.

The date belongs to this assessment. Marking the diagram checked leaves it
alone. A date at least 90 days old is stale. No dashboard is polled.
These notes do not affect automated review counts or the CI gate.

The private JSON keeps the evidence address. Shared copies omit it even
when other evidence is included. The owner, impact, assessment and date
travel with the drawing. Keep confidential details out of these fields.

## Recover an edit

**Keep a file you can reopen.** Choose **More → Download** and keep the JSON.
To open it again, open the Library from the diagram name and pick the file.
Check the diagram and its linked children before discarding a backup.
If the browser says it could not save, choose **Download it** while the edit
is still visible. Reloading can lose the change.

**Before sending a file to someone else**, check which download you have.
A normal download keeps links to outside records. For a copy without those
links, choose **Download a copy to share** in the download notice. This
second file also omits links to other teams’ systems and strips evidence
details by default. Check any free text and comments for private information.
The original download still has the links.

**Another tab saved or deleted this diagram.** Choose **Download it** first.
Then **Reload** to return to what the other tab kept. If the diagram still
exists, compare it with your download and reapply the changes you want.
If it was deleted, open the downloaded file from the Library.

**Someone published a newer version.** Choose **Reload the latest** in the
publish window. Sruja opens the newer version separately and keeps your
drawing. Check both before publishing again. For example, if a teammate
added a queue while you changed a timeout, make sure the drawing you publish
includes both changes. Sruja does not merge them automatically.

## Browse a local project

Try the [project example](../examples/project-links) from a local checkout. In **Library → Browse a project…**,
choose the **project-links** folder and open **system.json**. Try both paths to the same ledger.

1. Open **Payments**, then **Ledger**. The ledger writer stores entries.
2. Choose **Back**. Check that you see **Card processor**. Go back again.
3. Open **Orders**, then **Ledger**. This time **Back** returns to **Checkout**.

The two teams keep separate files in `services/`. Both reference the same
`ledger.json` one level up. To change how entries are stored, edit that
file alone in the checkout. Close the viewer to resume editing your original drawing.

To take the project offline, return to **system.json**, choose **Preview offline copy** and check the four
filenames. **Download JSON** makes one independent system. Open it with **Library → Open a file…**.
A shared target has one parent. On the other path, use the marker and choose **Linked diagram**.
The copy keeps notes and external URLs. Check those before sharing. It omits project paths and unrelated
diagrams. The preview stops if a required file or diagram is missing. A copy can hold up to 100 diagrams,
32 levels, 1,000 links and 5 MiB. Starting from a service includes only diagrams reachable from there.

The viewer reads only the selected files, loading linked drawings when you open them or preview a copy. Selecting files individually
works for drawings in one directory. For links into subfolders, select their common folder and keep the relative
paths intact. If your browser cannot select folders, use the CLI check below
or open individual diagrams as ordinary files without cross-file navigation.
To add a link, select a block without a link and choose **Link to another file**. Select the file and
diagram by ID. To reconnect a moved file, select the referring block, choose **Repair link** and
select the moved file. Both the document and diagram IDs must match.

Choose **Download revised file**. Compare the download against the original in Git before replacing
the referring file, especially if a teammate has edited it. This revision retains the original document
ID. Keep only one version in the folder. Select the folder again and try the link before making another edit.
The browser checks the selected files again before download, but some browsers keep a snapshot and
cannot see later disk changes.
If access changed, restore permission. Then choose the folder again. The viewer does not save the selection,
import the drawings into your Library or edit their contents.

Use [the project format and CLI checks](cli.md#checking-links-across-files-experimental) to prepare a project.
Ordinary single-file saves without a document ID still open through **Open a file…**.

## Share links

Opening a shared diagram creates a local copy. Editing it leaves the published version unchanged.
For team links, Sruja tells you when a newer version is available.

- **Anonymous links** let anyone with the full link open a copy. The browser encrypts the diagram
  before uploading it. The key follows the `#` in the link. Treat the full link as private.
- **Team links** let signed-in teammates in the same Workspace open published versions.
  The [share service](../server/README.md) can read these diagrams.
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
- **Tell a reviewer privately.** Where Slack notifications are enabled and version review is on, the owner of a team link can connect one Slack workspace from a review card, and the owner or a publisher can choose **Notify in Slack** beside a reviewer still to decide. Slack finds the person by the address the review named, in that workspace alone, and sends one private message with the version number and a link to that exact version. Nothing else is in the message, nobody's access changes, and the decision is made in Sruja. See [Tell a reviewer in Slack](team-links.md#tell-a-reviewer-in-slack).

The site offers Share only where a share service is set up for it. Someone running their own copy of the app can
put out their own: [sharing-deploy.md](sharing-deploy.md) is the checklist of the owner-only steps and every key, beside [`server/README.md`](../server/README.md). While no service is named, Share is hidden and a diagram is kept in this browser only.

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
