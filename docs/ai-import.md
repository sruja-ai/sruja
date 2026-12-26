# Review an AI-generated diagram before importing it

Already have a Sruja file, Mermaid flowchart, Docker Compose file, Kubernetes manifest or Terraform state exported as JSON? Choose **Import existing system** on the empty canvas. That route reads the file in your browser without sending it to an AI provider.

Use the prompt below when the facts are scattered across service settings. Your chosen AI client receives the prompt and anything you attach. Use an approved client with only the sanitized facts it needs. Remove credentials, hostnames, customer identifiers and private team names. The example uses invented names.

## Try a checkout with two retry loops

Copy this prompt into your client. Replace only the facts when you try your own system. Keep IDs stable across revisions. For additional properties see the [v1 schema](../src/model/schema.json) and [file guide](diagram-file.md).

```text
Convert these sanitized facts into one Sruja v1 diagram. Return only JSON.
Do not use tools. Use exactly the node and edge IDs below.
The root has version 1, nodes, edges, layout, dismissed [] and packs
[{"id":"core","version":"1.0.0"}]. Each node has id, type, name and props.
Each edge has id, from, to and props. Layout maps each node ID to
{"x":40,"y":120,"w":200,"h":80}. Increase x by 300 for each next node.
Keep owner and backups in node props. Omit unknown values entirely.
For HTTP requests use {"call":"sync","interaction":"call","protocol":"http"}
plus numeric timeoutMs and retries. For SQL writes use
{"call":"sync","interaction":"writes","protocol":"sql"}.
Never invent a zero for unknown retries. Do not add extra nodes or edges.

Nodes in order
checkout service Checkout owner Shop
orders service Orders owner Sales
payments service Payments owner Money
ledger database Ledger backups false owner unknown

Edges
submit checkout to orders HTTP POST timeoutMs 4000 retries 2
charge orders to payments HTTP POST timeoutMs 2000 retries 2
record payments to ledger SQL write timeout and retries unknown
```

## Check the draft locally

Save the answer as a new file named `draft.json`. Keep your previous export untouched. Remove any Markdown fences. From an installed Sruja checkout, preview the questions before loading anything into your library.

```sh
node cli/src/main.ts questions draft.json
```

If validation fails, correct the reported field and rerun the command. For example, replace an interaction of `write` with `writes` for a database write or `call` for a service request. Neither choice changes the protocol. The [CLI guide](cli.md) explains how `questions` differs from the blocking `check` command.

Check the evidence against the source even if the file parses.

- Confirm four nodes and three edges, including the exact IDs above. The ledger has backups disabled and no known owner. A default shown by the editor is not an observed setting.
- Both HTTP calls allow two retries. One checkout can reach Payments up to nine times. Three 2-second attempts can also exceed the 4-second caller timeout. Verify both findings.
- The SQL connection has no recorded timeout or retry count. Leave both absent until you have evidence. An explicit zero means someone has confirmed there are no retries.

If you have a prior export, run `node cli/src/main.ts diff --gate previous.json draft.json`. Losing a retry count behind a proven violation can leave it unverified. Investigate that result before replacing the earlier diagram.

## Keep a copy

Choose **Import existing system → Sruja file**. Select **Preview a draft…** and choose the JSON file. Review IDs, owners, retries and timeouts locally. Close the sheet to discard the preview or choose **Open this draft** to keep a separate diagram. Without the preview option, a valid file opens immediately. Check the connections in **Review**, then use **More → Download** to keep an export. Confirm the saved file opens again before sharing it.
