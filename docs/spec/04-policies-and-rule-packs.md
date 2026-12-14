# Policies and rule packs

> Sections referred to by name are listed per file in `README.md`.

## Rule engine

A rule is a pure function over the model that returns zero or more findings. Keep rules one file each, beside an index that registers them: in `src/rules/` for Phase 1 and, from Story 2.1, in the core pack's folder like every other pack's. Each finding has this shape:

```ts
type Finding = {
  ruleId: string;
  packId: string;          // the pack whose rule asked
  severity: "info" | "warn" | "high";
  targetId: string;        // node or edge id
  question: string;        // the review question to ask
  why: string;             // one or two sentences of reasoning
  suggestion?: string;     // a block or property change that would resolve it
};
```

Implement these first five rules, each with a unit test that covers a firing case and a non-firing case:

1. **no-timeout**: a sync edge with `timeoutMs` null. Question: what happens when the downstream hangs?
2. **single-instance-service**: a service with `instances` of 1 that has incoming edges. Question: what happens when this instance dies?
3. **db-no-replica**: a database with `replicas` of 1. Question: what happens if the primary fails?
4. **db-no-cache**: a database with incoming sync edges from services and no cache connected to those services. Question: what happens at ten times read traffic?
5. **retry-without-breaker**: an edge with `retries` above 0 and `circuitBreaker` false. Question: what happens when retries pile onto a struggling dependency?

Findings recompute on every model change. A user can dismiss a finding, which stores `ruleId:targetId` in `dismissed`.

## Packs and the healthcare compliance pack

**Scope note:** Phase 1 ends at the core pack. Everything in this section is phase two, to be built after the core canvas, rules and undo are working.

The core app ships with a generic cloud backend pack. Everything domain-specific, including block palettes, properties and rules, lives in packs that users switch on or off. The first extra pack to build is a healthcare compliance pack, because it shows value inside a healthcare company immediately.

### Why compliance is the first pack

The sponsor use case is a healthcare centre of excellence that deals with ethics and India's Digital Personal Data Protection Act (DPDP). A design review that asks the right data-flow questions before anything is built is easy to demonstrate and easy to value. The pack is guidance only. It is not legal advice and does not check or certify compliance. Its job is to bring privacy and ethics questions into the design stage, as a before-thought and not an afterthought. Rules may link to a source for orientation, but nobody should treat a clean result as a compliance sign-off.

### What a pack contains

A pack is one folder or one JSON file with a manifest, and may contain any of these parts:

1. **Manifest:** id, name, version, author, description, licence, and the packs it depends on.
2. **Palette:** block types with label, icon, colour, category, default properties, and the property schema for each type.
3. **Property extensions:** extra properties added to existing core types, such as a data classification on a database.
4. **Rules:** each with id, severity, applies-to types, a condition (which may be left out when the rule asks about every block it applies to), a question, a why, and an optional suggestion.
5. **Suggestions:** weighted links between block types that drive the context-aware palette.
6. **References:** optional links from a rule to the source clause or guideline it comes from.

Packs are plain data first. Simple rules are declarative conditions over the graph. A rule that needs more logic can be written as a TypeScript function inside the pack's folder, which is safe because every pack is reviewed and shipped with the build. A pack may only read the model and return findings, and must never touch the DOM or the network.

### Example manifest

```json
{
  "id": "healthcare-india",
  "name": "Healthcare and DPDP compliance",
  "version": "0.1.0",
  "requires": ["core"],
  "palette": [
    { "type": "patientRecordStore", "label": "Patient record store", "category": "Data",
      "extends": "database",
      "defaults": { "dataClass": "sensitiveHealth", "encryptedAtRest": false, "retentionDays": null } }
  ],
  "rules": [
    { "id": "hc-no-consent", "severity": "high",
      "appliesTo": ["patientRecordStore"],
      "question": "Where is consent captured for the data stored here?",
      "why": "Processing personal data generally needs a lawful basis such as consent.",
      "ref": "DPDP Act, consent provisions (verify clause with legal)" }
  ]
}
```

### Properties the compliance pack adds

| Applies to | Property | Meaning |
| --- | --- | --- |
| node | dataClass | none, personal, sensitiveHealth, anonymised |
| node | region | where the data is stored and processed |
| node | encryptedAtRest | boolean |
| node | retentionDays | number or null |
| node | deletionSupported | boolean, can data be erased on request |
| node | accessControlled | boolean, role-based access exists |
| node | auditLogged | boolean, access is logged |
| edge | dataCarried | which data classes cross this edge |
| edge | encryptedInTransit | boolean |
| edge | crossBorder | boolean |
| edge | consentBasis | consent, legitimateUse, other, unknown |
| node | thirdParty | boolean, processed by an outside vendor |

