# The Sruja plugin for coding agents

Ask the agent to “Map this project in Sruja”. It reads the project, writes a diagram under `architecture/` and runs the bundled command-line review. Check the proposed changes in your repository before accepting them.

For a one-off review of an existing diagram, you can [connect an agent over MCP](coding-agents.md) instead.

### Choose an installation

- **Claude Code or Codex**. Use the local marketplace from a Sruja checkout or a build your team hosts.
- **Gemini CLI**. [Install the extension](#install-in-gemini-cli) from its repository or link a local build.

Build with Bun. The plugin runs on Node.js 26 or later. Run these commands at the root of the Sruja repository.

```sh
bun install --frozen-lockfile
bun run build:plugins
```

This writes the Claude Code and Codex plugins (and their marketplaces) plus the
Gemini CLI extension to `dist-plugins/`.

## Who needs it

People who draw, review and change architecture together with an agent. If you
only read diagrams, you do not need the plugin: open app.sruja.ai, choose
**Import existing system**, then **Sruja file**, and open
`architecture/system.json`.

## What it installs

- A skill named `sruja` that tells the agent the steps: read
  `architecture/context.md` first, check recorded context before changing code in
  a mapped part (and stop to ask if a change would contradict an accepted
  decision), map the project into `architecture/system.json`, record where each
  fact came from, review, and report what needs a decision. Keep one home for
  decisions: the agent offers to move decisions from `architecture/context.md`
  into the diagram only with explicit human confirmation.
- The bundled Sruja command-line tool, which the agent runs from your project
  folder.

Sruja itself sends nothing anywhere: no account, no network calls. The diagram
is a plain JSON file in your repository.

### Why the Codex plugin has no MCP server

Claude Code replaces `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PROJECT_DIR}` in a
plugin's `.mcp.json` args, and Gemini CLI replaces `${extensionPath}`, `${/}`
and `${workspacePath}` in `gemini-extension.json`, so a server there can be
pointed at your project. Codex never tells a plugin server which project it is
in, so a Codex MCP server could not find your `architecture/` folder. The Codex
plugin therefore ships no MCP server. The skill and its script do the work in
all three clients.

In Claude Code and Gemini CLI you can also ask the agent to open your diagram in the Sruja editor and suggest
changes there. For Codex this needs one command:
[let the agent open the editor](cli.md#let-the-agent-open-the-editor).

## Install in Claude Code

In the project you want to map, run:

```sh
claude plugin marketplace add /path/to/sruja/dist-plugins
claude plugin install sruja@sruja --scope project
```

`--scope project` turns the plugin on in this repository, through the shared
`.claude/settings.json`. Use
`claude plugin install sruja@sruja --scope user` to turn it on in every
repository you open. Check what is installed with `claude plugin list`.

## Install in Codex

```sh
codex plugin marketplace add /path/to/sruja/dist-plugins
codex plugin add sruja@sruja
```

Check with `codex plugin list`.

## Install in Gemini CLI

Install from the extension repository.

```sh
gemini extensions install https://github.com/sruja-ai/sruja-gemini-extension
```

Or validate and link a local build from `dist-plugins/gemini/sruja`:

```sh
gemini extensions validate /path/to/sruja/dist-plugins/gemini/sruja
gemini extensions link /path/to/sruja/dist-plugins/gemini/sruja
```

Check with `gemini extensions list`. The published repository carries the
`gemini-cli-extension` GitHub topic for indexing in the
[Gemini CLI Extensions Gallery](https://geminicli.com/extensions).

## Turn it on for a team (Claude Code)

Put the contents of `dist-plugins/` in a repository your team can read. Then add
the marketplace and the plugin to `.claude/settings.json` in the team's
repositories:

```json
{
  "extraKnownMarketplaces": {
    "sruja": {
      "source": {
        "source": "github",
        "repo": "your-org/sruja-plugins"
      }
    }
  },
  "enabledPlugins": {
    "sruja@sruja": true
  }
}
```

Each person still runs `claude plugin install sruja@sruja --scope project` once,
in their own checkout.

## A first request to try

Open your project in Claude Code, Codex or Gemini CLI and ask:

> Map this project in Sruja.

The agent reads `architecture/context.md` first and offers to create it if the
file is missing. It reads the code, writes `architecture/system.json`, runs the
review, and reports what needs a decision. Answer only what you know; the agent
does not guess for you.

To check a design change, ask the agent to compare the changed design with the
diagram. It compares the file with the one on your
main branch and reports what the change adds.

## Update

Update the marketplace, then the plugin:

```sh
claude plugin marketplace update sruja
claude plugin update sruja@sruja
```

Claude Code applies the update after a restart. Codex has no plugin update
command: refresh a Git marketplace with `codex plugin marketplace upgrade`, then
reinstall with `codex plugin remove sruja@sruja` followed by
`codex plugin add sruja@sruja`.

```sh
gemini extensions update sruja
```

## Remove

```sh
claude plugin uninstall sruja@sruja --scope project
claude plugin marketplace remove sruja
```

```sh
codex plugin remove sruja@sruja
codex plugin marketplace remove sruja
```

```sh
gemini extensions uninstall sruja
```

Removing the plugin leaves the `architecture/` folder in your project untouched.

## What stays private

- Sruja sends nothing anywhere. The review runs on your machine, and the diagram
  stays a file in your repository until you choose to share it.
- Your agent's provider sees what your agent reads. The code it opens, the
  context file and the diagram pass through your agent client and its model
  provider, under that provider's terms. That is true with or without this
  plugin.
- `architecture/context.md` can list folders the agent must not read. This is an
  instruction, not a lock. To block access, use the permission settings of your
  agent.
