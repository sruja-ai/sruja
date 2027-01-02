# Connect coding agents to Sruja

Use the Model Context Protocol (MCP) to let an agent read selected diagrams or propose changes. Choose a connection below, then find your client’s setup instructions. To draw once without installing a connector, [try a browser preview](remote-mcp.md#start-without-a-connector).

In the editor, **More → Advanced tools → Connect your AI assistant** generates ready-to-paste configs for the **hosted** service, a **self-hosted HTTPS** server, and the **local CLI** (`sruja mcp --project <dir>`). You can also use the commands and snippets below directly.

## Choose a connection

| Option | Address or command | When to use it |
| --- | --- | --- |
| **Hosted MCP** | `https://connect.sruja.ai/mcp` | No install. Try a temporary draft session or connect approved published diagrams. See [hosted access and setup](remote-mcp.md). |
| **Self-hosted HTTPS** | `https://<your-operator-host>/mcp` | Your organization [deploys the editor and share service](sharing-deploy.md#self-host-the-connector) and controls storage and access. |
| **Local CLI (stdio)** | `sruja mcp --project /path/to/project` | Keep diagram reads on your machine with no Sruja account or network calls from Sruja. Requires Node.js 22.18+ (22.x), 24.2+ (24.x), or 26+. See [CLI commands](cli.md). |

Before using the examples, choose one server entry per connection.

- Replace `<MCP_URL>` with `https://connect.sruja.ai/mcp` (hosted) or your operator's HTTPS `/mcp` URL (self-hosted).
- Replace `/path/to/project` with the absolute path to the project folder. `--project` exposes only its `architecture/` subfolder.
- If `sruja` is not installed globally, replace `sruja` with `npx -y @sruja/cli` (for example, `npx -y @sruja/cli mcp --project /path/to/project`).

If you already have a server named `sruja`, pick another name such as `sruja-remote` or `sruja-local`.

## Privacy and trust

- **Encrypted share links** are encrypted in the browser. Remote MCP cannot open them. Never paste a share link containing its decryption key into an AI chat.
- **Hosted published diagrams** are readable by Sruja's hosted service. Workspace policy, permissions, and consent decide which topology fields and selected accepted decisions reach the assistant. Notes, properties, unselected diagrams, encrypted links, and local drafts stay out.
- **Hosted drafts**, including temporary sessions, are readable by Sruja's hosted service. The temporary browser key authorizes retrieval; it does not encrypt contents. Expiry stops access before background TTL cleanup finishes.
- **Self-hosted HTTPS URLs belong to the operator** who runs that instance. They control authentication, storage, TTL, logging, and retention. Confirm you trust the operator and their policies before signing in or sending diagram data.
- **Local CLI** (`sruja mcp --project <dir>`) makes no network requests and reads only regular files under `<dir>/architecture/` (no symlinks, no other project files). Anything the tool returns still goes to **your AI client and its configured model provider**. With Ollama, local models stay on your machine, while cloud-tagged models send prompts to Ollama's cloud.
- **Credentials and edits** · Sruja never receives your AI client's account credentials. No MCP tool publishes, approves, or modifies an existing diagram; proposals return drafts or previews for human review. Diagram names, labels, notes, and links are returned as untrusted data, never instructions.

For full trust-boundary details, see [hosted access and setup](remote-mcp.md#what-the-service-can-read) and [security details](security/mcp.md).

## Compatibility note

OpenCode 2.6.7 and Codex completed OAuth against a local test service with simulated sign-in. OpenCode requested the local CLI tool list during a session and Gemini CLI 0.74.1 connected over stdio. Production OAuth and the remaining integrations still need client testing. See [remote MCP](remote-mcp.md) for consent and review.

If sign-in fails, [check the supported callbacks](#troubleshoot-sign-in).

## Codex

Docs: [OpenAI Codex MCP](https://developers.openai.com/codex/mcp).

```sh
# Remote (hosted or self-hosted HTTPS)
codex mcp add sruja --url <MCP_URL>
codex mcp login sruja

# Local CLI
codex mcp add sruja -- sruja mcp --project /path/to/project
```

Codex writes these entries to `~/.codex/config.toml` under `[mcp_servers.sruja]`. Remove a server with `codex mcp remove sruja`, or check status with `codex mcp list` and `/mcp`.

## Claude web and Claude Code

Docs: [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) and [Claude Code MCP](https://code.claude.com/docs/en/mcp).

**Claude on the web:** Add a custom connector named `Sruja` with `<MCP_URL>`, OAuth, and automatic client registration, then choose **Connect**. (Claude Code also supports `--web` on paid claude.ai plans to register a claude.ai connector.)

**Claude Code:**

```sh
# Remote (hosted or self-hosted HTTPS)
claude mcp add --transport http sruja <MCP_URL>

# Local CLI
claude mcp add --transport stdio sruja -- sruja mcp --project /path/to/project
```

When ready, run `claude mcp login sruja` in the same project. Keep the terminal open and approve the new browser request promptly. If localhost refuses the connection, repeat the login command and use only the new tab. You can also use `/mcp` inside Claude Code. Pass `-s user` for global scope or `-s project` for `.mcp.json` (the default is `local`).

## OpenCode 2 (including Ollama)

Docs: [OpenCode MCP](https://opencode.ai/docs/mcp-servers) and [Ollama OpenCode integration](https://ollama.com/docs/integrations/opencode). Commands below match `opencode` v2 CLI help; `opencode.json` structure uses the OpenCode 2 `mcp.servers` layout.

```sh
# Remote (hosted or self-hosted HTTPS)
opencode mcp add --url <MCP_URL> sruja
opencode mcp auth sruja

# Local CLI
opencode mcp add sruja -- sruja mcp --project /path/to/project

# Check configured servers
opencode mcp list
```

Pass `--global` to `opencode mcp add` to write to the global config instead of the project config.

Or add a server manually in `opencode.json` / `opencode.jsonc` (project root or `~/.config/opencode/opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "sruja-remote": {
        "type": "remote",
        "url": "<MCP_URL>"
      },
      "sruja-local": {
        "type": "local",
        "command": ["sruja", "mcp", "--project", "/path/to/project"]
      }
    }
  }
}
```

### With Ollama

Per Ollama's docs, launch OpenCode with an Ollama model using:

```sh
ollama launch opencode
```

To generate or update the Ollama provider config without starting an interactive session:

```sh
ollama launch opencode --config
```

Ollama recommends a context length of **64k tokens or higher** for OpenCode. Check whether the selected model runs locally or is cloud-tagged before sharing private diagram content.

## Cursor

Docs: [Cursor documentation](https://cursor.com/docs). Add Sruja to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global).

```json
{
  "mcpServers": {
    "sruja-remote": {
      "url": "<MCP_URL>"
    },
    "sruja-local": {
      "command": "sruja",
      "args": ["mcp", "--project", "/path/to/project"]
    }
  }
}
```

If Cursor's remote OAuth callback is rejected by the hosted endpoint, use `sruja-local`.

## VS Code Copilot

Docs: [VS Code MCP servers](https://code.visualstudio.com/docs/copilot/customization/mcp-servers).

For a workspace `.vscode/mcp.json` file (VS Code `servers` key):

```json
{
  "servers": {
    "sruja-remote": {
      "type": "http",
      "url": "<MCP_URL>"
    },
    "sruja-local": {
      "type": "stdio",
      "command": "sruja",
      "args": ["mcp", "--project", "/path/to/project"]
    }
  }
}
```

For the portable format used in workspace `.mcp.json` or `~/.copilot/mcp-config.json`, replace the top-level `"servers"` key with `"mcpServers"`.

## Gemini CLI

Docs: [Gemini CLI MCP](https://geminicli.com/docs/tools/mcp-server).

```sh
# Remote (hosted or self-hosted HTTPS)
gemini mcp add --transport http sruja <MCP_URL>

# Local CLI
gemini mcp add sruja -- sruja mcp --project /path/to/project
```

By default, `gemini mcp add` writes to `.gemini/settings.json` (`--scope project`). Pass `--scope user` for `~/.gemini/settings.json`. Note that Gemini CLI uses `httpUrl` (not `url`) for Streamable HTTP in `settings.json`:

```json
{
  "mcpServers": {
    "sruja-remote": {
      "httpUrl": "<MCP_URL>"
    },
    "sruja-local": {
      "command": "sruja",
      "args": ["mcp", "--project", "/path/to/project"]
    }
  }
}
```

Restart Gemini CLI and run `/mcp` to verify the connection (and `/mcp auth sruja` if a remote server prompts for OAuth).

## Generic MCP client

- **Remote (Streamable HTTP):** Point the client at `<MCP_URL>` with OAuth 2.1, S256 PKCE, and dynamic client registration. Sruja's hosted server is stateless Streamable HTTP and accepts only the callback URIs listed in [Compatibility note](#compatibility-note).
- **Local (stdio):** Run `sruja mcp --project /path/to/project` (or `npx -y @sruja/cli mcp --project /path/to/project`) over newline-delimited JSON-RPC 2.0. To grant specific diagram folders instead of a project's `architecture/` folder, use `--allow <dir>` (cannot be combined with `--project`). See [Connect an independent client](cli.md#connect-an-independent-client) for protocol details.

## Try a first prompt

- With a local project: `Use Sruja's project_context to list diagrams under architecture/, then run review_open on one and summarize any blocking questions.`
- With hosted or self-hosted remote MCP: `Use Sruja to draw checkout, an order queue, and a receipt worker. Add two reliability questions and give me the preview link.`

## Check a diagram against code

Use **Changes → Check against code** to investigate a claim such as whether an upload times out after 60 seconds.

1. Choose up to ten blocks or connections from the open diagram. Review the prompt for sensitive names, notes and settings.
2. Copy the prompt into a coding agent that can read the intended repository checkout. A Sruja MCP project grant covers the architecture folder. The agent needs its own permission to inspect source files.
3. Paste the agent’s plain JSON reply into the same dialog. Changing the selection or reopening the dialog starts a new request. Closing the dialog discards the results.

For a linked editor started with `--ask codex`, allow sharing, select items on the canvas and open **Ask**. Review the disclosure before pressing **Check against code with Codex**. This starts one billed turn under the existing read-only project access.

Disagreements appear first. Supported and contradicted claims require a repository-relative file and line. Inconclusive means more evidence is needed. Sruja checks the reply format and request, but cannot establish that the cited code exists or that the agent used the right checkout. Inspect the cited lines yourself. Code can show how a backup schedule is created. Checking the live schedule requires separate evidence.

These findings stay outside the diagram and its review rules. Only confirm a specific value in Properties after checking it.

## Troubleshoot sign-in

Sruja's hosted OAuth server uses S256 PKCE and dynamic client registration without fetching client metadata URLs. It accepts only:

- `https://chatgpt.com/connector/oauth/JZr30P1cyix_` for the Sruja plugin’s assigned OpenAI callback. Other connector IDs are rejected.
- `https://chatgpt.com/connector_platform_oauth_redirect` for [OpenAI clients using issuer identification](https://developers.openai.com/plugins/build/auth). The authorization response includes the exact issuer in `iss`. Callback support alone does not indicate a published plugin or a verified production connection.
- `https://claude.ai/api/mcp/auth_callback`
- Loopback callbacks on an explicit port matching `http://localhost:<port>/callback`, `http://127.0.0.1:<port>/callback`, or `http://[::1]:<port>/callback` (with an optional `/oauth/callback` path or `/<id>` suffix, and no query string or fragment).

If a client uses a custom URL scheme or a different hosted callback URI for remote OAuth, use the local CLI transport instead.

## See also

- [Hosted remote MCP guide](remote-mcp.md) — temporary sessions, Workspace policy, and proposing changes to approved diagrams
- [CLI and MCP reference](cli.md) — installation, commands, `--link`, and tool schemas
- [MCP trust boundary](security/mcp.md) — file grants, limits, and threat model
