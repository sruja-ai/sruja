# Draw in Sruja from Claude or Codex

Connect to [Sruja’s hosted MCP service](https://app.sruja.ai/?mcp=1) without installing Sruja. Use a **temporary session** to try a new design without an email address. Sign in for longer-lived private drafts or to work from an approved diagram. Your AI client controls which source files it can inspect.

## Start without a connector

For a first sketch, [open the draft preview](https://app.sruja.ai/?mcp=1#try), copy the prompt into Claude or Codex and paste the JSON response back. The preview runs in your browser. No Sruja login or hosted draft storage is needed. Connect MCP if you want the assistant to return a private preview link or read a diagram you approve.

For team review, inspect the sources and suggested checks, then choose **Download JSON**. Save the new file in a folder such as `architecture/orders/proposals/` and request review through your usual process. The file contains your selected checks and any references. It stays usable after a session expires. Downloading does not change the browser library or send the proposal to your team.

The assistant can include a sanitized `source` on blocks and connections, and existing `docsUrl` and `schemaUrl` references on blocks. Use HTTPS URLs without credentials, query strings or fragments. Sruja stores the links without fetching their targets. Check them before sharing.

## What the service can read

- **Encrypted share links** are encrypted in the browser. The hosted connector cannot open them. Never paste a link containing its decryption key into an AI chat.
- **Published team diagrams** are readable by the Sruja service. An owner can grant the assistant the limited fields below for one version of one diagram.
- **Hosted drafts**, including temporary ones, are readable by the service. The browser key authorizes retrieval of temporary drafts. It does not encrypt their contents. Expiry stops access before storage cleanup finishes.
- **Local preview** builds the drawing in the browser. Any information you give Claude or Codex is still visible to that provider. A downloaded JSON file is readable by anyone with access to it.

## Set up the tool

For [Claude on the web](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), add a custom connector named Sruja with the remote address below. Use OAuth and automatic client registration. Choose Connect to open Sruja in the browser.

```text
https://sruja-share-ksharmhuhq-el.a.run.app/mcp
```

For [Codex](https://developers.openai.com/codex/mcp), run the following in a terminal.
If the first command already opens the browser, finish there. Use the second command to reconnect.

```sh
codex mcp add sruja --url https://sruja-share-ksharmhuhq-el.a.run.app/mcp
codex mcp login sruja
```

For [Claude Code](https://code.claude.com/docs/en/mcp), add the server and then
run `/mcp` in Claude Code. Choose Sruja and authenticate.

```sh
claude mcp add --transport http sruja https://sruja-share-ksharmhuhq-el.a.run.app/mcp
```

If you already use `sruja` for a local connection, choose another name such as `sruja-remote`
in these commands. Your tool handles its own model and billing. Sruja never receives the tool's
account credentials.

## Draw without a Sruja account

1. Start the connection in the AI client. Only continue if you started the request and recognize the callback. Under **Temporary session**, choose **Verify with Cloudflare**, then **Start a temporary session**. The option requires a configured human check and a client requesting draft access.
2. Ask the assistant to “Use Sruja to draw checkout, an order queue and a receipt worker. Add two reliability questions and give me the preview link.”
3. Open the returned link in the same browser profile that completed the check. Choose **Open in Sruja** to keep an editable copy in the local library. Review it before sharing. A different browser, private window or embedded viewer may not have the temporary key. Reopen the link in the original browser in that case.

The temporary session allows **three new drafts in 15 minutes**. It cannot read team diagrams or publish. No key needs to be pasted. The AI client holds the OAuth token. A separate random key in this browser’s local storage opens the previews. URLs contain only a draft ID. Use sample data. Sruja processes and temporarily stores the draft, and the AI client may retain the conversation.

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

Choose **Create private drafts** to enable `draw_diagram`. Leave the link selector empty to give the tool no read access. Each draft opens for the same signed-in owner for 24 hours. The limit is 20 drafts per account per UTC hour. Disconnecting stops new requests. Existing draft links remain available until they expire. Open a copy to edit, then choose the audience and request human review in Sruja. No tool publishes, approves or changes an existing diagram.

### Include one published diagram

1. Only approve a request you started. Check the callback address in the browser. A local callback
   alone cannot prove which program made the request.
2. Sign in to Sruja as the owner, pick the published link, then select one diagram. Check the
   version, name and counts. Optionally select up to 20 accepted decisions. Review every word of the statements before sharing. Choose **Deny** to leave without granting access.
3. Choose **Allow read access**. This replaces your previous connection. Return to the tool and
   ask “Use Sruja's read_diagram to list what connects to the orders database.”

The tool receives the diagram name, block IDs, names and types, and connection IDs, endpoints
and labels. When you select decisions the assistant also gets each selected target ID and statement. Decision metadata, ADR fields and superseded decisions stay out. Treat those fields as visible to the tool and its model provider. Notes, properties,
other diagrams, encrypted links and local drafts stay out. Reading a published version does not grant draft creation. Review the
answer against the diagram, especially if someone else contributed labels or names.

[Disconnect](https://app.sruja.ai/?mcp=1) to end access. Data the tool has already seen may remain
in its history. Access expires after at most one hour, or earlier when the underlying sign-in window
or link expires, sharing permissions or ownership change, the link stops, or a new version is published.
There is no automatic renewal. Reconnect from the tool to choose a version again.

### Propose a change to the selected version

Select **Create private drafts** as well as the published diagram. Approve reading and drafts, then try this request in your assistant.

> Read the selected checkout diagram. Check how the repository sends receipts, cite the relevant files and flag conflicts with any shared decisions. Propose moving delivery to a queue using propose_change. Include unresolved risks and send me the review link. Leave the published diagram untouched.

1. `read_diagram` returns the selected graph. Pass `focusBlock` to limit the graph to two connections in either direction. Arrow direction alone does not establish runtime dependencies. All selected decisions remain visible. Missing decision data means unknown. The tool cannot search other systems.
2. A connection with both permissions also gets a version and opaque `baseRevision`. Copy that value into `propose_change`. A new grant requires a fresh read. Add blocks or connections with new IDs and remove connections by existing ID. The assistant cannot remove blocks, edit policies or approve its own work. Include only sanitized sources. The browser adds them to a visible proposal note in the saved copy.
3. In Sruja, inspect the original version number and choose which edits to keep. The preview recalculates blocking questions for the selection. Keep required endpoints together. The owner’s browser retrieves the original selected diagram, including its private fields. The AI client never receives that full model. Review all contents before sharing the resulting standalone copy.
4. Download JSON for a repository review or open as a separate system and request [team version review](team-links.md#version-review) through the existing sharing workflow. No published version is modified. Republishing, changing permissions or transferring ownership invalidates the proposal. Sruja checks again before saving. A new proposal uses the same quota and 24-hour limit as a private draft.

For a bundled system whose diagram cannot be opened independently, use the [local workflow](architecture-proposals.md) to retain cross-diagram context.

## How the hosted service enforces access

The share service uses [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)
and stateless Streamable HTTP. A public client registers a single exact callback. The service
accepts loopback callbacks on explicit ports and the hosted Claude callback. It never fetches
a client metadata URL. Code exchange requires S256 PKCE, the registered client and callback,
and the exact resource URL. The supported scopes are `diagram:read` and `draft:create`. The returned access token is limited to the capabilities selected at consent. Existing read-only grants remain read-only.

Temporary sessions require server-side Turnstile verification with the editor hostname and `mcp_temporary` action. The registration, authorization and tool endpoints have per-address limits. A failed limiter refuses MCP requests. Draft saves check the current grant and quota in a transaction and deduplicate repeated identical calls. Requests with draft access are capped at 192 KiB. Other OAuth and read requests are capped at 16 KiB. Temporary drafts and signed-in drafts live in `mcp/drafts/waiting`. The service checks access deadlines on each retrieval. TTL cleanup is asynchronous. Never rely on application limits alone for volumetric traffic protection.

Signed-in owners approve through a Firebase-authenticated page. Each account has one document
under `mcp/grants/waiting`, isolated from notices. The existing Firestore collection group TTL on
`waiting.expiresAt` removes expired records asynchronously. Authorization checks timestamps even
before cleanup. A pending record holds a code digest for up to 60 seconds. A transaction replaces
the code digest with a token digest and drops the callback and challenge. Neither record holds a
diagram body. Every read checks the approved owner, link creation time, version, sharing revision,
ownership generation and expiry against the current link.

The deployment uses `SHARE_SERVICE_URL` as the HTTPS issuer via `MCP_ORIGIN`. The consent origin
is fixed to `https://app.sruja.ai`. Omit `MCP_ORIGIN` to disable the hosted routes. Keep the
[Firestore TTL policies](sharing-deploy.md) enabled. This deployment is separate from local stdio MCP.
