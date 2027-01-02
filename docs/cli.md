# Headless review: the CLI and the MCP server

Use the CLI to review diagram files from a terminal or CI. It shares the model, rules and
comparison logic with the browser. Running from a source checkout requires Node 26 or later.
For installed CLI Node versions and setup, see [Install from a release](#install-from-a-release).

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | The command completed and its gate found nothing blocking. Advisory questions may remain. |
| `1` | `check` found a violated **or unverified** invariant, or an unresolved bound decision check. A gated comparison found a new invariant, lost retry evidence, or another gated change. |
| `2` | The command or input could not be used: invalid usage, unreadable or invalid data, missing revision, or unavailable required pack. |

Input errors take precedence over rule findings. A file that cannot be read makes the command exit 2,
even if another file would have blocked. See [invariants and advisories](#invariants-and-advisories)
for `check` findings, and the command sections below for each gate.

## Install from a release

Check `node -v` first. The compiled CLI supports **22.18.0 or newer on 22.x**, **24.2.0 or
newer on 24.x**, and **26.0.0 or newer**. CI installs the same archive at each of those
three minimum versions. Use the latest patch on your line. Earlier 22.x and 24.x versions
lack `import.meta.main` for MCP discovery. The interim 23.x and 25.x lines are untested
and excluded. Agent plugins still require Node 26+. Older archives may require Node 26+
as well. Check the archive with `tar -xOf sruja-cli-<version>.tgz package/package.json`
and look for `engines.node`.

### Signed download

For a first review, use the [release archive](https://github.com/sruja-ai/sruja/releases).
This path needs no package registry account or package token. With GitHub CLI signed in,
run the following in a POSIX shell to verify the archive before installing it.

```sh
(
  set -e
  repo=sruja-ai/sruja
  tag=$(gh release view --repo "$repo" --json tagName --jq .tagName)
  file="sruja-cli-${tag#sruja-v}.tgz"
  cd "$(mktemp -d)"
  gh release download "$tag" --repo "$repo" --pattern "$file"
  gh attestation verify "$file" --repo "$repo" \
    --signer-workflow "$repo/.github/workflows/release-cli.yml" --source-ref "refs/tags/$tag"
  npm install --global --ignore-scripts "./$file"
  sruja --help
)
```

### Public npm installation

Run `npx @sruja/cli --help` or install [@sruja/cli](https://www.npmjs.com/package/@sruja/cli)
globally with `npm install --global --ignore-scripts @sruja/cli`. No npm account is needed.
For reproducible installs, append `@<version>` to the package name. Remove a global
installation with `npm uninstall -g @sruja/cli`.

The [npm quickstart](../cli/README.md) compares two diagrams included with the CLI
after 0.19.0. For older versions, download the examples below.

### Maintainer setup for npm

1. Keep the GitHub Actions repository variable `NPM_PUBLISH_ENABLED` unset for the first
   release. Use the signed download instructions above to verify the new archive. Check
   its manifest for `@sruja/cli`, the release version, the public npm registry and no
   `private: true`. The old 0.18.0 archive is private and cannot be used.
2. As an authorized member of the npm organization `sruja`, enable two-factor authentication,
   run `npm login`, then `npm whoami`. For the initial publication, run
   `npm publish ./sruja-cli-<version>.tgz --access public --ignore-scripts --registry=https://registry.npmjs.org`
   on the verified archive. Keep the root project private.
3. When the next stable release is ready, open the npm package settings. Add GitHub Actions
   as a [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub owner
   `sruja-ai`, repository `sruja`, workflow `release-cli.yml`. Leave the environment blank
   and permit direct publishing. Enable the repository variable `NPM_PUBLISH_ENABLED` with
   value `true`. Complete the first automated publish within two days of configuring trust.
4. The workflow uses OIDC and needs no npm token. It verifies the latest signed stable
   release, publishes that archive and compares the registry download byte for byte.
   Rerun a failed workflow on the same latest tag. If the bytes differ, investigate and
   release a corrected version under a new tag. Never overwrite an existing version.

## Try a review without cloning the repository

After installing the CLI, run this in a POSIX shell with GitHub CLI. It downloads two
small diagrams from the same commit into a temporary folder.

```sh
(
  set -e
  cd "$(mktemp -d)"
  ref=142b7cfd8adfbf3f810b81f6dcf7c1421b6b563b
  for name in fixed incident; do
    gh api -H 'Accept: application/vnd.github.raw+json' \
      "repos/sruja-ai/sruja/contents/docs/examples/checkout-$name.json?ref=$ref" > "$name.json"
  done
  sruja diff --gate fixed.json incident.json || test "$?" = 1
  sruja diff --gate incident.json fixed.json
)
```

The first comparison reports `core-retry-amplification` and exits 1. With two retries
at both Checkout and Orders, one click can send up to nine requests to Payments.
The second comparison removes retries from Orders, reports `no invariant was added`
and exits 0. [Explore the incident in the editor](retry-walkthrough.md).

## Commands

```sh
npm run cli -- check examples/order-saga.json
npm run cli -- questions --json examples/order-saga.json
npm run cli -- diff examples/order-saga.json examples/payments-api.json
npm run cli -- architecture-check origin/main
npm run cli -- freshness examples/order-saga.json
npm run --silent cli -- mcp --allow examples
```

`check` reviews each file and gates on it. `questions` reviews and always exits 0 when the
review completed. For a multi-diagram file (with an overview and diagrams inside its blocks),
both commands review every diagram in the file, enforce the whole-file size and shape limits,
and validate cross-diagram flow steps. In text output, each diagram heading includes its ID and
name (`file#id (name)`); in JSON output, each diagram gets its own entry with `name` and
`diagram` alongside the existing fields. `check` exits 1 when any diagram has a blocking
finding, and both exit 2 when any diagram or the file around them cannot be read. Single-diagram
output is unchanged. `diff` reads two versions of a drawing and says what changed, by block and
connection, with the questions the change settles and the ones it adds. It uses the same
`diffDesigns` and `compareDesigns` as the app's comparison. With `--gate` it also exits 1 when
the change adds an invariant the earlier drawing did not have, which is what a pull request
check wants: an invariant that was already there, or one the change settles, does not fail it.

`check`, `questions` and `diff` warn when a rule pack ran at another version than the diagram asks
for, or when the diagram lists a pack without a version. The review still runs with the installed
pack, and the warning changes neither the exit code nor the file:

```text
  warning: pack core: requested 999.0.0, evaluated 1.0.0
```

With `--json`, each such pack is in `packWarnings` as `id`, `requested` and `evaluated`. `requested` is
`null` when no version is listed. `diff` puts `packWarnings` inside `before` and `after`, with the
`diagram` name when it has one. The field is left out when every version matches. A diagram that does
not list a pack gets no warning about it.

When either file holds several diagrams, `diff` matches diagrams by exact name regardless of order.
Each diagram in a multi-diagram file needs a unique, nonblank name. A rename appears as a removal
and an addition. An unnamed standalone drawing is separate from every named diagram. The summary
labels changes by diagram, and `--gate` counts all blocking findings in a newly added diagram as new.
Comparing two single drawings still compares them directly, even if their names differ.

[Try the retry walkthrough](retry-walkthrough.md) to reproduce a failure and check the fix in the editor, CLI and MCP.

### Review local edits against Git

Run these commands in the checkout that holds the drawing. The second example uses
different names for the file in Git and on disk.

```sh
npm run cli -- diff --base HEAD examples/order-saga.json
sruja diff --base main --json architecture/old.json architecture/current.json
```

Use a local branch, tag or commit as the base. The result compares that exact revision with
the current file on disk, including unstaged edits. It lists changed blocks and connections.
For a single drawing, the JSON fields `added` and `settled` list new and resolved questions.
The `unverified` field lists questions that ended only because a connection's `retries` count is
no longer recorded. Nothing shows that they were answered, so they are not in `settled`. Set the
count explicitly, including `0`, to settle them. A connection that an import gave a new ID is still
recognized by the two blocks it joins. If parallel connections make it unclear which one had the count,
the question stays unverified until each of them records one. A deleted connection settles its questions.

For tighter change control, use `sruja diff --gate --lock-policies --gate-retry-growth before.json after.json`.
Each flag works independently. `--lock-policies` exits 1 if an applied policy was removed, added or edited, including changes that reuse a version. With `--json`, `changedPolicyIds` lists the affected IDs. Bundles match diagrams by name. `--gate-retry-growth` exits 1 if the worst-case call count behind an existing violation grows or becomes unknown. Use `--gate-retry-growth` together with `--gate` to cover new violations from extra hops or parallel connections.

A lost retry count can go undetected if the same change renames a bundled diagram or replaces the called block's ID. Keep identities stable when comparing retry settings. If an identity changes, review the old and new connections directly.

Use `--gate` to fail on newly introduced invariants. It also exits 1 when the change loses the retry
count behind an invariant the earlier drawing had. The text names each one as `unverified invariant`,
and the JSON lists them in `unverifiedInvariants`, apart from `addedInvariants`. In CI, restore the
count or record the real one. A drawing that never recorded a count does not fail for it. The gate
compares only the two versions given, so once a drawing without the count is the base, later runs
have nothing to compare it with. A missing file or revision exits with code 2.
If a file moved, specify its old path first. Renaming a diagram inside a bundle still counts as
removing it and adding one.

The command reads both versions locally without checking anything out, staging edits or writing
a file. It cannot see unsaved browser edits. To review those, download a separate copy and
pass it as the second path. Keep the editor open. Saving back to a linked local file requires
browser file access. The editor checks the file's modification time and warns if it changed.
Keep both copies and compare again if another editor saved first. A timestamp check cannot
detect changes with the same timestamp or lock a file during a write.

### Review committed changes

`architecture-check <base>` writes a Markdown report of JSON files changed between the merge base
of the given branch or commit and `HEAD`, and sends diagnostics to stderr. Run it from the repository
root with both revisions available locally. It reads committed Git objects, ignores uncommitted edits,
and never follows symbolic links. It compares drawings with the same logic as `diff`, including bundles.

- Exit 0 means the comparison completed. Differences, additions and removals are reported.
  Unrelated files are skipped with a reason. A repaired drawing with no readable base is listed separately.
- Exit 1 means a previously readable drawing became unreadable. The report still covers the other files.
- Exit 2 means the command could not run, for example because Git could not find the base revision.

When no diagram changed and the comparison had no errors, **Source changes (advisory)** checks
changed repository paths against evidence citations and `.sruja/paths.json` mappings in `HEAD`.
With `--project`, only drawings under the selected directory are reviewed. The advisory never
changes the exit code. Read the scan details even on exit 0.

- **Matches** count distinct changed paths. Several facts can cite one path. Check each listed
  fact against the change. If the report omits additional matches, the count still includes their paths.
- **No changed paths matched** means the reviewed files had no matching references. Unmapped
  code can still affect the design. Check the changed paths and correct stale or invalid mappings.
- **Scan limit reached** means the result is partial, with or without matches. Check the number
  of skipped JSON files. Review them manually or rerun with `--project` for a smaller diagram directory.
- **Source review unavailable** means coverage is unknown. Check that the checkout contains both
  revisions and their Git objects, then retry. If the scan still fails, review the changes manually.

The [example pull-request workflow](architecture-check.example.yml) fetches a pinned CLI commit,
installs its runtime dependencies in the runner’s temporary directory and publishes the report in
the job summary. It needs only read access. To upgrade, set `TOOL_COMMIT` to the full commit ID of
a release that includes the source advisory. To review code-only changes, remove the example’s
JSON-only `paths` filter.

### Checking links across files (experimental)

Run `npm run cli -- project-check examples/project-links system.json` from the checkout.
The first argument grants access to one directory. The second names the entry file relative to
that directory. The command checks links in all diagrams of each referenced document, prints
the source block and destination, and reports cycles made of project links without following them forever.
Same-file `opens` and named views are outside this check.
It reads local files only. It does not scan the directory or write changes.

To check a pull request, run this from the repository root with both commits available locally.

```sh
npm run cli -- architecture-check origin/main --project examples/project-links system.json
```

The optional directory is relative to the repository root. Use `.` for the whole repository.
The check follows the entry in the merge base and HEAD independently, even if only a child changed.
Moving a service file without updating its incoming links fails the check with exit 1. The diagnostic
names the referring block and target. Restoring the file locally has no effect until you commit it.
An invalid or absent base project is reported but allows a repair or new project to pass.
Omit `--project` to compare changed files alone.

In the [overview](../examples/project-links/system.json), the Payments block opens a diagram
in a [separate document](../examples/project-links/services/payments.json). Each file has a
stable top-level `documentId` and may contain a top-level `projectLinks` array. One entry looks like this.

```json
{
  "diagram": "root",
  "block": "payments",
  "document": "./services/payments.json",
  "documentId": "doc-payments",
  "diagramId": "payments-overview"
}
```

`diagram` and `block` identify the source. A standalone drawing uses `root`, and bundle members
use their saved IDs. The path is relative to the source file. Both destination IDs must match.
Keep the existing `opens` string for local links. A block may have only one primary link.
Keep credentials, provider IDs and local handles out of the file.

A clean check exits 0, including cycles. Broken links exit 1. Invalid usage, an unreadable entry
or exceeding a project traversal limit exits 2. A check allows 100 file reads, 5 MiB per file,
25 MiB total, 32 levels and 1,000 links. An inaccessible child is reported against its source block.

This preview is read-only. Use [Browse a project](guide.md#browse-a-local-project) in the Library to follow links.
The ordinary editor may discard project metadata on export. Keep the original files.

### Other commands

`freshness` reads the saved review in each file (the `reviewBaseline` a person's marking as
checked records) and says who reviewed it, when, and how many changes a reviewer would act on
stand between that baseline and the drawing now. With `--gate` it exits 1 when at least one
drawing changed after it was reviewed. A drawing never reviewed, and one whose checked date has
no baseline to compare against, are said but do not fail the gate.

`library` checks a [block library](block-library.md). With a diagram it also previews adding the library:
the same lines the browser shows, with nothing written. It exits 0 when the library can be added, 1 when
a type is in conflict or the diagram would have too many types, and 2 when a file cannot be used.

```sh
npm run cli -- library acme-platform.json
npm run cli -- library --json acme-platform.json diagram.json
```

`resources` checks a local resource mapping or compares an exported inventory with a diagram. It uses the diagram’s saved confirmations and shows proposed matches, competing candidates, and property differences. See the [complete resource inventory example](resource-inventory.md).

```sh
npm run cli -- resources mapping.json
npm run cli -- resources --json --max-age-days 14 mapping.json inventory.json diagram.json
```

A diagram can carry its team's review rules in [`policies`](diagram-file.md). The review commands ask them with the
rest. They are advisory, so they never change the exit code of `check`. A review lists the questions a policy
turned off. `review_preview` always uses the policies of the file, not those of the proposal.

Where a check of a policy has a [`control`](policies.md#where-a-check-comes-from), its question says where the
control comes from, who owns it, what to ask to see and when to look at it again: a line each in the text, and a
`control` object in the JSON and in the MCP review. A date is given as the date alone. A policy without a
`control` reads as it always did.

### Evidence and decisions of policy checks

When a diagram keeps [evidence and decisions](policies.md#evidence-and-decisions), `questions` says under each policy question
how its check stands for each target, with the decision and its author, date and reason, the evidence, and what changed
or expired since. After the questions come the checks that have records and ask nothing now, the records whose policy,
check or target is gone, and one warning for each record that does not read, without its content. With `--json`, and in
`review_open` and `review_preview` over MCP, the same is in `policyRecords`:

- `guidance` says that this is design review guidance, and `today` is the calendar date of this computer, which expiry goes by.
- `standings` has an entry for each check and target: `policy`, `check`, `target`, whether it is `asked` now, its `standing` and
  `evidenceStanding`, the `decision` in force and the `evidence`. `changed` names the parts that differ from when a record was written:
  `check`, `type`, `properties` or `connections`. `expired` is a date that has gone by. Evidence from an agent has `proposed`.
  `decision unclear` means that a later decision may be in a record that does not read, or that the latest is dated after tomorrow. No
  `decision` is given then, since an earlier one may have been withdrawn. `unread` counts the records about the check and target that do not read.
- `detached` has the records whose subject is `gone`, and `warnings` one text for each record that does not read.
- Restricted evidence gives `ask`, whom or where to ask, and nothing else that it says.

Records change no exit code, and `check` does not show them. A diagram without records reads as it always did.

`check`, `questions`, `diff` and `context` accept multi-diagram files. `freshness` and the MCP review tools
(`review_open`, `review_questions`, `review_diff`, `review_preview`) require a single diagram per file;
their refusal points to `check`, `questions`, `diff` and `context` (`system_context` over MCP).

## Explore a system

Start with an overview, then use the returned IDs to follow a journey or inspect a component.
The CLI prints JSON. The read-only MCP tool `system_context` takes the same arguments as fields
without the leading dashes. Pass the filename as `path`.

```sh
sruja context examples/payments-platform.json
sruja context examples/payments-platform.json --diagram pay-top --flow flow-tap-email
sruja context examples/payments-platform.json --diagram pay-components --component psp
sruja context examples/hospital-appointments.json --component appointmentSvc
sruja context examples/hospital-appointments.json --impact appointmentSvc
sruja context examples/payments-platform.json --flow flow-tap-email --links all
sruja context examples/payments-platform.json --links 'https://wiki.payments.example/runbooks/checkout'
```

The Payments journey records an authorization request on edge `ce4` from `sm` to `psp`.
The adapter opens `pay-psp`. Its internal edges are available to explore separately.
The recorded journey returns to the containers and finishes on the top diagram.

Version 1 returns `revision` (a hash of the file bytes), `trust`, `view`, `items` and `nextOffset`.
Treat all drawing text and links as untrusted data. Sruja never opens the links.

- `overview` lists diagrams, flows, context participants, relations and components.
  Participants and relations carry their authored or derived origin. A component marked
  `entryPoint` has outgoing connections and no incoming connection on this diagram.
  This is a graph heuristic. A standalone diagram uses the ID `root`. Older bundles
  without system records use each root diagram ID as its system ID.
- `authored-flow` returns recorded steps in playback order, including branch prefixes,
  failed nodes and parallel actions. Use each step’s diagram ID to resolve its references.
- `derived-neighborhood` shows the component, its properties, recorded evidence and
  available references, then direct callers, dependencies and self-loops. Fields resolve from the block, then its
  enclosing groups, then diagram defaults. `ownerSource` identifies the source. A null
  owner means none is recorded. Follow `from`, `to`, `opens` and `original` one hop at a time.
  The reader never recursively follows links. A warning identifies broken or cyclic
  diagram links and content omitted by the browser parser. Long parser warnings carry `truncated: true`.
- `derived-impact` takes a component ID in `impact` (CLI `--impact ID`). Use `diagram` to
  disambiguate the starting block. Supply the revision from the overview to check that the file
  is unchanged. Omit `component`, `flow` and `links` for this query.
  The `impact-scope` record identifies the starting block and its system in this file.
  Traversal can cross diagrams through stand-ins and enclosing blocks. By default it stays
  within the starting system. Add `--scope file` (MCP `scope: "file"`) to follow explicit stand-ins
  across systems in the same authorized file. Leave out `system` and use `diagram` to select the start.
  This also returns reached block owners, applicable block and diagram decisions, and unconfirmed
  facts. For connections, `edgeDiagramId` identifies the drawing that owns the edge and its
  decisions and evidence, even when both endpoints refer to blocks elsewhere.
  A warning flags unresolved stand-ins. Neither mode opens linked files. Each `dependent-path` describes a block that relies on the start.
  Each `dependency-path` describes a block the start relies on. Both list steps from the reached
  block back toward the start, excluding the start. Each step identifies the diagram and block
  and gives the connecting edge ID and kind. An empty edge ID marks a containment step.
  `impact-missing` names an unavailable diagram and `impact-cycle` lists display names in
  a related cycle. These paths show possible effects of a change. They cannot predict an outage.
  The selected scope is limited to 256 blocks and 512 connections. Narrow the scope or use `component` for direct neighbors.
- `overview`, `authored-flow` and `derived-neighborhood` also include three read-only context item kinds
  (existing `component.owner` remains `string | null` for backwards compatibility):
  - `decision` — accepted architecture decisions for the requested component/flow (including its used connections)
    and for the whole diagram (`scope: "diagram"` vs `"target"`), with `date` and optional HTTP(S) `link`
    (credentials omitted). Superseded decisions are omitted. Statements over 2,048 UTF-16 code units are shortened. Dates over 128 and links over 4,096 units are omitted. Affected decisions carry `truncated: true`.
    Full ADR prose stays in the repository; Sruja stores a one-sentence summary and a link.
    For components and flows, inherited decisions follow direct decisions. They cover each enclosing group,
    each parent diagram in the same system and the block that opens its child. Flows include each decision once.
    Siblings and the diagrams below are not read. Each of these carries `source` (`kind: "group"`, `"block"`
    or `"diagram"`, with `id` and `name`) and the `diagram` it was recorded in. At most 20 are returned;
    when more were left out, a `warning` item with `message: "decisions-left-out"` says how many (`count`).
  - `owner` — component owners (`scope: "component"`, with `owner: "unknown"` when unset and optional `source`
    when resolved from the block, enclosing group, or diagram) and aspect owners from `responsibilities`
    (`scope: "aspect"`).
  - `unconfirmed` — open design questions, working assumptions and inferred or generated facts awaiting human confirmation (`target`, `targetKind`, `property`
    with `""` for the entity itself, and `origin`). Property values are omitted.

Use `--system` or `--diagram` to narrow a search. IDs are exact. For IDs that
start with `--`, use an equals sign, as in `--component=--svc`. When several diagrams
contain the same ID, specify the diagram. Choose either `--component` or `--flow`.
A page holds up to 50 records and 64 KiB of compact record data. If `nextOffset` is
non-null, repeat the same query with `--offset` set to that number and `--revision`
set to the returned revision. Restart from the overview after a stale revision.
An individual record larger than the page limit is refused. The file can contain
up to 100 diagrams within the aggregate block and connection limits.

When the file declares top-level [`projectLinks`](#checking-links-across-files-experimental),
the first record of the answer is a plain `warning` item saying that linked files were
not read and external dependencies remain unknown. It carries no path, URL or file text,
is said once ahead of parser warnings so it stays on the first page, and is left out
when the array is absent or empty. The context reads one file only; run
[`project-check`](#checking-links-across-files-experimental) to validate the links
across documents before relying on them.

### Find component links

Pass `--links all` or an exact HTTP(S) URL to get the `links` view. The equivalent
MCP arguments are `{"path":"payments-platform.json","links":"all","component":"checkout"}`.
Matching preserves case, query parameters and fragments. URLs with credentials are excluded.

An `association` item reports an outside URL attached directly in the editor.
It carries the system and diagram IDs, the target kind (diagram, block, connection
or flow), its stable ID and the optional label. A diagram uses its own ID.
The same URL can occur on several targets. Labels are untrusted text. A URL
does not establish work status, completion or freshness.

For example, run `sruja context checkout.json --links 'https://tracker.example/tasks/42'`
to find every place that names that task. Add `--component checkout` to limit
direct matches to that block. A flow query includes links on the flow itself,
its participating blocks and the connections its steps actually use. It leaves
out other connections between the same participants.

A `link` item identifies the component by `system`, `diagram` and `id`. It reports the
effective repository, docs, API, dashboard or runbook field with its display label and URL.
`origin` distinguishes an explicit block field from an inherited group or diagram default.
For a flow, the diagram selector identifies its home. Results include participants in
that system's recorded steps, including parallel steps and connection endpoints.

An `impact` item suggests possible downstream impact along one outgoing connection
from an explicit block match. It gives the edge ID and its `from` and `to` components in the
same diagram. The destination may be outside the selected flow. Follow it with a component
query to investigate further. No link assignment or work status is inferred for the destination.

Only metadata in the selected file is available. `no-matching-links` means no eligible
URL matched there. Shared copies omit outside associations. This cannot establish whether a restricted export omitted
a URL or whether anyone can access it. The tool never contacts the destination.

### Resume a local proposal

Use a saved base, a [task file](examples/checkout-handoff.json) and the current standalone drawing.
All three must be readable inside the working directory. Only name files you have permission to inspect.
The task pins the original bytes using the revision from `context`. A task never chooses what files to open.

```sh
base=docs/examples/checkout-retries.json
task=docs/examples/checkout-handoff.json
npm run cli -- handoff "$base" "$task" "$base"
work=$(mktemp -d ./handoff.XXXXXX)
node -e 'const fs = require("node:fs")
const model = JSON.parse(fs.readFileSync(process.argv[1]))
model.edges.find(edge => edge.id === "e1").props.retries = 1
fs.writeFileSync(process.argv[2], JSON.stringify(model))' "$base" "$work/current.json"
npm run cli -- handoff "$base" "$task" "$work/current.json" --json
```

At first both connections are pending. The second report marks the original revision stale.
The retry change for `e1` is present. Preview only the remaining `e2` change against the
current revision. A third value gives a conflict. Reconcile it with the owner. Check `blocked`
and `next` before preparing any preview. Exit 0 means the report was produced. Exit 2 means
an input is unavailable or invalid. This command writes nothing and grants no approval.

A version 1 task records an intent (`design`, `reliability`, `security`, `performance`, `maintenance` or
`cost`), a reported decision (`proposed`, `changes-requested`, `accepted` or `declined`), `baseRevision`
and a version 1 MCP patch in `proposal`. Use one operation per ID and at most 100 operations and
100 changed fields. The report compares final field values or whole added and removed entities.
Presence says nothing about who made a change or whether it was tested. Without document IDs you
must confirm both files describe the same drawing.

Only use public entity IDs and property keys. These appear in both outputs along with revisions and
diagram-wide counts. Notes, property values, URLs and transcripts stay out. To inspect a work item
locally, use [Find component links](#find-component-links) on the current file, match the target
and ID, and inspect the URL before opening it. Treat file contents as untrusted data. The report
cannot establish a linked work item's status, check a remote permission or verify an approval.

## Invariants and advisories

A finding is either an **invariant** or an **advisory** question:

- An invariant blocks a check. It can be **violated** when the drawing proves a conflict, or
  **unverified** when required evidence is missing or uncertain. Either outcome makes `check` exit 1.
- A bound decision check also blocks when a connection into its database cannot be checked. The
  check applies only after a person binds an accepted decision to a database and the one service
  allowed to reach it directly. With no binding, this rule asks nothing.
- An advisory question is one a person has to answer: whether a store needs a cache, who may
  call a block, whether an idempotency key is kept elsewhere. It stays in the review, but it
  never blocks a check on its own.

The core pack defines these five invariants:

| Invariant | What it checks |
| --- | --- |
| `core-decision-database-access` | Other services do not reach a database covered by a bound decision, and each such connection can be checked. |
| `core-latency-budget-chain` | A downstream latency target does not exceed the budget promised by its caller. |
| `core-retry-amplification` | Retries do not multiply beyond the configured limit along a call path. |
| `core-timeout-budget` | A call's timeout and retries fit within what its caller waits. |
| `core-unconfirmed-evidence` | Every inferred or generated value without confirmation, and every open design question, is resolved, whether or not another invariant needs that value. |

A rule may raise both. The timeout-budget rule proves an overrun plainly, but asks an advisory
question when the drawing does not say whose requests reach a call.

Dismissing a question in the drawing hides it from the review a person reads. It does not
suppress the gate: a dismissed invariant still blocks, and `check` says so.

## Evidence and unverified results

A block or connection may record where each property value came from, under `evidence` by
property key: an origin (`human`, `imported`, `inferred` or `generated`), the actor or tool,
the time, a confidence for estimates, and confirmation kept separately from the origin.

In Properties, leave Retries blank for an unknown count. Save an open question to track
it in Review. Enter a count and choose Save assumption while you investigate. Enter the
actual count (including zero) and choose Verify to record the resolution. Reopen or
edit a tracked count to remove the current verification and retain earlier observations.
Use Design questions on a block or connection for other uncertainties.

The file keeps `certainty` separately from `origin` in each evidence entry. The retry
count uses `retries`, and free-form questions use keys such as `@question/1` without
adding properties. The `reviewHistory` entries can contain names, notes and sources.
Full files and copies shared with evidence include these details. Default shared copies
and `context` omit the history. Older readers with a strict schema may reject files
containing these new fields.

An open question, a working assumption or an unconfirmed inferred or generated value is flagged by
`core-unconfirmed-evidence`. That finding is an invariant with outcome `unverified`, and
`check` exits 1: a review that takes a guess for a decision can pass on something nobody
chose. Confirming the value keeps its origin and ends the question. Changing the value drops
its confirmation, since it was given for the old one. A confirmed contradiction still blocks,
as `violated`.

The numeric invariants read the same evidence. When the timeout overrun, the stacked retries
or the broken latency chain rests on a value nobody confirmed, the finding they raise is
`unverified` too, naming what to check; with every number supplied or confirmed it is
`violated`. Whether a line waits is read from one property alone: what the connection does
when it says, and otherwise whether the caller waits, as a file written before that was
recorded says it. A guess left on the other is not a doubt. The timeout overrun rests on what
the block in the middle is too, so a call made by a block that is itself a guess is
`unverified` until the block is confirmed. It rests on a caller being left out of the
comparison as well, when that is a guess the proof needs: a caller said not to wait, or to
wait no chosen time or a time nobody confirmed, is named until each of those values is, where
that caller, waiting as long as the call, would have made the question the gentle one. What
an agent proposes through the MCP tools is marked generated as a whole, so a proposed call is
`unverified` until a person confirms it, never a proven violation. Either way `check` exits 1, and a finding that carries the doubt
keeps the plain words of its question as its saved key, so comments and notes written before
a confirmation still find it after. Where a shorter path that is proven is shown in place of
a longer one that rests on a guess, the saved key keeps the words of the longest path, so
confirming the longer one, which changes what the card says, does not make it another
question. `diff --gate` decides whether an invariant is new by its rule, its subject and its
property, leaving out how it came out, so confirming a value is not reported as a new
invariant. The name it reports still says how the invariant came out, as it always has.

A legacy diagram with no evidence is read exactly as before.

## Revisions

A file is known by `baseRevision`: `sha256:` and the lowercase hex of its exact bytes. This is
separate from any operation's own `patchVersion`. `review_open` returns it. `review_preview`
requires it, reads the approved file again, refuses a mismatch and echoes the revision it
verified with the preview. Every tool reads only; there is no apply operation.

For a published team link, you can also [connect a tool in the browser](remote-mcp.md).

## MCP server

`sruja mcp --allow <dir>` speaks newline-delimited JSON-RPC 2.0 over stdio. At least one
directory must be granted, and a request may reach only files under one of them. A relative
path is read under the first granted directory. Traversal out of a granted directory,
symbolic links, non-regular files and anything outside are refused; the server makes no
network requests. Its tools are:

- `project_context` (with `--project`) discovers diagrams under `architecture/` for context before design.
- `draw_diagram` returns a [new proposal for human review](architecture-proposals.md) without writing files.
- `system_context` — [explore a system](#explore-a-system) by exact ID.
- `review_open` — review a file; returns its revision, packs and classified questions.
- `review_questions` — the questions alone.
- `review_diff` — what changed between two files.
- `resource_compare` reads `mappingPath`, `inventoryPath` and `diagramPath` under the granted
  directories. It accepts optional `maxAgeDays` (30 by default) and returns the same comparison
  as `sruja resources --json`, with the MCP trust label. The report’s top-level `revision` identifies
  the diagram bytes. `inventory.revision`, when present, is the exporter’s revision. The tool
  only reads the diagram’s confirmations.
- `review_preview` — review an in-memory proposal against the file it would replace, with a
  checked `baseRevision`. A proposal is one diagram object, or a patch:
  `{ "patchVersion": 1, "operations": [...] }`, whose operations add, remove and update one block
  or connection. Unsupported fields on the patch or its operations are rejected. A patch is applied to the file as opened, so what it does not name is kept, and it
  is taken whole or refused: an unknown `patchVersion`, an operation that names nothing or changes
  a field the entity does not have, or a result with a connection, parent or layer that goes
  nowhere, refuses all of it. `patchVersion` is the operation format's, and is not the file's
  `baseRevision`. The answer says what changed, by entity and property (`changed`). The file's packs
  and block definitions are merged into the proposal,
  so dropping one cannot hide its questions. What the agent changed from the file is marked as
  `generated` evidence (`tool: "agent proposal"`), and any evidence the proposal claims for
  itself is dropped, so a proposal cannot pass for a person's decision. Values it left exactly
  as the file has them keep the file's evidence. The policies, evidence and decisions are always those of the file. Nothing is written.

When a proposed edit touches an accepted decision, the local preview includes
`decisionContext.references` with up to 20 pairs of decision ID (`id`) and
`target` from the base file. For example, rerouting a payment connection includes
decisions on the connection, its previous and proposed endpoints, their enclosing
groups and the whole diagram. `decisionContext.omitted` counts additional matches.
Read `system_context` with the same path and returned `revision` to look up the
decisions, following `nextOffset` as needed. These references identify constraints
to review. They do not establish compliance or approval. The preview omits
`decisionContext` when there are no matches and does not search other files.

### Propose evidence as an agent

Pass `evidence` to `review_preview`, with or without a `proposal`. It is a list of 1 to 100 entries:

```json
{ "agent": "review-agent", "policy": "access-review", "check": "ledger-readers", "target": "ledger",
  "says": "supports", "words": "The access list names two readers.", "link": "https://wiki.example.com/access" }
```

`goodUntil` is optional. Restricted evidence has `"restricted": true` and `ask` in place of `words` and `link`. Each entry comes back
in `proposedEvidence.records` as a finished record. The server adds the revision of the file, the date, an id and the fingerprint of the
check and target in that file, not in the change proposed beside it. A person can add the record to `policyRecords`. An entry with
any other field is refused, so an agent cannot write a decision or name a person as its author.

### Let the agent open the editor

With `--project` and without `--link`, the packed command also offers `open_editor`. Ask your agent
to "open my diagram in Sruja": it names the file, and your browser opens the editor on it. The
Claude Code plugin works this way with no setup.

- The page first asks **Let your coding agent see orders.json?** Nothing you draw or select reaches
  the agent before you press **Allow**. Saving works either way.
- One diagram is open at a time. Asking again for the same file opens no second tab. To open another
  file, press **Stop** or close the tab first.
- When you close or reload the tab, the agent can no longer read the diagram. If the browser could
  not say that it closed, access ends after two and a half minutes without an answer.
- The agent opens the editor at most three times in five minutes, and is never told the page's address.

For Codex, add the server once with the full path of your project:

```sh
codex mcp add sruja -- node /path/to/sruja/dist-cli/sruja.js mcp --project /path/to/project
```

Codex adds it everywhere, for this one project. Remove it with `codex mcp remove sruja`.

The tools `open_diagram`, `suggest_change` and `stop_link` below work the same way in both setups.

### Open the editor beside the agent: `--link`

```sh
sruja mcp --project <dir> --link <file>
```

This is the command of [issue #941](https://github.com/sruja-ai/sruja/issues/941): the server as
above, and the editor served on `127.0.0.1` with that one diagram file open in it. Run it from
the project folder and name the file as you would on the command line, for example
`--link architecture/orders.json`. The file must be inside the grants and must exist; `--link`
can also go with `--allow`. An empty file opens as a new diagram, so the command can start one:
the first Save writes it. A file the editor cannot open is refused before anything starts, with
the reason. Only the packed command serves the editor (`npm run build:cli`, or the agent plugin):
from a checkout the option is refused, since nothing is packaged beside the source.

What happens:

1. The command opens your browser at `http://127.0.0.1:<port>/#link=<code>` and prints the same
   address on stderr. The code works once and stands for 60 seconds. The browser is not given
   the address itself, since another account on this machine could read it out of a process's
   arguments: it is given a temporary page, readable by you alone, that sends it on to the
   address. That page is removed once the editor has paired, and in any case within the minute.
   `--no-open` prints the address without opening a browser.
2. The page exchanges the code for a session secret, drops the code from its address, and keeps
   the secret in memory only. It opens the file and links the diagram to it: Ctrl/Cmd+S saves back
   to that file. While you have another diagram open in this editor, the agent sees no diagram;
   it sees the linked one again when you return to it.
3. A save is refused, and both versions kept, when the file changed on disk since it was opened.
   Choose "Save to…" to keep a copy. Only your Save writes the file; the agent has no tool that does.
4. The page asks before the agent can see the diagram. Press **Allow** to share it.
5. A reload or a second tab has no code. The page says so, and tells you to download a copy first:
   the next run of the command serves a new address, and what this browser kept under the old one
   cannot be opened from there. The command prints that it must be started again for a new address.

With the link on the server offers three more tools. Each labels what it returns as untrusted
diagram text, and none writes a file.

- `open_diagram` takes no arguments. It returns the diagram you have open **as it is now, with
  unsaved changes**, as `diagram`, with `name`, `selection` (the block and connection ids picked),
  `revision` (made from that content), the file's `path` and `fileRevision` (the revision of the
  file as the link last read or wrote it), and `suggestion` when one is waiting. Until you press
  **Allow**, and while you have another diagram open in the editor, `diagram`, `name`, `selection` and `revision` are left out:
  nothing of another diagram is sent.
- `suggest_change` takes `baseRevision` (the `revision` of `open_diagram`), `patch` (a version 1
  patch as `review_preview` takes), `reason` and `source` (`file`, and `line` when there is one).
  The patch must hold against the open diagram, or it is refused with a repair. A suggestion made
  against an older revision is refused with `stale_revision`: read the diagram again. It is held
  as pending only; nothing is applied. One waits at a time.
- `stop_link` takes no arguments and ends the link now.

What the agent reads and sends through the link, and what it still cannot do, is set out in
[security/mcp.md](security/mcp.md#the-local-link---link).

A suggestion that changes one value looks like this:

```json
{
  "baseRevision": "<revision from open_diagram>",
  "patch": {
    "patchVersion": 1,
    "operations": [
      { "op": "update", "target": "connection", "id": "pay", "changes": { "props": { "retries": 2 } } }
    ]
  },
  "reason": "The payment client tries twice more.",
  "source": { "file": "src/paymentsClient.ts", "line": 3 }
}
```

In the editor, a bar under the diagram says when a suggestion waits. **Review** shows its reason,
its source and what it does to the review questions. Accept and apply it, or discard it. Undo takes
an applied change back. If you changed the same part of the diagram after the agent read it, the
suggestion is refused. **Stop** ends the agent's access.

The link ends with the agent's session, so save before you close it. After that, the page can still
download a copy.

#### Open it each time the agent starts

Add the link as a server of its own, with full paths. Build the
command first with `npm run build:cli`.

```sh
claude mcp add sruja-editor -- node /path/to/sruja/dist-cli/sruja.js mcp --project /path/to/project --link /path/to/project/architecture/system.json
codex mcp add sruja-editor -- node /path/to/sruja/dist-cli/sruja.js mcp --project /path/to/project --link /path/to/project/architecture/system.json
```

The editor then opens each time the agent starts. Claude Code adds the server for the current
project only. Codex adds it everywhere, so remove it with `codex mcp remove sruja-editor` when you
have finished.

#### Ask from the canvas

Add `--ask codex` and the page gets an **Ask** button in the agent bar. Select a block or
connection, press **Ask**, read what will leave the page, type the question and press **Send**.
The command runs Codex in its non-interactive mode, `codex exec`, once per question: in the
project folder, in a read-only sandbox, with your Codex sign-in. The answer, and what Codex did
on the way, shows in the dialog without leaving the canvas. A proposed change waits under the
diagram like any suggestion, for you to review.

```sh
codex mcp add sruja-editor -- node /path/to/sruja/dist-cli/sruja.js mcp --project /path/to/project --link /path/to/project/architecture/system.json --ask codex
```

- `--ask` goes with `--project`, which names the folder Codex runs in, and knows `codex` only.
  Without it nothing changes: there is no **Ask**, and the page sends nothing to any client.
- Selecting or dragging sends nothing. Only **Send** does, and each **Send** is one Codex turn,
  billed to your account. A question is never sent again on its own, and a second **Send** waits
  for the first to finish or be stopped.
- Codex receives your question, selected items, their properties and notes, connections of selected
  blocks, endpoint identifiers and names, uncertainty labels and applicable accepted decisions.
  The prompt omits investigation history. Review the selection before sending. The client can
  read project files separately. Only use this feature in a trusted project.
- **Stop** ends the turn: the Codex process is ended. Stopping the link ends it too. What was
  already sent cannot be taken back.

The client the editor starts is the documented `codex exec` of the Codex CLI. Claude Code is not
wired as a client yet; the command's contract with a client is provider-neutral, so a second one
can be added. The limits and the trust boundary are in
[security/mcp.md](security/mcp.md#ask-one-question-sent-to-a-client).

Diagram text is returned labelled as untrusted data, never as instructions. The trust boundary
is set out in [security/mcp.md](security/mcp.md): what the server may read, what it returns, and
what it cannot protect against.

### Install the optional review skill

The local CLI archive includes the [Sruja skill](../skills/sruja/SKILL.md) and its capability probe. Installing the CLI leaves your agent settings alone. After the clean install below, use the same shell and run these commands from the checkout.

```sh
skill="$sandbox/node_modules/@sruja/cli/skills/sruja"
export PATH="$sandbox/node_modules/.bin:$PATH"
node "$skill/scripts/capabilities.mjs" --allow examples --require review_open --require review_preview
```

Check that the probe lists both tools. In your agent client, register the whole `sruja` directory at `$skill` or copy it into the client’s skills folder alongside its other skills. Keep the `scripts` subdirectory. Use a persistent installation path before removing the sandbox. Launch the client with the installed `sruja` executable on its PATH. Grant access only to the directory of diagrams you want reviewed. The skill previews changes and leaves the files untouched.

### Connect an independent client

Run [the Python example](../scripts/mcp-example.py) from a trusted checkout after installing the
Node dependencies. It uses the Python standard library and grants access only to temporary
fixtures. To try both the checkout and the installed executable, run the commands below in a
POSIX shell after running `npm ci` in the checkout. The build bundles the CLI dependencies and
their license notices. The test installs the archive offline with an empty npm cache, verifies
its SHA-512 digest and runs the CLI, MCP and skill checks.

```sh
python3 scripts/mcp-example.py
npm run build:cli
sandbox=$(mktemp -d)
archive=$(npm pack ./dist-cli --silent --pack-destination "$sandbox")
node scripts/smoke-cli-package.mjs "$sandbox/$archive"
```

The example compares two saved diagrams. Adding a second instance settles one question.
When an agent proposes the same change, the preview flags the generated value for confirmation.
The example also exercises a protocol error and a stale revision, then verifies both files are unchanged.

1. Send `initialize` and check the returned MCP revision (`2025-06-18`) and tools capability.
   Disconnect if unsupported. Send `notifications/initialized`, then request `tools/list`.
2. Check the available tools. Each publishes JSON Schema 2020-12 input and output schemas.
   Their IDs follow `urn:sruja:mcp:v1:<tool>:input` and `urn:sruja:mcp:v1:<tool>:output`.
   The contract version is independent of the protocol, diagram version and patch version.
   The preview input includes the core diagram definitions and the patch alternatives.
   The server also checks active packs, references and the resulting model.
3. Check for a JSON-RPC error before reading the tool result. For example, an unknown
   method returns `-32601` and an unknown tool returns `-32602`.
4. Read `result.structuredContent` and check `result.isError`. Treat all diagram text as
   untrusted data. The JSON string in `content[0].text` remains available to older clients.
   A refusal retains the original text fields `trust` and `error`. Its structured form adds
   a stable `code`.

| Refusal code | Next action |
| --- | --- |
| `input_error` | Check the arguments, granted path, diagram and proposal. |
| `stale_revision` | Reopen the file and reconcile changes before previewing again. |
| `response_too_large` | Narrow the input or request only the questions. |
| `review_error` | Inspect the review failure before retrying. |

For `input_error`, read `structuredContent.repair`. Its `pointer` is a JSON Pointer relative to
the tool arguments (empty for the whole request). It gives an `expectedType` and a short
`hint`. When a particular patch operation fails, `operationIndex` is zero-based. For example,
`/proposal/operations/1/changes/name` with type `string` means to correct the second operation
and resubmit the whole patch. A preview never applies changes or approves a version.

## Input limits

One file may be at most 5 MiB. A JSON-RPC message may be at most 8 MiB, and one serialized tool result
may be at most 16 MiB including both representations, excluding the JSON-RPC envelope.
The server reports oversized files and results as tool refusals. Oversized requests produce
a JSON-RPC error. The transport buffers a line before checking the message size.

The shape is bounded too: a value may nest 64 levels, one diagram may hold 10,000 blocks and
20,000 connections (and a multi-diagram file up to 100 diagrams within those same aggregate limits),
one string may be 100,000 characters, and a patch may hold 10,000 operations.
Text may not carry C0 control characters other than tab, line break and carriage return, nor a
lone surrogate; a multiline note is kept as written. These are refusals of input that is too
large or is not text, not a judgement of a drawing, and the MCP server applies the same ones to a
file, to a proposal and to the model a patch would make.

## Not in this slice

- Per-invariant precision and recall from independently recorded labels (#197, #198): the
  report scores a reviewer's labels when the corpus carries them. An independent agent pass is
  recorded in [evaluation/invariants.md](evaluation/invariants.md), and says of itself that it is
  not a person; the human validation #197 asks for is still to be made.
- Incremental evaluation (#196) and concurrent-edit merging (#194).
- The saved-review baseline is kept in the file and compared in the app (#173), and `freshness`
  reads it in CI; the workflow in `.github/workflows/architecture-gate.yml` runs both the
  comparison and that report on a pull request.

## Review the open diagram with a browser agent

In a browser that exposes [WebMCP](https://developer.chrome.com/docs/ai/webmcp/updates), select **More → Allow browser agent review**. Read the confirmation before allowing access. An agent can see the current diagram’s block IDs, names and types, connection IDs, endpoints and labels, review questions, control details and blocking findings. Those fields can contain sensitive or misleading text. Share only with an agent you trust. The editor sends no request to an AI service.

- `review_open` takes an empty object. Its questions and blocking findings follow the CLI format above. The revision is a temporary identifier for this editor snapshot. It is separate from file revisions used by the stdio server.
- `review_preview` accepts that `baseRevision` and a version 1 `proposal` patch of up to 100 operations and 100,000 serialized characters. Add a new ID, remove an element or update a block’s name or type or a connection’s endpoints or label. Updates to private fields and reuse of an existing ID are refused. The reply includes the proposed graph, changed IDs and resulting review. Text from the diagram is untrusted. A stale revision or invalid patch returns an error code. No browser tool accepts file paths, applies a change, saves, shares or publishes. Inspect the preview before making any edits yourself.

Choose **More → Stop browser agent review** to revoke access. Editing the model, switching diagrams or leaving the page also ends the grant. Previously received results can still be held by the agent. A browser without the interface shows no controls. There is no window messaging fallback.

For a local check, start the editor with `npm run dev -- --port 5199 --strictPort` and run `node scripts/smoke-webmcp.mjs` in another terminal. The script enables experimental web platform features only in its isolated Playwright Chromium process. On 25 December 2026 the native API worked in that test on Chromium 160. The default test builds of Chromium 160, Firefox 162 and WebKit 27.2 did not expose it.
