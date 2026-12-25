# Review a set of local extension files

The [Team archive example](../company-extensions.md) combines a custom database type, a resource mapping and two advisory policies. Its [version 1 lock](../examples/team-archive.lock.json) gives a reviewer one place to check which files belong together. It is a prototype for local review. The editor, CLI and MCP still read the individual files. They do not install packages, fetch dependencies or enforce this lock.

## Reproduce the review

From a trusted checkout with dependencies installed, run the following command offline.

```sh
npm run test -- cli/src/extensionLock.test.ts cli/src/teamArchive.test.ts src/io/teamArchive.test.ts
```

The first suite checks the [lock schema](extension-lock.schema.json), exact bytes, declared versions, maintainer, embedded library, mapping properties and policy controls. It reads a fixed list of repository fixtures. The other suites compare browser, CLI and MCP findings, including target IDs, explanations, source controls, environment boundaries and partial inventory. They apply the same library twice and roll an upgrade back. The tests exercise the browser’s data layer. Use the [guide](../company-extensions.md) for the interactive steps.

## Compatibility rules for a reader

1. Read only the files the user selected. Match a lock entry to exactly one granted file by its simple filename. Check filenames and profile IDs for uniqueness separately, including across versions. JSON Schema catches only identical array entries. Refuse collisions, missing files, paths, symlinks, remote references, executable fields and unsupported versions. Do not interpret imported names or text as instructions. The schema bounds the list to 20 profiles. Apply the size, depth and count limits of each underlying reader before accepting content.
2. Compare lowercase SHA-256 over the original bytes before parsing. A line ending change counts. For this example the core pin covers the checkout’s `src/packs/core/manifest.ts` only. It cannot attest to the entire implementation. Keep the checkout revision with the review. The maintainer field records attribution and conveys no permission or proof of authorship.
3. Match the diagram format, library ID and version, mapping ID and version, and each policy ID and version. Resolve types within the pinned library and core pack. Run the [library checks](../block-library.md) before applying anything. A conflicting type, cycle, missing parent, unsafe property or incompatible mapping blocks adoption. Keep the original files and surface the affected input. Never silently combine profile versions.
4. Apply the [resource mapping](../resource-inventory.md) only to a separately selected inventory. The lock excludes observations and credentials. Compare provider, scope, kind and external ID. A partial inventory cannot establish removal. Inspect each suggested value and its source before accepting it.
5. For agent work, read the current revision with `review_open` and pass that exact revision to [review_preview](../cli.md#propose-evidence-as-an-agent). Reopen after a stale response. Proposed evidence carries the agent and revision. Ordinary edits use the generic agent proposal label. A person records a separate decision, rationale and expiry for any exception. Check the access and restore questions independently. Keep private evidence at its source and record whom to ask.
6. Save a separate copy before adopting an upgrade. Open the diagram offline without its library and confirm the embedded definitions, links, decisions and observations remain. Reapply the previous version to roll back the library. Restore the saved copy to roll back the entire review. Decline a write if the reader cannot preserve unavailable content. A lock mismatch requires a new review before updating the pins.

A lock describes the inputs of a review. It cannot certify deployment state, authenticate a reviewer or grant access to a resource.
