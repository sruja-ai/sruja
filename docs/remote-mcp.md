# Connect Codex or Claude Code to a published diagram

Start at [MCP connections](https://app.sruja.ai/?mcp=1). Copy the command for your tool.
You need a published team link that you own. If your diagram lives only on your computer,
use [the local MCP server](cli.md#mcp-server) to keep it there.

## Set up the tool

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

## Choose what to share

1. Only approve a request you started. Check the callback address in the browser. A local callback
   alone cannot prove which program made the request.
2. Sign in to Sruja as the owner, pick the published link, then select one diagram. Check the
   version, name and counts. Choose **Deny** to leave without granting access.
3. Choose **Allow read access**. This replaces your previous connection. Return to the tool and
   ask “Use Sruja's read_diagram to list what connects to the orders database.”

The tool receives the diagram name, block IDs, names and types, and connection IDs, endpoints
and labels. Treat those fields as visible to the tool and its model provider. Notes, properties,
other diagrams, encrypted links and local drafts stay out. There are no write tools. Review the
answer against the diagram, especially if someone else contributed labels or names.

[Disconnect](https://app.sruja.ai/?mcp=1) to end access. Data the tool has already seen may remain
in its history. Access expires after at most one hour, or earlier when the underlying sign-in window
or link expires, sharing permissions or ownership change, the link stops, or a new version is published.
There is no automatic renewal. Reconnect from the tool to choose a version again.

## How the hosted service enforces access

The share service uses [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)
and stateless Streamable HTTP. A public client registers a single exact callback. The service
accepts loopback callbacks on explicit ports and the hosted Claude callback. It never fetches
a client metadata URL. Code exchange requires S256 PKCE, the registered client and callback,
and the exact resource URL. Only the diagram:read scope is available.

The owner approves through a separate Firebase-authenticated page. Each account has one document
under `mcp/grants/waiting`, isolated from notices. The existing Firestore collection group TTL on
`waiting.expiresAt` removes expired records asynchronously. Authorization checks timestamps even
before cleanup. A pending record holds a code digest for up to 60 seconds. A transaction replaces
the code digest with a token digest and drops the callback and challenge. Neither record holds a
diagram body. Every read checks the approved owner, link creation time, version, sharing revision,
ownership generation and expiry against the current link.

The deployment uses `SHARE_SERVICE_URL` as the HTTPS issuer via `MCP_ORIGIN`. The consent origin
is fixed to `https://app.sruja.ai`. Omit `MCP_ORIGIN` to disable the hosted routes. Keep the
[Firestore TTL policies](sharing-deploy.md) enabled. This deployment is separate from local stdio MCP.
