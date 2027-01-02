# Review reference for engineers and coding agents

This reference is tested against source revision `9c189d9` (the checkout used for the examples).
It links to the longer [CLI guide](cli.md), [diagram format](diagram-file.md),
[policy guide](policies.md) and [hosted MCP guide](remote-mcp.md) for details.

## Reproduce a check and a recovery

From the repository root with Node 26 or newer, these use the committed, safe checkout examples:

```sh
npm run cli -- check docs/examples/checkout-incident.json
# exit 1; output includes core/core-retry-amplification and “blocked by 1 invariant finding”
npm run cli -- check docs/examples/checkout-fixed.json
# exit 0; advisory questions may still be listed
npm run cli -- diff --gate docs/examples/checkout-incident.json docs/examples/checkout-fixed.json
# exit 0; output includes “no invariant was added”
npm run cli -- diff --gate docs/examples/checkout-fixed.json docs/examples/checkout-incident.json
# exit 1; output includes “new invariant: core-retry-amplification”
```

`check` reviews the file as it is and gates on a violated invariant. `diff --gate` gates on
new or newly uncheckable invariants between the two versions; a resolved violation is exit 0.
These checks do not edit either file. The examples share names and IDs so the comparison can
identify the changed retry setting. See [diff against a local Git revision](cli.md#review-local-edits-against-git)
for working-tree comparisons.

Malformed input is an input error (exit 2), not a clean review. Keep the original, repair a copy,
then rerun the check:

```sh
printf '{' > /tmp/broken-diagram.json
npm run cli -- check /tmp/broken-diagram.json
# exit 2; JSON parse error
cp docs/examples/checkout-fixed.json /tmp/diagram-to-review.json
npm run cli -- check /tmp/diagram-to-review.json
```

Exit codes: `0` means the requested review completed without a gate finding; `1` means an
invariant gate is blocked; `2` means the command could not read or validate its input or usage.
Advisory questions, including high-severity ones, do not by themselves make `check` exit 1.
Input errors take precedence. Preserve the source file and recover on a copy; see
[format refusal and recovery](diagram-file.md) for version and shape errors.

## Local and hosted MCP boundaries

Local MCP runs over stdio, reads only regular files inside explicitly granted directories, and
makes no network requests. `review_open`, `review_questions` and `review_diff` read; `review_preview`
checks an in-memory whole-diagram proposal or patch against a revision and writes nothing. An
agent cannot record a person's decision. The optional `--project` / `--link` editor flow is local
and requires a person to allow the requested diagram before the agent can read it. Start with
`sruja mcp --allow <directory>`; see the [local MCP reference](cli.md#mcp-server).

Hosted MCP at `https://connect.sruja.ai/mcp` is a separate service. OAuth consent grants only the
requested read and/or draft capabilities; temporary sessions can create drafts but cannot read
team diagrams or publish. Team diagram access depends on current link permissions and consent.
Hosted draft storage and local stdio file access have different boundaries; see
[hosted MCP access and setup](remote-mcp.md#what-the-service-can-read) and
[hosted access enforcement](remote-mcp.md#how-the-hosted-service-enforces-access).

Neither a CLI result nor an agent preview is human approval or certification. A person reviews
and applies an agent's proposed evidence or decision in the editor. Policy evidence and decisions
are guidance attached to a check and target; they do not change a CLI invariant gate.

## Formats, policies and schemas

- A standalone diagram uses `version: 1`. A version 2 bundle contains version 1 diagram models.
  Unsupported versions and malformed references are refused; the CLI does not migrate or rewrite
  the file. See the [diagram format](diagram-file.md).
- A policy is data with `schemaVersion: 1`, stable policy and check IDs, and descriptive rules.
  Policies can add advisory questions or turn off advisory questions; they cannot create an
  invariant. Applied policies travel with a diagram. See the [policy format and behavior](policies.md#the-format).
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
