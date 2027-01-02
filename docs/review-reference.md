# Review reference for engineers and coding agents

Tested against source revision `9c189d9`. For shared terms and full detail, see
[concepts](concepts.md), the [CLI guide](cli.md), [diagram format](diagram-file.md),
[policy guide](policies.md), and [hosted MCP guide](remote-mcp.md).

## Reproduce a check and a recovery

Run these commands from the repository root with Node 26 or newer. Start with the failed
[`checkout-incident.json`](examples/checkout-incident.json) fixture.

### Check the incident

```sh
npm run cli -- check \
  docs/examples/checkout-incident.json
```

The output names `core/core-retry-amplification` and the command exits 1. Checkout can retry
Orders twice, and Orders can retry Payments twice, so one request can reach Payments nine times.

### Check the repair

```sh
npm run cli -- check \
  docs/examples/checkout-fixed.json
```

This exits 0. Advisory questions can still appear. The fixed fixture removes retries from Orders.

### Compare before and after

```sh
npm run cli -- diff --gate \
  docs/examples/checkout-incident.json \
  docs/examples/checkout-fixed.json

npm run cli -- diff --gate \
  docs/examples/checkout-fixed.json \
  docs/examples/checkout-incident.json
```

The first comparison exits 0 and says no invariant was added. The reverse exits 1 and names the
new retry-amplification invariant. `diff --gate` also blocks a newly unresolved bound decision
check or a lost retry count behind an invariant in the earlier file. A resolved invariant finding
alone does not block. See [diff details](cli.md#review-local-edits-against-git).

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No blocking finding. Advisory questions may remain. |
| `1` | An invariant finding is violated or unverified, or a bound decision check is unresolved. |
| `2` | The command or its input could not be read or validated. |

Input errors take precedence over rule findings. A high-severity advisory question does not block
`check` on its own.

### Recover from malformed JSON

Keep the bad file untouched. Create a fresh temporary directory before writing either temporary
file. If `mktemp` fails, the command exits before it can form a write path. The repaired copy gets
a new name inside that fresh directory, so the copy command cannot overwrite the source fixture.

```sh
workdir=$(mktemp -d) || exit 1
broken="$workdir/broken-diagram.json"
recovered="$workdir/recovered-diagram.json"
printf '{' > "$broken"
npm run cli -- check "$broken" || test "$?" -eq 2

cp docs/examples/checkout-fixed.json "$recovered"
npm run cli -- check "$recovered"
```

The malformed file is refused with exit 2 and reported as not JSON. The separate repaired copy
checks with exit 0. The temporary files are left for inspection. See [format refusals and recovery](diagram-file.md).

## Local and hosted MCP boundaries

### Choose local MCP for files on this machine

Local MCP runs over stdio. `sruja mcp --project <dir>` lets review tools read files in the
project's `architecture/` folder without a browser prompt for each file. `sruja mcp --allow <dir>`
grants the named directory. Both restrict reads to granted paths.

Use `review_open`, `review_questions`, and `review_diff` to read. `review_preview` checks an
in-memory proposal against a revision and writes nothing. For the live editor canvas, start with
`--link <file>` and have the person press **Allow** before `open_diagram` can read the current or
unsaved canvas. An agent cannot apply a proposal or record a person's decision. See the
[local MCP command details](cli.md#mcp-server).

### Choose hosted MCP for a connected client

Hosted MCP is `https://connect.sruja.ai/mcp`. OAuth consent grants only the requested read and/or
draft capabilities. Temporary sessions can create drafts, but cannot read team diagrams or publish.
Access to a team diagram depends on its current link permissions and the person's consent. Hosted
drafts are stored by the service, unlike local stdio file reads. See [what hosted MCP can read](remote-mcp.md#what-the-service-can-read)
and [how access is enforced](remote-mcp.md#how-the-hosted-service-enforces-access).

Neither a CLI result nor an agent preview is human approval or certification. An agent can propose
evidence, but a person reviews and records evidence or a decision. Policy evidence and decisions
are guidance attached to a check and target. They do not change the CLI invariant gate.

## Formats, policies and schemas

- A standalone diagram uses `version: 1`. A `version: 2` bundle wraps version 1 diagram models.
  Unsupported versions and malformed references are refused. The CLI does not migrate or rewrite
  the source file. See the [diagram file format](diagram-file.md).
- A policy is JSON data with `schemaVersion: 1`, stable policy and check IDs, and descriptive
  rules. It can add advisory questions or turn off advisory questions. It cannot create an
  invariant. Applied policies travel with a diagram. See the [policy format](policies.md#the-format)
  and the safe [`finance-policy.json`](examples/finance-policy.json) fixture.
- The [core diagram schema](../src/model/schema.json) covers the core pack. Optional packs have
  their own schemas. The [block-library schema](../src/model/block-library.schema.json) defines
  custom block libraries.
- Compare the safe [`checkout-incident.json`](examples/checkout-incident.json) and
  [`checkout-fixed.json`](examples/checkout-fixed.json) fixtures. A schema does not replace the
  semantic checks described in the [CLI guide](cli.md).
