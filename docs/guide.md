# Editor guide

Start a diagram, review the connections and save a copy. For a guided example, [follow one checkout request](first-review.md).

## Getting started

1. **Start with a sample or your system.** On an empty canvas, choose **Open an example** or **Import existing system**. To browse other examples, open **Sruja — Library → Examples**. To draw from scratch, choose **Add a block**.
2. **Draw the flow.** Add a block from the canvas catalogue or start typing on the canvas. Drag from a block’s connection dot to another block, or press `Shift+L` and choose both blocks with the keyboard. Click a block or connection to edit its properties.
3. **Review the questions.** Choose **Review**, open a question, then read **Why this question** before changing a property. The explanation gives the reason, a suggestion and plain meanings of technical terms. Use **Start here** for the first three priority questions, or **All questions** for the full list.
4. **Keep a copy.** Changes save in this browser. Use **More → Download** for a portable file, or save to Google Drive when it is configured. See [Everything you can do](#everything-you-can-do) for import, sharing and recovery details.

Use **Undo** (`Ctrl/Cmd+Z`) if an edit is wrong. **Help** at the bottom of the window, or `?`, finds shortcuts and guides.

## Everything you can do

### Draw and edit

To connect two blocks, hover over the source until the dots appear. Drag a dot onto the destination block. The arrow points toward the destination. In this example, Orders calls Payments.

![The connection starts at the highlighted dot on the right edge of Orders and ends on the Payments block.](images/editor-connect.png)

- **Add a block:** Use **Add a block** on the canvas. Search by name, drag a result onto the canvas, or open **Browse categories** for starters, recent blocks and suggestions. **Likely next** offers connected blocks with a reason; **Start from a piece** or a starter on an empty canvas gives you a starting design.
- **Connect with the keyboard:** With nothing selected, `Shift+L` lets you choose both ends with the keyboard.
- **Change a block’s type:** Select it, then choose **Properties → Change type**. Review which settings will be removed and the listed connections before **Apply type**. Position, notes and connections stay; Undo restores the type and settings.
- **Describe a connection:** Select it and choose under **What it does** whether it calls, sends, takes, reads, writes, streams, uses, depends on or implements. The sentence under **Joins** explains the arrow and appears on the line unless you label it. **Protocol** describes how it is carried. Dashed means the sender does not wait; dotted means **Unspecified**. Dependencies and implementations have no timeout or protocol because nothing travels on them. Narrow gaps wrap the label or place it over the blocks.
- **Set retry and timeout behavior:** Select a connection and set **Retries** to the number of extra attempts, and **Timeout** to how long a call waits. Mark a call safe to repeat only when repeating it cannot cause a second effect. See [the retry walkthrough](retry-walkthrough.md).
- **Draw common system parts:** Use **Add a block → Browse categories** for people, scheduled work and file stores. **Likely next** suggests connected blocks and explains each suggestion.
- **Rename or annotate:** Select a block and press `F2` to rename it, or add a note. Drag any edge or corner to resize it.
- **Select and arrange.** Shift-click blocks or press `Shift+B` and drag a box. `Ctrl/Cmd+A` selects everything. Right-click to align, reorder, lock or copy the selection.
- **Group blocks.** Select the blocks and press `Ctrl/Cmd+G`. Drag a block into or out of the group. Set the group’s kind to Region, Zone, Project, Network, Team or Group.
- **Ungroup blocks.** Select a group and press `Ctrl/Cmd+Shift+G` or choose **Ungroup** to keep the blocks and remove their group.
- **Show layers:** In **Diagram settings → Layers**, use the eye control to highlight a layer. Use **More** to show or hide layer bands and the mini-map. **Layers** offers one-click layers from an enabled pack when the diagram does not have them yet.
- **Inspect connections:** Select a block and use its connection indicators to see what it connects to. If blocks overlap, click the overlap count in the status bar. In **Review**, choose **Move apart**.
- **Move around the canvas:** Press `Shift+H` for the hand tool, then drag the canvas to pan. Press `1` or choose **Fit all** to fit the diagram; `Shift+M` opens or hides the system map.
- **Undo or delete:** Undo and redo with `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` (or `Ctrl/Cmd+Y`). Select an item and press Delete or Backspace to remove it.

### Review and decide

- **Answer a question:** Open **Review**, select a card and inspect its affected blocks or connections. Read **Why this question** for the reason, suggestion and technical terms before editing. **Answer** records a comment for that question; it does not change the design.
- **Find blocking checks:** In **This diagram**, use **Show CI blockers** for proven violations or **Show unverified checks** for assumptions that need confirmation. Press the same control again to move to the next matching card. Each list remembers its position. Answering or putting a question aside does not remove a check; confirming an assumption can clear it or reveal a violation.
- **Set a question aside:** Use the card’s × to put the whole question aside, or the × by a block to put aside only that item. **Show N put aside** at the end of the list brings them back.
- **Review a proposed change:** Use **Changes → Proposed change** to preview an agent handoff, another diagram or a deployed file. Check how many questions it settles and blockers it adds or worsens; accept or reject each item. [Review a proposed change](#review-a-proposed-change) covers the details.
- **Check a policy:** Choose **More → Check against a policy** to preview a built-in or saved policy. Choose **New policy** or **Change a copy** to edit one. **Use in this session** keeps it for the session; **Add to this diagram’s review** saves it with the diagram. See [Policies](policies.md) for evidence and decisions.
- **Check a decision:** Under **Decisions**, select an accepted decision and choose **Check this decision against the drawing**. Choose the database and permitted service, read the result for existing connections, then confirm. The review asks about other services reaching the database, and `sruja check` blocks on them. Renaming a block keeps the check. Removing it or superseding the decision leaves the check unresolved until you bind a replacement or stop checking the decision.
- **Assess maturity:** Open **Changes → Architecture maturity** and inspect evidence for each area. Designed means an example is drawn. Later stages are self-reported; Sruja does not verify citations or approve a version. See [Architecture maturity](#architecture-maturity).
- **Plan a target:** In **Changes → Current vs target**, choose a saved diagram. Use **Swap roles** if the open drawing is your target. See [Current vs target](#current-vs-target).
- **Mark a diagram checked:** In the inspector with nothing selected, choose **Mark as checked** to record who checked it and when.
- **Find diagram tools:** Choose **All changes** in Overview or **Changes** on the canvas. **Plan and assess** contains target plans, code checks and maturity; **Compare and apply** contains proposals, design comparisons and deployed files; **History** opens diagram versions. For paired drawings, use **Current vs target → Plan history**.
- **Check a drawing against code:** For a personal drawing, open **Changes → Check against code**, select up to ten items and copy the reviewed prompt to a coding agent with the intended repository revision. Paste its JSON reply to inspect citations. Agent findings do not confirm diagram facts. For team diagrams, use an [approved MCP connection](remote-mcp.md).
- **Copy context for an agent:** On a block, scenario or review question, choose **Copy context for an agent** and check the copied names, decisions and owners before sharing.
- **Count review questions:** Open **What the review has asked, counted** at the foot of Review to see counts for diagrams kept in this browser. **Download the counts as a JSON file** to share them yourself; the counts are not sent anywhere.
- **Find the next risk:** Open **Overview**. **Review now** opens the highest-priority open question; **All questions** opens the full system review. Counts and tools under **Open diagram** cover only the current drawing.

### Find and organize diagrams

- **Find a diagram:** Open **Sruja — Library** and search under **On this device** by diagram or system name. Escape clears the search.
- **Keep several diagrams:** The Library lists diagrams on this device, links you made, links you watch and examples. **New** and **Open a file…** are at the top. Each local diagram has open, rename, duplicate and delete actions. A new diagram starts with the core blocks; **New with the same packs** uses the packs currently on. Each diagram keeps its own view.
- **Browse a project without importing:** Choose **Library → Browse a project…** and select a folder and overview JSON file. Open a linked block with its marker, or select it and press `O`. **Back** returns to the previous view. See [the project example](#browse-a-local-project).
- **Review systems together:** Choose **All systems** in the top bar to compare owners, review dates, policy versions and service capacity. **Workspace directory** lists team links.
- **Find systems needing attention:** Open **Needs attention** from the Library. Filter local systems by owner or reason, then open the relevant diagram area or its Share sheet to update or stop a link.
- **Open a related diagram:** Choose a block’s corner marker or select it and press `Shift+O`. The header shows the way back; returning lands on that block.
- **Start a diagram for a block:** Select the block and choose **Another diagram → Start a new diagram for this block…**, or right-click it. The new diagram shows incoming and outgoing context and an empty frame for the block’s parts.
- **Move a busy area into its own diagram:** Select the blocks, then choose the last selection-toolbar button or **Move to a new diagram…** from the right-click menu. A group replaces them, connections to the rest stay intact, and scenarios still light the group.
- **Navigate the system map:** Open **Show diagrams** and choose **Map**. Browse the system as a tree, filter by owner or find diagrams unchecked for 90+ days in amber. `Ctrl/Cmd+K` searches blocks across diagrams; browser Back/Forward (`Alt+←/→`) or `Shift+U` moves between levels. Rest on a marker to peek beneath, or right-click a block and choose **Copy link to here**.
- **Open documentation or source:** Choose **Help → Documentation** for this guide or **Source on GitHub** for the repository. Each opens a new tab.
- **Switch views and panels:** Use **Diagram**, **Review**, **Flows** and **Changes** for the canvas, questions, scenarios and comparisons. **Show diagrams** opens the diagram tree; **Review panel** opens the inspector. **More** contains layer bands and mini-map controls.
- **Change the theme:** Under **More → Theme**, choose computer, light, dark or projector.

### Save, import and share

- **Open and save files:** Choose **Open a file…** at the top of the Library, or **Import existing system** on an empty canvas. The import sheet says where the system will be kept. Drop a file anywhere on the page to open it as a new diagram; `Ctrl/Cmd+S` saves the open diagram as a file. **More → Download** exports it, beside **Save to Google Drive…** when Drive is set up. The line under the diagram name says where it lives and links to the Library, save, download, Share or newer version. A failed save is announced with a download option. Files include diagrams opened from blocks.
- **Describe a system:** On an empty canvas or under **More**, write one component per line and indent what it hands work to, or paste Mermaid flowchart text. Name the drawing; Sruja guesses types from names. **Show types and connections** previews types (for flowcharts, **Show types**). For an outline, you can review each arrow’s interaction. Choose **Unspecified** if you have not decided, then **Draw it**.
- **Share or publish:** Use **Publish** when you own the team link; otherwise choose **Share**. Share asks who the link is for. **Anyone with the link** opens an encrypted copy; the key is in the link, so the server cannot read it. **My team** lets you choose a Workspace or named readers. Each publish makes a new version. The sheet copies a link, updates it after changes or stops it. A link lasts one year after it is made or updated.
- **Share with named Google accounts:** Sign in and choose **Share → My team → Only people I name**. Enter verified Google account emails, choose **Make the link**, confirm who gains access and copy the link to send yourself; Sruja sends no email. Access follows the account when the person first opens it. Remove them in **Link settings** to revoke access. This link is not listed in the Workspace directory.
- **Send private review notifications:** These are off by default. On an eligible team version review, the owner or publisher can choose Google Chat, Slack or both and notify a reviewer who has not decided. Only the version number and link are sent; access and the decision stay in Sruja. See [version review notifications](team-links.md#version-review).
- **Illustrate a diagram:** Choose **More → Illustrate** to make an [isometric SVG](#illustrate-a-diagram) of the diagram, a scenario or a stacked-retry finding.
- **Export a picture or Mermaid:** Choose **More → Export** for SVG, PNG or Mermaid. Set picture background, scale and legend; preview the result or copy Mermaid text.
- **Explain the colors:** Choose **Legend** in the status line. It is off until enabled and stays on during a presentation. It reflects the current drawing.
- **Embed a diagram:** For an example, open [the order saga in the player](https://app.sruja.ai/embed.html?example=order-saga) and choose **Embed this example**. For your diagram, choose **Embed player** from **Share** after making an anyone-with-the-link copy. Anyone with the page source can access that copy. The player follows link updates and stops when the link ends. Space plays or pauses; left and right arrows move between steps.
- **Link operational records:** Select a block and open **About** in the inspector to record Owner, Repository, Docs, API, Dashboard or Runbook. Empty fields store nothing, links open in a new tab and exports omit them. Turn on **Who owns this service?** under **Packs** to ask about missing owners.
- **Link a record in another tool:** Select a block, connection or nothing for the diagram, then choose **Add a link** under **Links** in the inspector. A scenario in **Flows** has the same section. HTTP and HTTPS addresses work, including internal links; Sruja shows the host and never opens or reads the address. Other uses of the same address are listed. **What this link touches** shows where it is used and what depends on those items. Links stay in your files and are left out of shared copies.
- **Link another team’s system:** Select a block and choose **Link to a published system** under **Another team’s system**, then choose from the Workspace directory. The block keeps its name and shows the team on its top edge. Open it from that mark or **Open system** in the inspector; the message gives a way back. On touch screens, use **Open system**. People without access see that it cannot be opened, not its name. **Change** and **Remove link** are in the same place.
- **Compare designs:** Choose **More → Compare designs**, select another diagram, then **Show on the diagram**. Duplicate the diagram in the Library before trying changes. Diagrams above or inside the open one are excluded because they are another level of the same design. Solid outlines are unique to this design, dashed outlines differ, and unchanged items dim.
- **Compare deployed files:** Choose **More → Compare with what is deployed…**, or use the **Deployed file** tab in **Import existing system** on an empty canvas (or **From deployed file** in **Describe a system**). Select a `docker-compose.yml`, Kubernetes manifest or `terraform show -json` file. Sruja reads it in the browser; nothing changes until you accept a difference. A dependency or address such as `CART_ADDR: cart:7070` creates an unspecified connection; select it to describe the interaction. Only a service name is taken from a setting, never its value. Secret, ConfigMap and env-file values are not read. Differences such as 3 instances versus 1 get an action to take that value. **Add all missing** only adds; accept renames and removals one at a time.
- **Get a weekly summary:** In a browser with Web Locks, choose **Library → Needs attention** and check **Show a weekly summary in this browser**. After seven days, the next Library visit shows local systems needing attention, once per reason per system. Systems with team links are excluded. The browser stores only the next due time; uncheck to stop.
- **Choose packs:** Open **Packs** from diagram settings or the block catalogue to add block types and review questions for a domain.

### Present and share a walkthrough

- **Send an example link:** `https://app.sruja.ai/?example=orders` opens the orders example; `?example=sruja` opens Sruja’s architecture. The [evaluation drawings](evaluation/SUMMARY.md) can be opened with `?example=` plus the filename from `examples/`. Examples open beside saved diagrams, never over them, then the parameter is removed so reload does not add another copy. Unknown names show a short message. To open a selected block, use [Charge API in the Payments platform example](https://app.sruja.ai/?example=payments-platform&d=pay-components&b=chargeApi); `d` is the diagram ID and `b` the block ID.
- **Start a talk from a link:** Add `&present=1` to an example or shared link before its `#`. It starts paused at the first step and does not fill the screen until the viewer chooses the button. Play starts the talk.
- **Record a flow:** Open **Flows → Record a scenario**, then click canvas blocks in the order they act. Hold Shift when a step happens at the same time as the previous one. Each click adds an editable step and line.
- **Show a failure:** Select a step and choose **What if something goes wrong from here?** Record the new steps, or start with **The call times out** or **The block it reaches is down**. The new scenario repeats the original steps up to that point.
- **Try a challenge:** Open **Library → Examples → Challenges**, change the diagram until every goal says Done, then read why it matters.
- **Present:** Choose the canvas play button or press `Ctrl/Cmd+Enter`. Click or → advances, ← returns, the marks jump to a step and Esc exits. **Play** or Space advances automatically; **Pause**, a hidden tab or manual navigation stops playback. F toggles camera follow. A switches between the focused step and whole architecture. Presentation hides messages and question counts, then restores the prior view and unread state.
- **Visit a nested diagram during a talk:** In **Flows**, a step with a marker can choose **Go into “…”**. The talk zooms in and returns on the next step, up to three levels deep. While recording, click a marker to record inside and use **Back up** to return. During playback, use Next, Back or the marker for the diagram you came from.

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

Open **Ask AI** in the web editor, or **More → Ask AI** on a smaller screen. Choose **Try sample draft** to explore without connecting an account or sending a request.

1. **Choose a path.** Personal users can copy a prompt to Claude or Codex, or connect OpenRouter and pay with their own credits. Workspace accounts see models enabled by the [service operator](../server/README.md#optional-hosted-architecture-assistant). If temporary hosted access is enabled, use sample data and complete the Cloudflare check.
2. **Ask and choose context.** Ask a question such as “What happens if the receipt worker fails?” or choose **Draft a diagram**. Add only the blocks or local diagrams needed, then inspect the preview. Documentation and schema URLs are optional; the assistant does not fetch them. Team-linked diagrams stay out of this picker. Use an [approved MCP connection](remote-mcp.md) for team context.
3. **Send or copy, then review.** For a connected model, choose **Send question** or **Generate proposal**. The provider receives readable text and the context you selected; hosted requests also pass through Sruja. Remove secrets first. Review assumptions with your team. Download a proposal or choose **Open in Sruja** to create a separate diagram; the original stays intact, and you publish the new drawing yourself when it is ready.

The [copy-and-paste path](#use-your-existing-claude-or-codex-session) explains how to use an existing Claude or Codex session. Minimize and reopen Ask AI to resume. Including the last question and answer in a follow-up is optional. **End chat** clears the conversation from the panel. Provider billing and retention policies still apply.

### Use your existing Claude or Codex session

Choose **Use Claude or Codex by copy and paste**. For a new system, start without diagram context. For an existing system, select relevant blocks and use **Compare with** to include one related local diagram. Sruja describes explicit links between visible blocks and diagrams, including blocks that stand in for a block in the other diagram; matching names alone do not establish a link.

**Include accepted decisions in scope** adds eligible decision statements. A selected scope includes decisions attached to selected blocks; a whole diagram can also include diagram-wide decisions. Check the preview for sensitive information or omitted details.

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
