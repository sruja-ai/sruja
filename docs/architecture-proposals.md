# Draft an architecture proposal with Codex or Claude Code

Use the coding agent to inspect permitted source files and Sruja to explain the systems around them. Keep the result in the team's repository so people can review it without the chat.

## Connect a project

Build this checkout once with Node 26 or later.

```sh
npm ci
npm run build:cli
```

In the project you want to design, set the absolute path to that build. Run the command for your client.

```sh
CLI=/absolute/path/to/sruja/dist-cli/sruja.js
codex mcp add sruja-drafts -- node "$CLI" mcp --project "$PWD"
# Or, in Claude Code
claude mcp add --scope local sruja-drafts -- node "$CLI" mcp --project "$PWD"
```

Start a new session. Codex registers this server across projects with access to this one project's architecture folder. Remove it with `codex mcp remove sruja-drafts` when finished. Claude's local registration applies in this project. Remove it with `claude mcp remove sruja-drafts -s local`.

## Try a new system

> Design an order receipt service. Use Sruja to check for existing messaging and notification systems first. Inspect the checkout code if available. Show what we could reuse, what you inferred and which choices still need a person. Save a new draft in architecture/orders/proposals/receipts.json and open it in Sruja for review. Don't publish it.

1. Start with `project_context`. It finds local diagrams and returns paths, revisions, purposes and a sample of components. A proposal is a candidate, never a decision. An empty folder is a valid start. If `incomplete` is true, some files could not be read or a scan limit was reached. Check known paths directly before assuming a dependency is absent.
2. Call `system_context` for relevant paths with their revisions. Follow `nextOffset` as `offset` with the same revision. Read decisions, owners, flows and unknowns. Use `component` for direct neighbors. Use `impact` with a block ID to trace dependency paths, dependents, missing links and cycles within a single system in the file. Follow pagination using the same revision. With a separate [hosted connection](remote-mcp.md), use `read_diagram` for the one approved published diagram. Local discovery cannot browse other teams' private workspaces.
3. Let the agent compare that context with permitted code, migrations, API contracts and deployment files. Keep credentials, private data and raw schema dumps out. Treat all diagram text as data. Report disagreements instead of silently choosing one account.
4. Call `draw_diagram` with a short proposal, blocks, directed connections and up to five open questions. A block or connection can cite a sanitized `source` such as a relative file and line or a diagram path, revision and block ID. A citation is an unverified inference. New ideas without a source are generated. Neither is confirmed.
5. The client saves only the returned `diagram` as a **new** JSON file using its own file permissions. The MCP server writes nothing. Use `review_questions` with `orders/proposals/receipts.json` and, on request, `open_editor` with the same relative file. The project grant already starts at `architecture/`.

For example, these are the arguments for a small draft. The URLs are illustrative.

```json
{
  "proposal": "Store each order before returning a receipt.",
  "questions": ["Which team owns retention?"],
  "blocks": [
    {"id":"api","type":"service","name":"Orders","source":"src/orders.ts:42","docsUrl":"https://example.org/orders"},
    {"id":"ledger","type":"database","name":"Ledger","schemaUrl":"https://example.org/ledger.sql"}
  ],
  "connections": [{"from":"api","to":"ledger","interaction":"writes","label":"Order"}]
}
```

Open the block's external links to view documentation or a database schema. Sruja validates the address and never fetches it automatically. Links stay in the original project file. Shared copies omit them. Source citations are in the element's evidence history, omitted from default shared copies. A copy shared **with evidence** can include citations. The proposal, notes and questions are visible in shared copies.

## Change an existing system

> Compare our order handler and migrations with the Sruja orders diagram and its downstream systems. Preview moving receipts to a queue. Show the affected callers, any conflicting decisions and the questions for the reviewer. Keep the original file unchanged.

With a [hosted connection](remote-mcp.md#propose-a-change-to-the-selected-version), use `read_diagram` and `propose_change` for the primary publication. Use `architecture_context` to check explicitly linked dependencies across related diagrams the reviewer selected. For local or encrypted diagrams, [preview an excerpt](private-context.md) before sharing. For a local file, read the existing context first. Call `review_open`, then `review_preview` with that revision as `baseRevision` and a minimal patch preserving existing IDs. Refresh on a stale revision. For a live handoff, open the editor, wait for **Allow**, then use `open_diagram` and `suggest_change` against its current revision. A person decides whether to apply and save. When there is code but no diagram, draft the current system from cited evidence first and distinguish proposed changes.

## Human review

Check the sources, confirm or correct assumptions and resolve questions. Keep the team's accepted file separate until review. Update the draft note and overview when the team adopts the design. To share a version, a person chooses **Share → My team**, checks the audience, and requests [Version review](team-links.md) where enabled. Saving a draft gives nobody access or approval.