### First compliance rules

1. **Unencrypted sensitive data at rest:** a node holding sensitive health data with encryption at rest off. What protects this data if the storage is accessed directly?
2. **Unencrypted data in transit:** an edge carrying personal data without encryption in transit. Can this data be read on the wire?
3. **No retention period:** a node holding personal data with no retention period. When is this data deleted, and who decides?
4. **No deletion path:** personal data stored where deletion is not supported. How would an erasure request be fulfilled?
5. **Unknown consent basis:** an edge carrying personal data with an unknown consent basis. Where is consent captured for this flow?
6. **Third-party processor:** personal data flowing to a third-party node. What agreement and safeguards cover this processor?
7. **Cross-border transfer:** an edge marked cross-border that carries personal data. Is this transfer permitted, and under what condition?
8. **No access control or audit log:** a personal data store without access control or without audit logging. Who can read this, and how would misuse be detected?
9. **Sensitive data in a cache or queue:** health data in a block that is usually less protected. Is this block covered by the same controls?
10. **AI use of patient data:** a model or analytics block fed by sensitive health data. Is the purpose covered, and how is bias and explainability reviewed?

The last rule is the ethics hook: it can grow into a small ethics pack covering fairness, human oversight and transparency questions.

### Guidance-only wording

- Findings are phrased as questions to think about, never as violations or failures. Use headings such as "Questions to consider", not "Compliance errors".
- Never show a score, a pass or fail badge, or the word "compliant" anywhere in the UI or in exports.
- The healthcare pack shows a short fixed notice: "Design prompts only. Not legal advice. Confirm requirements with your legal and compliance team."
- The `ref` field on a rule is optional and is for orientation only. A rule is valid without one.
- Exports that list answered questions are labelled as design notes, not as an audit or compliance record.

### Pack selection in the UI

- A packs menu lists installed packs with a toggle for each. Core is always on.
- Active packs are saved in the diagram file, so a reviewer opening it sees the same rules.
- Findings are grouped by pack, and each finding shows which pack raised it.
- The palette shows blocks from all active packs, grouped by category.
- Packs are part of the build, in a folder in the repository. The packs menu lists them, and a pack is loaded lazily with a dynamic import only when the user switches it on, so the app stays small. There is no loading from files or URLs. New packs are added through pull requests, which keeps their code reviewed.

### Extending the palette

A custom palette is just a pack with block types and no rules. A user adds a block type by declaring its label, icon, colour, category, default properties and a property schema. The inspector panel builds its form from that schema, so no UI code is needed. Rules can then target the new type by name or by a shared tag such as `stores-data`, so one rule applies to every block that carries the tag.

### Changes to the model for packs

- Add `packs` at the top level of the diagram JSON, listing the active pack ids and versions, in line with the top-level keys in Naming and model conventions.
- Node `type` becomes a string that resolves against the active palettes. Unknown types show as a generic block with a warning, so a file never fails to load.
- Node and edge `props` are validated against the schema from the pack that defines each property.
- Findings include `packId`, so the findings panel can group and filter by pack.

### Build order for packs

1. Refactor the core palette and the five core rules into a built-in `core` pack that uses the same manifest format as any other pack.
2. Add a pack registry that loads, validates and activates packs, and builds the palette and inspector forms from them.
3. Add the packs menu with per-pack toggles, and save active packs in the diagram file.
4. Implement the declarative rule evaluator, with TypeScript functions for rules that need more logic.
5. Build the healthcare-india pack with the ten rules above. A rule's `ref` is optional and is for orientation only: add one where a source is known, worded to be confirmed with legal, and leave it out where none is.
6. Load each bundled pack lazily with a dynamic import when it is switched on, validating its manifest and showing a clear error if it is malformed.

### Acceptance criteria for packs

- Turning the healthcare pack on adds its blocks and properties to the palette and inspector, and its rules start producing findings.
- Turning it off removes them without losing the diagram, and the blocks fall back to generic with a warning.
- A new pack, added as a folder under `src/packs/` with its manifest, works without any change to the core code.
- A malformed pack shows a clear error and never breaks the app.
- Every compliance rule shows its question and its why, plus a source reference where one exists. The healthcare pack shows the guidance-only notice, and no screen or export uses the words compliant, pass or fail.

