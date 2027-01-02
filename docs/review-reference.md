# Review reference for engineers and coding agents

Tested against source revision `9c189d9`. See [concepts](concepts.md) for shared terms and the
[CLI guide](cli.md), [diagram format](diagram-file.md), [policy guide](policies.md) and
[hosted MCP guide](remote-mcp.md) for details.

## Reproduce a check and a recovery

From the repository root with Node 26 or newer, these use the committed, safe checkout examples:

**Invariant example:** `check` reports `core-retry-amplification` and exits 1.

```sh
npm run cli -- check \
  docs/examples/checkout-incident.json
# exit 1: core/core-retry-amplification
npm run cli -- check \
  docs/examples/checkout-fixed.json
# exit 0; advisory questions may still be listed
npm run cli -- diff --gate \
  docs/examples/checkout-incident.json \
  docs/examples/checkout-fixed.json
# exit 0; output includes “no invariant was added”
npm run cli -- diff --gate \
  docs/examples/checkout-fixed.json \
  docs/examples/checkout-incident.json
# exit 1: new invariant core-retry-amplification
```

`check` reviews a file as it is. `diff --gate` exits 1 when a change adds an invariant finding,
makes a bound decision check unresolved, or loses the recorded retry count behind an invariant
in the earlier version. Settling an existing invariant finding alone does not make the diff gate fail.
These checks do not edit either file.
The examples share names and IDs so the comparison can identify the changed retry setting. See
[diff against a local Git revision](cli.md#review-local-edits-against-git) for working-tree comparisons.

Malformed input is an input error (exit 2). Keep the original and use a fresh temporary directory
for a repaired copy. The unique directory keeps these paths separate from existing files:

```sh
workdir=$(mktemp -d)
broken="$workdir/broken-diagram.json"
recovered="$workdir/recovered-diagram.json"
printf '{' > "$broken"
npm run cli -- check "$broken"
# exit 2; the CLI reports that the file is not JSON
cp docs/examples/checkout-fixed.json "$recovered"
npm run cli -- check "$recovered"
# exit 0; the repaired copy is readable and has no blocking finding
rm -rf "$workdir"
```

Exit codes: `0` means no blocking finding; `1` means an invariant finding is `violated` or
`unverified`, or a bound decision check is unresolved; `2` means the command could not read or
validate input or usage. Advisory questions, including high-severity ones, do not by themselves
block `check`. Input errors take precedence. See [format refusal and recovery](diagram-file.md)
for version and shape errors.

## Local and hosted MCP boundaries

Local MCP runs over stdio and reads regular files under its granted directories. With
`sruja mcp --project <dir>`, review tools can read files in the project's `architecture/` folder
without a separate browser prompt for each file. With `sruja mcp --allow <dir>`, the operator
grants the named directory. `review_open`, `review_questions` and `review_diff` read;
`review_preview` checks an in-memory proposal against a revision and writes nothing. An agent
cannot record a person's decision.

The optional `--link <file>` flow opens a live editor canvas. Its `open_diagram` tool can read the
current canvas, including unsaved changes, only after the person presses **Allow**. See the
[local MCP reference](cli.md#mcp-server) for both modes.

Hosted MCP at `https://connect.sruja.ai/mcp` is a separate service. OAuth consent grants only the
requested read and/or draft capabilities; temporary sessions can create drafts but cannot read
team diagrams or publish. Team diagram access depends on current link permissions and consent.
Hosted draft storage and local stdio file access have different boundaries; see
[hosted MCP access and setup](remote-mcp.md#what-the-service-can-read) and
[hosted access enforcement](remote-mcp.md#how-the-hosted-service-enforces-access).

Neither a CLI result nor an agent preview is human approval or certification. An agent can propose
evidence, but a person reviews and records evidence or a decision in the editor. Policy evidence
and decisions are guidance attached to a check and target; they do not change a CLI invariant gate.

## Formats, policies and schemas

- A standalone diagram uses `version: 1`. A version 2 bundle contains version 1 diagram models.
  Unsupported versions and malformed references are refused; the CLI does not migrate or rewrite
  the file. See the [diagram format](diagram-file.md).
- A policy is data with `schemaVersion: 1`, stable policy and check IDs, and descriptive rules.
  Policies can add advisory questions or turn off advisory questions; they cannot create an
  invariant. Applied policies travel with a diagram. See the [policy format](policies.md#the-format).
- Core diagram JSON schema: [`src/model/schema.json`](../src/model/schema.json). It covers the
  core pack; optional packs and their schemas are separate. Block-library schema:
  [`src/model/block-library.schema.json`](../src/model/block-library.schema.json). Policy format
  and examples are in [policies](policies.md); a sanitized example is
  [`docs/examples/finance-policy.json`](examples/finance-policy.json).
- Reusable safe diagrams: [`checkout-incident.json`](examples/checkout-incident.json) and
  [`checkout-fixed.json`](examples/checkout-fixed.json). See the [complete file format](diagram-file.md)
  and [CLI command reference](cli.md) before treating a schema as a complete semantic validator.

The commands above are exercised by `cli/src/reviewReference.test.ts`, which checks their exit
codes and representative output, plus malformed input. This page is a concise entry point, not a
replacement for the detailed guides linked above.
