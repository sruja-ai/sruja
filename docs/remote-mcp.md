# Draw in Sruja from Claude or Codex

Connect to [Sruja’s hosted MCP service](https://app.sruja.ai/?mcp=1) without installing Sruja. Use a **temporary session** to try a new design without an email address. Sign in for longer-lived private drafts or to work from an approved diagram. Your AI client controls which source files it can inspect. For setup snippets covering OpenCode 2, Ollama, Cursor, VS Code Copilot, Gemini CLI, self-hosted HTTPS servers, and the local CLI, see [Connect coding agents to Sruja](coding-agents.md).

For help with the connector, email [support@sruja.ai](mailto:support@sruja.ai). Leave out private diagrams, tokens and share links.

## Start without a connector

For a first sketch, [open the draft preview](https://app.sruja.ai/?mcp=1#try), copy the prompt into Claude or Codex and paste the JSON response back. The preview runs in your browser. No Sruja login or hosted draft storage is needed. Connect MCP if you want the assistant to return a private preview link or read a diagram you approve.

To work from the editor with an existing AI session, [copy a scoped prompt and paste the proposal back](guide.md#use-your-existing-claude-or-codex-session).

For team review, inspect the sources and suggested checks, then choose **Download JSON** and **Download review notes** for the companion Markdown checklist. Save the new file in a folder such as `architecture/orders/proposals/` and request review through your usual process. The file contains your selected checks and any references. It stays usable after a session expires. Downloading does not change the browser library or send the proposal to your team.

The assistant can include a sanitized `source` on blocks and connections, and existing `docsUrl` and `schemaUrl` references on blocks. Use HTTPS URLs without credentials, query strings or fragments. Sruja stores the links without fetching their targets. Check them before sharing.

## What the service can read

- **Encrypted share links** are encrypted in the browser. The hosted connector cannot open them. Never paste a link containing its decryption key into an AI chat. To share a small excerpt, [preview selected fields in the browser](private-context.md).
- **Published team diagrams** are readable by the Sruja service. Workspace policy, current permissions and individual consent determine which fields reach the assistant.
- **Hosted drafts**, including temporary ones, are readable by the service. The browser key authorizes retrieval of temporary drafts. It does not encrypt their contents. Expiry stops access before storage cleanup finishes.
- **Local preview** builds the drawing in the browser. Any information you give Claude or Codex is still visible to that provider. A downloaded JSON file is readable by anyone with access to it.

### Session limits

| Choice | What you can do | Limit |
| --- | --- | --- |
| Temporary session, when enabled | Create drafts without signing in. Team diagrams stay private. | Three drafts in 15 minutes. |
| Private drafts | Open a draft as its signed-in owner. | 20 per account per UTC hour. Each lasts 24 hours. |
| Selected team diagrams | Read only the versions and fields you approve. | At most one hour. A permission change can end access earlier. |

## Set up the tool

For [Claude on the web](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), add a custom connector named Sruja with the remote address below. Use OAuth and automatic client registration. Choose Connect to open Sruja in the browser.

```text
https://connect.sruja.ai/mcp
```

For [Codex](https://developers.openai.com/codex/mcp), run the following in a terminal.
If the first command already opens the browser, finish there. Use the second command to reconnect.

```sh
codex mcp add sruja --url https://connect.sruja.ai/mcp
codex mcp login sruja
```

For [Claude Code](https://code.claude.com/docs/en/mcp), add the server once in your project.

```sh
claude mcp add --transport http sruja https://connect.sruja.ai/mcp
```

When you have your browser ready, run `claude mcp login sruja` in the same project, or choose Sruja in `/mcp`. Keep the terminal open. Approve only the newest request. For an account-free session, follow the temporary session steps below.

If you see **localhost refused the connection** or the terminal times out, close the old approval tab. Run `claude mcp login sruja` or `codex mcp login sruja` again. The client opens the callback port briefly. No separate launcher or development server is required. Never paste the callback URL into chat. A temporary session is connected only after the tool exchanges the code. Failed handoffs clear automatically when you return to Sruja after the one-minute exchange window.

If you already use `sruja` for a local connection, choose another name such as `sruja-remote`
in these commands. Your tool handles its own model and billing. Sruja never receives the tool's
account credentials.

## Draw without a Sruja account

1. Start the connection in the AI client. Only continue if you started the request and recognize the callback. Under **Try it with samples**, choose **Allow and try with samples** and complete the Cloudflare check. The connection then starts by itself. The option requires a configured human check. To draw, the client must request draft access.
2. Ask the assistant to “Use Sruja to draw checkout, an order queue and a receipt worker. Add two reliability questions and give me the preview link.”
3. Open the returned link in the same browser profile that completed the check. Choose **Open in Sruja** to keep an editable copy in the local library. Review it before sharing. A different browser, private window or embedded viewer may not have the temporary key. Reopen the link in the original browser in that case.

The same session can read two samples, **Checkout** (Orders writes to Store) and **Shipping** (Dispatch writes to Shipments), so you can ask questions across them. Checkout is primary, and proposed changes go to a separate copy of it. The session allows only what your client requested: one that asks only to read gets no drafts, and one that asks only for drafts gets no samples. To change permissions, reconnect with a client that requests different ones.

The temporary session allows **three new drafts in 15 minutes** when enabled, including proposals. It cannot read team diagrams or publish. No key needs to be pasted. The AI client holds the OAuth token. A separate random key in this browser’s local storage opens the previews. URLs contain only a draft ID. Use sample data. Sruja processes and temporarily stores the draft, and the AI client may retain the conversation.

Choose **End session** in [MCP connections](https://app.sruja.ai/?mcp=1) to disable the token and preview links early. Expiry also ends access. Copies you chose to keep remain in the browser. A [local example](https://app.sruja.ai/?mcp=1#try) works without a connected client. Where WebMCP is available, you can invite a browser agent to send one preview without reading your library.

## Review suggestions that fit the design

Ask the assistant to include a few specific checks when useful. For example, for a queue feeding a worker, it can include this field in the draft.

```json
{ "checks": [{
  "blockType": "job",
  "incoming": "takes",
  "question": "Could a retry send two receipts?",
  "why": "The worker could stop after sending the email but before acknowledging the event.",
  "suggestion": "Replay the same order twice and count the emails."
}] }
```

The preview shows matching blocks. Uncheck questions you do not want before opening the draft. Sruja keeps up to three matching suggestions as advisory rules in the new diagram. They apply to all blocks of the given type with matching incoming or outgoing interactions, including new blocks. They stop appearing when the match disappears. They cannot change team policies, switch off other rules or block CI. General questions in the canvas note stay visible until edited.

## Use an account

Choose **Create private drafts** to enable `draw_diagram`. Leave the link selector empty to give the tool no read access. Each draft opens for the same signed-in owner for 24 hours. The limit is 20 drafts per account per UTC hour. Disconnecting stops new requests. Drafts made with team context also require continued access to the selected versions. Open a copy to edit, then choose the audience and request human review in Sruja. No tool publishes, approves or changes an existing diagram.

### Who controls access?

Personal links with a named audience allow only the owner to connect. For Workspace links, [a provisioned administrator](sharing-deploy.md#workspace-connector-policy) sets policy in **MCP connections**. The default is **Off**, including for owners. A folder or department name does not create an independent policy.

| Workspace setting | Who can select a diagram | What a reader can share |
| --- | --- | --- |
| Off (default) | Nobody, including the owner | Nothing |
| Owners | Link owner only | Nothing as a reader |
| Delegated | Owner and existing readers of the listed versions the owner enables | Diagram structure only |
| Readers | Owner and existing readers of listed diagrams | Structure and individually selected accepted decisions, if enabled |

An invitation alone does not grant access. Unlisted diagrams remain owner-only when access is enabled. Admins control proposals and sharing accepted decisions separately.

Changing the policy cancels current team grants and owner delegations. Unlisting ends reader grants. Republishing requires fresh consent.

These controls apply to hosted MCP. They cannot recall text sent to an assistant, enforce restrictions on exported files or prevent someone from pasting content into other tools.

### Include published diagrams

1. Only approve a request you started. Check the callback address in the browser. A local callback
   alone cannot prove which program made the request.
2. Sign in and select a published diagram. Under **More options**, you can add up to five related diagrams. Check the
   name and counts. Optionally select up to 20 accepted decisions across the selection. Review every word of the statements before sharing. Choose **Deny** to leave without granting access.
3. Choose **Allow read access**. This replaces your previous connection. Return to the tool and
   ask “Use Sruja's read_diagram to list what connects to the orders database.”

The tool receives the diagram name, block IDs, names and types, and connection IDs, endpoints
and labels. When you select decisions the assistant also gets each selected target ID and statement. Decision metadata, ADR fields and superseded decisions stay out. Treat those fields as visible to the tool and its model provider. Notes, properties,
unselected diagrams, encrypted links and local drafts stay out. Reading a published version does not grant draft creation. Review the
answer against the diagram, especially if someone else contributed labels or names.

[Disconnect](https://app.sruja.ai/?mcp=1) to end access. Data the tool has already seen may remain
in its history. Access expires after at most one hour, or earlier when the underlying sign-in window
or link expires, sharing permissions or ownership change, the link stops, or a new version is published.
There is no automatic renewal. Reconnect from the tool to choose a version again.

If your assistant says it can only create drafts, the connection has no diagram selected. Reconnect Sruja in
your assistant and select a published diagram before approving, or choose **Allow and try with samples**.

### Trace dependencies across systems

With multiple diagrams, ask the assistant to call `architecture_context` to list the selection. Use `query` to find blocks, or `diagram` with an alias such as `d0` for the primary diagram. Add `focusBlock` to trace up to four hops in either direction. Follow `nextOffset` for additional results. Explicit stand-ins and linked block targets can connect diagrams. Navigation links alone do not establish a dependency. Missing links are unknown.

> Trace receipt delivery from Orders into Messaging. Compare the paths with the authorized repository. Cite the code and selected decisions separately. Flag any gaps for the team to resolve.

### Propose a change to the selected version

Select **Create private drafts** as well as the published diagram. Approve reading and drafts, then try this request in your assistant.

> Read the selected checkout diagram. Check how the repository sends receipts, cite the relevant files and flag conflicts with any shared decisions. Propose moving delivery to a queue using propose_change. Include unresolved risks and send me the review link. Leave the published diagram untouched.

1. `read_diagram` returns the selected graph. Pass `focusBlock` to limit the graph to two connections in either direction. Arrow direction alone does not establish runtime dependencies. All selected decisions remain visible. Missing decision data means unknown. Use architecture_context for the other selected diagrams. Only the primary diagram is a change target.
2. A connection with both permissions also gets a version and opaque `baseRevision`. Copy that value into `propose_change`. A new grant requires a fresh read. Add blocks or connections with new IDs and remove connections by existing ID. The assistant cannot remove blocks, edit policies or approve its own work. Include only sanitized sources. The browser adds them to a visible proposal note in the saved copy.
3. In Sruja, inspect the original version number and choose which edits to keep. The preview recalculates blocking questions for the selection. Keep required endpoints together. The signed-in reviewer’s browser retrieves the original selected diagram, including its private fields. The AI client never receives that full model. Review all contents before sharing the resulting standalone copy.
4. Download JSON for a repository review or open as a separate system and request [team version review](team-links.md#version-review) through the existing sharing workflow. No published version is modified. Republishing, changing permissions or transferring ownership invalidates the proposal. Sruja checks again before saving. A new proposal uses the same quota and 24-hour limit as a private draft.

For a bundled system whose diagram cannot be opened independently, use the [local workflow](architecture-proposals.md) to retain cross-diagram context.

## How the hosted service enforces access

The share service uses [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)
and stateless Streamable HTTP. A public client registers one exact callback or a matching localhost and 127.0.0.1 pair with identical port and path. The code binds to the selected callback. The service
accepts only the [listed callbacks for local clients, Claude and ChatGPT](coding-agents.md#troubleshoot-sign-in). It never fetches
a client metadata URL. Code exchange requires S256 PKCE, the registered client and callback,
and the exact resource URL. The supported scopes are `diagram:read` and `draft:create`. The returned access token is limited to the capabilities selected at consent. Existing read-only grants remain read-only.

Temporary sessions require server-side Turnstile verification with the editor hostname and `mcp_temporary` action. Requests from a connected client, including setup and tool discovery, are limited to 20 a minute for each account or temporary session, because hosted AI apps send requests for many people from the same addresses. Consent, temporary session and disconnect requests are limited per browser address. If the limiter is unavailable, those requests are refused. Discovery, registration, the consent redirect and the single-use code exchange have no application limit. Draft saves check the current grant and quota in a transaction and deduplicate repeated identical calls. Requests with draft access are capped at 192 KiB. Other OAuth and read requests are capped at 16 KiB. Temporary drafts and signed-in drafts live in `mcp/drafts/waiting`. The service checks access deadlines on each retrieval. TTL cleanup is asynchronous. Never rely on application limits alone for volumetric traffic protection.

Signed-in users approve through a Firebase-authenticated page. Each account has one document
under `mcp/grants/waiting`, isolated from notices. The existing Firestore collection group TTL on
`waiting.expiresAt` removes expired records asynchronously. Authorization checks timestamps even
before cleanup. A pending record holds a code digest for up to 60 seconds. A transaction replaces
the code digest with a token digest and drops the callback and challenge. Neither record holds a
diagram body. Every read checks the approved account, applicable policy and delegation, link creation time, version, sharing revision,
ownership generation and expiry against the current link.

The deployment uses the `MCP_ORIGIN` repository variable as the HTTPS issuer, or `SHARE_SERVICE_URL` when it is not set. Sruja's own is `https://connect.sruja.ai`, where [Firebase Hosting forwards the connector paths](sharing-deploy.md#give-the-connector-its-own-address) to the share service. The consent origin
defaults to `https://app.sruja.ai`. [Self-hosted deployments](sharing-deploy.md#self-host-the-connector) set `APP_ORIGIN` to their own allowed HTTPS editor origin. To disable the hosted routes, remove `MCP_ORIGIN` from the running service's environment. Deleting only the repository variable falls back to `SHARE_SERVICE_URL`. Keep the
[Firestore TTL policies](sharing-deploy.md) enabled. This deployment is separate from local stdio MCP.