### Open questions for the compliance pack

- Which DPDP provisions and ethics guidelines are worth linking as orientation references? Colleagues in legal and compliance can suggest these, but the pack does not depend on them.
- Which other regimes matter for the same pack structure, such as clinical data standards or hospital security policies?
- Should an exported review include the list of answered questions as design notes, clearly labelled as not an audit record?

## Optional JSON policies and coverage

**Status:** proposed on 13 December 2026, and built on 14 December 2026 — the pack format it waits
for exists, and the owner asked for it. What was built is in [What was built](#what-was-built); the
format as it is now is written in [docs/policies.md](../policies.md).

A policy is a rule pack that is only data. A user can run a diagram against one or more policies and see coverage with suggestions. The feature is entirely optional: drawing, flows and the built-in rules work without it.

### Decided

- A policy is strictly a JSON document. It contains no code.
- Anyone can write and publish one, for example through GitHub or npm.
- Policies accepted into this repository by pull request are the standard policies.
- Users pick which policies to run. Results show coverage and suggestions.
- The project is open source. Others may build commercial versions.

### Where this differs from earlier sections

- The packs section bundles packs with the build and loads nothing from files or URLs. Imported policies are an exception, limited to data-only JSON.
- Packs may include TypeScript functions. Imported policies may not.
- Coverage is advisory. Never show a grade, a pass or fail badge, or the word "compliant".

### Proposed (confirm before building)

- Sources: standard policies listed in an index file in the repository, a local file import (private policies stay in the browser), and a pasted URL.
- A "Check against a policy" button opens a picker showing name, description, maintainer, version, source and rule count.
- Results per policy: how many checks the diagram addresses, each open question with why it matters and a suggested fix.
- A user can mark a check as not applicable, with a written reason.
- Validate files against a versioned JSON schema and show a clear error for a bad file.
- Label community policies as not legal advice.

### Example policy file (illustrative)

```json
{
  "schemaVersion": 1,
  "id": "dpdp-basics",
  "name": "DPDP basics",
  "version": "0.1.0",
  "maintainer": "example-org",
  "description": "Design questions about personal data.",
  "rules": [
    {
      "id": "no-retention-period",
      "severity": "warn",
      "appliesTo": ["database"],
      "when": { "property": "retentionDays", "equals": null },
      "question": "When is this data deleted, and who decides?",
      "why": "Data kept without a limit increases exposure.",
      "suggestion": "Set a retention period."
    }
  ]
}
```

### Acceptance criteria (proposed)

- A valid policy file imports and runs with no change to the code.
- An invalid file shows a clear error and leaves the diagram unchanged.
- Nothing in a policy file is executed, and its text is shown as plain text.
- Removing a policy removes its findings and keeps the diagram.

### Open questions

- How is coverage counted when a check does not apply to any block?
- The healthcare pack says never to show a score. Is a count such as "7 of 10 addressed" acceptable there?
- Is loading from a URL or npm needed at first, or is file import enough?

## What was built

Built on 14 December 2026, the acceptance criteria as proposed:

- **A policy reads clean or not at all.** `src/io/policy.ts` reads a policy against schema version
  1 and says each problem in plain words. A rule that carries code — an `evaluate` key — is
  refused, with a word about it: a policy is only data, and nothing in it runs.
- **It runs with no change to the code.** The policy becomes a pack with no palette, and the
  engine every pack uses runs its checks; findings carry the policy's id.
- **The sources proposed are there.** Two standard policies — DPDP basics and Reliability basics —
  are JSON files under `src/packs/policies/`, listed in the index and accepted by pull request.
  A file import keeps a private policy in the browser, and an address is fetched and read as text.
- **The picker says what each policy is**: name, description, maintainer, version, source and
  check count. **Check against a policy** is under More.
- **Coverage is advisory.** Per policy: how many checks the drawing addresses as it stands, and
  each check with something to answer, with why it matters and a suggested fix, in the names of
  the drawing. A check that is not for this drawing is put to one side, with a written reason, and
  can be brought back. No score out of a total is drawn anywhere: the sheet says how many of its
  checks the drawing addresses, in words.
- **Removing a policy removes its findings and keeps the diagram**: what the sheet says is worked
  out from the drawing each time, and nothing of it is kept in the file.
- The two open questions were answered as the proposal leans: a count of checks addressed is said
  in words, since a score out of a total reads as a grade; and loading from a URL is there, since
  it is one `fetch` and the file import was not enough to share a policy.

## Review comments

**Scope note:** this is a Phase 2 feature. Build it as the last story of Phase 2 (Story 2.8 in the Delivery plan), after the packs work.

Comments let reviewers leave notes on any part of the diagram during a review, and let the author resolve them later. They are file-based: comments live inside the diagram JSON, so the file carries its own review history. This deliberately avoids accounts, a backend and real-time sync. Longer discussion happens in Slack or whatever chat the team already uses. The tool holds the decisions and open questions, not the conversation.

### Why file-based

- No backend, no sign-up, and nothing to host, which keeps the zero-friction promise.
- The file travels through git, email or a shared drive, and comments diff like any other change.
- Comments stay attached to the exact block, arrow or finding they are about, so the decision is never separated from the thing it refers to.

### What a comment is

- **Target:** a node, an edge, a finding, a flow step, or the whole diagram.
- **Text:** plain text, with a short length limit to keep comments focused.
- **Author:** a display name typed by the user. There is no authentication, and the tool must not imply the author is verified.
- **Timestamp:** when the comment was written.
- **Status:** open or resolved, with an optional resolution note, such as "accepted risk, vendor guarantees failover".
- **Replies:** a short list of replies on a comment, each with its own id, author, timestamp and text, kept flat with no deep nesting.

### Data model additions

```json
{
  "comments": [
    {
      "id": "c1",
      "targetType": "node",
      "targetId": "db1",
      "author": "Asha",
      "createdAt": "2026-12-05T10:15:00Z",
      "text": "Do we need a read replica before launch?",
      "status": "open",
      "resolution": null,
      "replies": [
        { "id": "r1", "author": "Asha", "createdAt": "2026-12-05T11:02:00Z", "text": "Yes, adding it in sprint 3." }
      ]
    }
  ]
}
```

If a comment's target no longer exists, keep the comment, show it under an "Orphaned comments" group, and never fail to load the file.

### User experience

- A comment mode, toggled by a button or the C key. Clicking a node, edge or finding opens a small comment box anchored to it.
- A small badge on any block with open comments, showing the count.
- A comments panel listing all comments, filterable by open or resolved, and by author. Clicking one selects its target on the canvas.
- Resolve and reopen with one click, with an optional note on resolve.
- A "Who am I" name field, remembered in local storage, used as the author on new comments.
- Comments are hidden in presentation mode by default, with an option to show them.

### Rules and comments together

- A finding can be dismissed with a reason, and that reason is saved as a resolved comment on the finding. This gives a reviewable record of why a question was set aside.
- The findings panel shows a small marker on findings that have comments.
- Guidance-only wording still applies. Comments on compliance findings are design notes, never a compliance record.

### Merging comments from several reviewers

- Each comment has a unique id, so files from different reviewers can be combined without losing any.
- Add an import comments from another file action. It reads a second diagram file, adds comments whose ids are not already present, and merges replies by id. It never changes the model, the layout or the packs.
- Show a short summary after merging, such as three new comments and two new replies added.
- This gives a simple review loop without a server: the author sends the file, each reviewer adds comments and sends it back, and the author merges them all.

### Build order

1. Add comment types and the `comments` array to the model and schema, with validation.
2. Add the author name setting and the comment box on nodes and edges.
3. Add the badges and the comments panel with filters and click to select.
4. Add resolve, reopen and resolution notes.
5. Link findings and comments, including dismiss with a reason.
6. Add the orphaned comments group.
7. Add import comments from another file, with the merge summary.
8. Add tests for merging, orphaned targets, and round-tripping comments through JSON download and upload.

### Acceptance criteria

- A user can add a comment to a block in two clicks and see a badge appear.
- Comments survive reload and a JSON download and upload round trip.
- Resolving and reopening works, and resolved comments can be hidden.
- Deleting a commented block keeps its comments, shown as orphaned.
- Merging a second file adds only new comments and replies, with no duplicates, and leaves the model untouched.
- Dismissing a finding records its reason as a comment.

### Out of scope

Real-time collaboration, live cursors, notifications, mentions, user accounts, permissions, and a server. If teams later ask for live review, treat that as a separate project that adds a backend, and keep the file format as the source of truth.

### Open questions

- Should comments be stored in the same file as the diagram, or in a separate sidecar file so that the model diffs stay clean?
- Is a plain author name enough for your team, or do you need something that identifies reviewers more reliably, such as an email address?
- Should resolved comments be kept forever, or can an author archive them out of the file?
