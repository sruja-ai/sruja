# The diagram file

A standalone diagram is one JSON file. Related diagrams can be exported together as a bundle.
Files are kept in the browser as you work, and can be downloaded and uploaded again unchanged
up to 5 MiB (5,242,880 bytes). Older files above this limit no longer open
in the editor. Keep the original and reduce or split a copy before opening it.

This page describes what a diagram file contains, how the editor opens it, and what the CLI
checks. Start with the version and envelope, then use the topic headings to find fields.

## Version 1 standalone diagram

```json
{
  "version": 1,
  "nodes": [
    { "id": "user1", "type": "user", "name": "Customer", "props": {} },
    { "id": "app1", "type": "client", "name": "Shop app", "props": {} },
    { "id": "svc1", "type": "service", "name": "Orders API", "props": { "instances": 1, "stateless": true, "autoscaling": false } },
    { "id": "db1", "type": "database", "name": "Orders DB", "props": { "replicas": 1, "backups": false, "stateful": true } },
    { "id": "note1", "type": "note", "name": "Who owns the replays?\nAsk on Tuesday.", "props": {} }
  ],
  "edges": [
    { "id": "e1", "from": "svc1", "to": "db1", "props": { "call": "sync", "interaction": "read-write", "protocol": "sql", "timeoutMs": null, "retries": 0, "circuitBreaker": false } },
    { "id": "e2", "from": "user1", "to": "app1", "props": { "call": "sync", "timeoutMs": null, "retries": 0, "circuitBreaker": false, "interaction": "uses" } }
  ],
  "layout": { "user1": { "x": 40, "y": 180, "w": 200, "h": 64 }, "app1": { "x": 320, "y": 180, "w": 200, "h": 64 }, "svc1": { "x": 600, "y": 180, "w": 200, "h": 64 }, "db1": { "x": 880, "y": 180, "w": 200, "h": 64 }, "note1": { "x": 320, "y": 320, "w": 200, "h": 64 } },
  "dismissed": ["core-no-timeout:e1"],
  "dismissalNotes": { "core-no-timeout:consider:A synchronous call with no timeout waits as long as the downstream takes to answer.:Set a timeout on this connection that is shorter than your own caller waits, and decide what you return when it trips.": "Accepted risk: internal only" },
  "comments": [{ "id": "c1", "target": "db1", "author": "Asha", "at": "2026-12-13T10:15:00Z", "text": "Do we need a read replica before launch?" }],
  "packs": [{ "id": "core", "version": "1.0.0" }, { "id": "healthcare-india", "version": "0.1.0" }]
}
```

## Version 2 multi-diagram bundle

Each bundle entry wraps a version `1` model. This copyable example shows the exported envelope shape:

```json
{
  "version": 2,
  "systems": [],
  "diagrams": [
    { "id": "d1", "name": "Orders", "model": { "version": 1, "nodes": [], "edges": [] } }
  ]
}
```

The outer `systems` list can hold system records, and diagram entries can also carry `systemId`
and `parent`. The parser recognizes a bundle by its `diagrams` array. Version `2` is the bundle
envelope version, not a standalone diagram version. There is no automatic migration. An unsupported
diagram version is refused before anything changes. Keep the original, then use a supporting release
to upgrade a copy or restore a version `1` backup. The CLI exits `2` on unsupported input.

## Basic structure and display

- `nodes` and `edges` say what the system is. `layout` says where each block sits, so a reload puts
  everything back where it was.
- `blocks` lists custom block types defined by this drawing. A diagram can define at most 20.
  Each entry has a type id, a core type it extends, a label, icon, one of twelve colors, category,
  defaults and up to eight custom properties. If the limit is exceeded, the whole file is refused.
  A type originally added from a library is copied into this `blocks` list, so the diagram carries
  its definition without the library file. If the type is absent from both this list and the active
  packs, it remains a plain block until a pack defining it is available.
- `blockShapes` maps a custom type id to its outline, for example `{ "paymentLedger": "cylinder" }`.
  The choices are `cylinder`, `hexagon`, `pill` and `document`. The default card and empty maps are
  omitted. A type with no entry inherits the outline of the custom type it extends, if it has one.
  An unknown value is kept, shown as a card and reported with a warning. Earlier versions open
  the diagram, draw cards and keep the map when they save it.
- `blockSources` says which [block library](block-library.md) a type in `blocks` came from, by the id
  of the type: `{ "library": id, "name": name, "version": version, "checksum": checksum }`.
  The types themselves are always in `blocks`, so the diagram opens without the library file.
  The checksum is of the type as it was added. A type changed since then counts as the diagram's
  own, and adding the library again does not replace it. A malformed entry is left out with a
  warning, and removing a type removes its entry.
- `props` is open. Which properties a block or connection has, their types and defaults come from
  the pack that defines them. `src/model/schema.json` documents the core pack: `user`, `client`,
  `service`, `job`, `database`, `fileStore`, `cache`, `queue`, `loadBalancer`, `externalSystem`,
  `group`, `note`, `apiGateway`, `cdn`, `eventLog`, `identityProvider`, `searchIndex`,
  `softwareSystem`, `unclassified` and `core.general`.
- `packs` lists core first, then every other pack the diagram was drawn with. If a listed pack is
  unavailable, its blocks can still open as plain blocks, but the CLI refuses to review against a
  pack that is missing.
- `challenge` is optional: the id of the challenge the diagram was opened from, such as
  `"one-of-everything"`. It is kept so the Challenge tab comes back after reload, download and
  upload. An unknown challenge id stays in the file and opens without that tab.
- `level` is optional and names the C4 view: `system-context` shows the system and its surrounding
  people and systems, `containers` shows the parts that make up the system, and `components` shows
  the parts inside one container. An unknown value is left out with a warning when the file opens.
- `layers` lists stages or concerns, such as ingestion and storage, in display order. A layer can
  be `{ "id": "storage", "name": "Storage", "order": 2, "orientation": "column" }`; a block
  names it with `"layer": "storage"`. A reference to a missing layer is ignored with a warning.
- A group is a block of type `group`. Its `props.kind` can be `region`, `zone`, `cluster`, `project`,
  `network`, `team` or `generic`. A block sits inside a group by naming it in `parent`, and its
  position is relative to that group. Groups come before the blocks inside them.
- A block type that no active pack defines is retained as a plain block. This lets a file remain
  visible when its defining pack is unavailable.

## Review settings and results

- `dismissed` lists review questions put aside, each written `ruleId:targetId`. `dismissalNotes`
  gives a reason by question key when one was entered.

## Policies and saved review records


- `policies` lists the policies applied to the diagram, each a whole policy file: `schemaVersion`, `id`, `name`,
  `version`, `maintainer`, `description` and `rules`. Their questions join the review under the name and version
  of the policy. `turnsOff` lists the ids of advisory questions of other packs that are then not asked. A policy
  cannot raise an invariant or turn one off. A check may carry a `control` that says where it comes from and who
  owns it ([where a check comes from](policies.md#where-a-check-comes-from)); one written wrong does not keep the
  policy out of the diagram. The diagram holds its own copy, so it does not change when the
  file it came from does. Ten at most. One that does not read is left out with a warning.
- `policyRecords` is an optional list of evidence and decisions about the checks of policies. Each record names
  the `policy`, the `check` and the one block or connection it is about (`target`), and has a fingerprint of them in
  `about`. [Evidence and decisions](policies.md#evidence-and-decisions) has the fields. The list is kept exactly as it was
  written. A record that does not read stays in the file, is not used and is reported when the file opens in the app, with a
  warning that never repeats its content. A record stays when its policy, check or target is gone, and no new block or
  connection gets the id of a target that a record names. When blocks move to a diagram of their own, their records move
  with them, and each policy those records name is in both diagrams. A copied block takes no records along. Records go with the diagram in a downloaded file. A shared copy
  leaves them out unless **Include evidence and where values came from** is chosen, since they name people and private pages.
  App versions from before this list keep it but do not reserve the id, and leave the records behind when a block moves.
- `comments` carries the words left beside the drawing, each pinned to a block, a connection or a
  question by its `target`, with who wrote it and when. A comment whose target is gone stays, and is
  listed apart as belonging to nothing. A comment carries its author's name — worth knowing before a
  link is sent.
- In the core pack a connection's `timeoutMs` is a number of
  milliseconds, `null` while none has been chosen yet, or `0` to say there is none on purpose: the
  review asks about a hanging call gently in the first case and firmly in the second.
- What a connection does is its `interaction`: `call` (asks and waits for an answer), `sends` (a
  message or an event), `takes` (messages or events as they come, drawn with the arrow from the
  queue to the one that takes), `reads`, `writes`, `read-write`, `stream` (sound, picture, telemetry
  or tokens: a flow that goes on while the connection is open), `uses` (what a person does with an
  app on their own device), `depends` (the one at the tail needs the one at the head, as two parts
  of one program do) or `implements` (the one at the tail is the working of what the one at the head
  offers). `protocol` says how it is carried: `http`, `grpc`, `websocket`, `udp`, `sql`, `file` or
  `other`. `call`, `sync` or `async`, says whether the one at the tail of the arrow waits. It is
  written by the app beside `interaction`, for a version that reads only it; a file that has only
  `call` opens as `sends` where it said `async`, and as `call` where it said `sync`. A line that
  does not wait is drawn dashed.
- An explicit `interaction: "unspecified"` leaves out the `call` property. The editor draws a dotted
  line and skips checks that require a synchronous call. Older files with neither field still default
  to a synchronous call.
- `retries` on a connection is optional. The review reads a missing count as `0`, so existing version 1
  files open and pass as before. A comparison keeps the two apart: `0` is a decision, a missing count
  is unknown. Opening, saving and exporting never write the default into the file. A connection drawn
  in the editor stores `0` from the start, which counts as recorded.
- A connection can say it is `idempotent`: that arriving twice does the same as once. Nothing is
  stored for it until someone says so, so a connection that does not say it has no such key.
- A block can carry the numbers it is sized with, and what it asks of whoever reaches it. Each is
  optional and nothing is stored until it is given, as with `idempotent`:
  - `requestsPerSecond`, a whole number — what reaches the block at the peak it is sized for.
  - `dataSizeGb`, a number — how much a store holds, in gigabytes, once it has grown.
  - `availabilityTarget`, a number to three decimals — how much of the year the block is up: `99.9`.
  - `access`, `open`, `account` or `internal` — anyone, a signed-in account, or only parts of this
    system.
  - `tenancy` on a store, `single-tenant` or `multi-tenant` — whether the data here is kept apart
    per customer.
  A connection can carry `latencyTargetMs`, a number — what the call takes at the 99th percentile,
  everything it waits for included. The review reads these: the rate against one instance, a chain
  of latency targets that promises more than its head, an availability target on one copy, a door
  whose access is unsaid, a store open to anyone, and the tenancy of a store several services
  write. The timeout, the retries and the breaker are asked of a call that waits, and of nothing
  else; a stream keeps its timeout, which says how long it may send nothing.
- A block of type `note` is words beside the diagram, and its `name` is its text. Line breaks in it
  (`\n`) are kept. A note is drawn in the picture, left out of Mermaid, joined to nothing, and asked
  about by no rule. It can have a `parent` group and a place in `layout`, like any block.
- A connection can also carry `label`, a few words shown on it, and `line`, how it is drawn: `straight`, `curved` or `angled`. The usual way, `smooth`, is left out.
- Keys this version does not know are kept as they are, so a file from a newer one loses nothing
  here.
- A file is checked before anything changes. If it is not a diagram, nothing is touched and the
  message says what is wrong, for example `…props.retentionDays: must be integer or null`.
- A reference to something the file does not have is not a reason to refuse it. A connection to a
  block that is not there is left out, and so is a `parent` that is missing, is not a group, names
  the block itself or loops; the block then sits at the top level. The rest opens, and a message
  says what was left out.
## Linked diagrams and flows

- A block or a group can open another diagram with `"opens": "d_3f9a"`, the id of a saved diagram.
  A marker on it opens that diagram, and the header there shows the way back. A block with
  `"standIn": true` only stands for a block drawn in full in the diagram it opens, as one does that
  comes from beginning a diagram from a block or from moving blocks out to one. The rules do not ask
  about a stand-in. The newer form names that block: `"standIn": { "diagram": "d_top", "block": "api" }`.
  Its name and type follow the block it stands for; its place, size and connections stay its own.
  An older `"standIn": true` is given that form when its diagram is opened, if the diagram it opens
  holds exactly one block of the same name. When the original is gone, the stand-in keeps the last
  name it had and its marker is drawn hollow.
- Beside the inside, a block can carry named views: `"views": [{ "label": "Deployment",
  "diagram": "d_7c21" }]`. Each names another diagram that says this block differently — a
  deployment, a batch process, a request flow — by a label of a word or three and the id of a saved
  diagram. Views are ways in, not structure: nothing counts them as depth, the tree rules read only
  `parent`, and a diagram that hangs from the same block as the inside must be named here (or be the
  one `"opens"` names) to stand. A view whose diagram is removed is taken out of the list, and the
  list goes with the block when it would be left empty; a paste never carries one. A file that names
  no views never gains the key.
- A file can hold several diagrams, when blocks in one open others. One saved alone is the file
  above, unchanged. Otherwise it is `{ "diagrams": [{ "id": "d1", "name": "Ingestion", "model": { … } }, …] }`:
  the diagram saved, then every diagram its blocks open, down the line. A file of several opens
  whole or not at all. Each diagram in it is given a new id in this browser, and every `opens` and
  every `standIn.diagram` is pointed at the new one, so nothing already kept is overwritten. An
  `opens` that names a diagram
  that is not there, from a diagram saved alone or from one removed, is kept: the marker is drawn
  hollow and the inspector says so.
- `flows` lists the scenarios of the diagram. Each has an `id`, a `name` and its `steps`. A step is
  `{ "id": "s1", "type": "message", "caption": "The app sends the event to Pub/Sub.", "edge": "e1" }`:
  its kind, a line to read, and what it marks on the canvas, by id. `edge` sends a dot along one
  connection and lights both of its blocks; `nodes` lights other blocks; `failedNodes` shows blocks
  as out of action; `actor` is who acts, shown with the line; `parallel` holds steps that play at
  the same time. A step with `"into": true` goes into the diagram that a block it lights opens (up to
  three levels deep); subsequent steps belonging to that child diagram carry `"diagram": "<id>"`, and
  a step ending a child visit carries `"out": true`. A step that names a block, diagram or connection
  the file does not have keeps its line and loses that mark, with a warning, and a kind this version
  does not know opens as a `note`.
  A variant is a flow with `base`, the flow it varies, and `branchAfter`, the last step it shares.
  It plays the base's steps up to that one, then its own. A scenario can be shown as a sequence of
  lifelines, under **Show as a sequence** on the Flows tab (spanning all diagrams the scenario touches,
  with a band per diagram): the sequence is read from the steps each time it is shown or kept as
  Mermaid, an SVG or a PNG, and nothing of it is written to the file.
## Context and decision records

### About and responsibilities

- A block can carry `about` (`owner`, `repository`, `docs`, `api`, `dashboard`, `runbook`): each field
  is optional and omitted when empty, never drawn in exported pictures, and never sent anywhere.
- A group and the diagram itself can carry `about` too. It is the default for what is beneath it: a
  block that names nothing for a field is answered by the nearest group above it that names one, then
  by the diagram's `about`. Each field resolves on its own — a block can override its runbook while
  inheriting its owner — and a sibling never supplies what is missing. The inherited value is read
  when it is shown, asked about or searched, and is never written into the block's own `about`, so
  changing the diagram's default changes every block that inherits it at once. Editing a field on the
  block is the override; emptying it restores what it inherits.
- `responsibilities` is an optional list of who is responsible for each aspect of the system:
  `[{ "aspect": "security", "responsible": "Platform team" }, { "aspect": "cost", "responsible": "Finance" }]`.
  Both are plain text of up to 80 characters, kept on one line. The app suggests security, cost, reliability, data and
  operations, and any other aspect can be typed. `responsible` is a person or a team. Two entries may name one aspect, and
  both are shown. It is information only: it gives nobody any rights, changes no question and is separate from
  `about.owner`. There are 50 entries at most. An entry without both texts, or with one that is too long, is left out when
  the file opens, with a warning that does not repeat it, and the command line does not refuse the file for it. Fields of an
  entry that this version does not know are kept. The list goes with the diagram in a file, a copy, a share link and a team
  link, as `about` does. App versions from before this list keep it and do not show it. Omitted when there are none.
### Decisions and access bindings

- `decisions` lists the architecture decisions kept beside what they were about: each is
  `{ "id": "d1", "target": "svc1", "statement": "Queue the fulfilment, do not call it.", "context": …,
  "tradeoffs": …, "link": …, "date": …, "status": "accepted" }`. `target` names the block or the
  connection by its id, or the literal `"diagram"` for the drawing itself; a target that is gone
  leaves the decision in the file, listed apart as belonging to nothing. A decision with
  `"status": "superseded"` and `"supersedes"` names the one it replaces, whose words stay for their
  reasoning. A `link` to an existing ADR is the record there; the ADR stays authoritative. Omitted
  when there are none.
- `decisionBindings` binds accepted decisions to the pair of stable ids they speak about: which one service
  may reach straight into which one database. Each record is `{ "version": 1, "decisionId": "d1", "serviceId": "svc1",
  "databaseId": "db1" }`, one for a decision. Only a person binds one, under **Decisions** on the block, connection or
  diagram the decision was recorded on, after a preview of what it means for the drawing. The review then asks about
  every other service's direct access into the database, and `sruja check` blocks on such a connection and on a binding
  it cannot check. The list is kept exactly as it was written: a record of another version or shape, or a second record
  for one decision, stays in the file and is reported as unresolved, never dropped, and no new block gets the id its
  service or database names. A value that is not a list is one unread record, and when a binding is added beside
  it, it is kept inside a record that cannot read, `{ "kept": … }`. Stopping a check removes the record this version
  reads for that decision; one of another version or shape for it stays, said where it is read, since stopping changes
  nothing else. The history of what was bound is the file's own in
  Git. Superseding a decision leaves its binding unresolved until a person binds the decision that replaced it or
  stops the check. Omitted when there are none. App versions from before this list keep it and do not show it. To
  recover a record this version cannot read, remove it under **Decision checks** in the review (one undo step) or
  edit the list in a text editor; a file is never rewritten when it opens.
### External and linked systems

- `externalLinks` lists links to records kept elsewhere, such as an issue in any tracker, on a block, a
  connection, a flow or the diagram itself: `[{ "url": "https://tracker.example.com/item/42", "label": "Retry the charge" }]`.
  `label` is optional. The address is kept exactly as it was pasted and is never fetched. One that is not
  HTTP or HTTPS, or that holds a user name or password, is left out when the file is read, with a warning.
  A file you download or save keeps the links. Share links, team links and the file offered while sharing
  leave them out. For a local JSON copy with only some links, choose **More → Choose links for a copy…**.
  Check each address and label beside its target. Each occurrence is a separate choice, even if two blocks
  use the same URL. The next download starts with an empty selection. Check notes and comments for private
  text before sending the file. Omitted when there are none.
- `linkedSystems` lists the blocks that stand for a system another team published:
  `[{ "block": "payments", "link": "abcdefghijklmnop" }]`. `link` is the 16-character id of that system's team
  link. An optional `"target": { "diagram": "inside", "block": "api" }` names a block in the published file.
  Omit `diagram` for a standalone drawing. Both IDs use 1–100 letters, digits, underscores or hyphens.
  Older readers may drop the target and open the system instead. A new download requires sign-in and access.
  The link saves no directory names. A
  block has one link at most, and a group or a note has none. An entry that does not fit is left out when the
  file is read, with a warning. A file you download or save and a team link keep the list. A share link, the file
  offered while sharing and an exported picture leave it out. App versions from before this list keep it.
  Omitted when there are none.
### Deployment and inventory records

- `deployed` is optional: what repeated imports of one deployment remember. It is
  `{ "scope": "kubernetes:production", "mappings": { "kubernetes:production:service:checkoutapiv2": "svc1" },
  "ignored": ["kubernetes:production:service:tempworker"], "last": { "at": "2026-12-17", "unresolved": 0, "partial": false } }`.
  `mappings` holds the renames a person confirmed, by the deployed identity, so the next import of the
  same environment has nothing to ask; one scope's mapping is never reused in another. `ignored` holds
  the differences put aside on purpose; the key names the block kind, so a material change under the
  same name is raised again, and bringing one back is one press. `last` says when the last import ran,
  how many differences it left without a yes, and whether the input named fewer blocks than the
  drawing has — such a partial reading cannot say the absent ones are gone, and removes nothing
  without a yes. Only identifiers are kept here: never a raw infrastructure file or a credential.
- `resourceMatches` is an optional list of confirmed inventory matches. Each entry records
  `source`, `environment`, the original `resourceId`, the `block` ID, the resource's `name` at
  confirmation, `observedAt` as an ISO date-time with a time zone, and optional `revision`.
  The source, environment and resource ID together identify a confirmation. Several resources
  can point to the same block. A confirmation stays if its block is removed, so a later comparison
  can report the missing block. Inventory attributes are never saved with the confirmation.
  Until then no new block gets the removed block's ID. App versions from before this list keep it
  but do not reserve the ID, so check the matches after editing a diagram in one of those.
  The reader keeps unknown fields on valid entries, up to 1,000 characters of JSON for each entry,
  and warns about anything it leaves out,
  including every entry with a duplicate identity. The limit is 5,000 entries. Source, environment
  and revision allow 256 characters each, resource and block IDs 1,024, name 512, and time 64.
### Review baseline and overview

- `reviewBaseline` is optional: `{ "at": "2026-12-03", "by": "Asha", "snapshot": "…" }`, recorded when
  the diagram is marked as checked. The snapshot is a projection of what the drawing
  meant then — its blocks, connections, settings, what was put aside, which optional rules were on,
  and where a value came from (an origin, and whether it was confirmed, never who, when or how sure) —
  with the layout left out, so dragging says nothing. The live drawing is compared against it in this
  browser, and only a reviewer's marking writes it: saving, importing or publishing alone never does.
  Marking again replaces it. A diagram with a `checked` date and no baseline (one checked before this
  key existed) is said to have no comparison available, and keeps its date. A baseline that cannot be
  read is said to be unavailable too: it is never taken for "no changes".
- `checked` is optional: `{ "by": "Asha", "at": "2026-12-03" }`, recording who last marked the diagram
  as checked and on what date.
- `overview` is optional: what the system says of itself in the overview. It is
  `{ "purpose": "Moves money between people and shops.", "journeys": [{ "diagram": "d_top", "flow": "f1" }] }`.
  `purpose` is a maintainer's own sentence, never read out of notes or counts. `journeys` holds the
  references to the recorded scenarios that stand for the system's outcomes, in the order they are
  told; a reference to a diagram or scenario that is gone is left out of the overview and never
  opens a different one in its place. The field is written on the system's top diagram, so the
  whole system carries it through a save, an export or an import. Omitted until a maintainer
  writes any of it.
- `enabledRules` is optional: an array of optional (`defaultOff`) rule ids switched on for this
  diagram (such as `"core-no-owner"`), omitted when empty.

## Browser recovery and CLI refusal

The editor can open a structurally usable file with warnings. It may leave out a connection to a missing block, ignore a missing layer, or move a block with an invalid parent to the top level so a person can repair the rest. The CLI refuses these warnings with exit `2`; otherwise a gate could review a changed or incomplete drawing. Unsupported versions and malformed input are also refused without changing the source. See [CLI exit codes](cli.md#exit-codes).

## Recover a diagram larger than 5 MiB

The editor checks the UTF-8 size of the entire JSON file, including linked diagrams, before
a download or a save to your computer or Google Drive. If it exceeds 5 MiB (5,242,880 bytes),
the original file stays untouched. Choose **Keep editing** to shorten long notes or split
the diagram, then save again. Choose **Download recovery copy** to keep the full JSON in
a separate file ending in `-recovery.json`. This leaves the original save pending.

Keep the recovery file intact. To reopen it, work on a duplicate in a text editor. First try
removing indentation and extra whitespace outside strings. If the file still exceeds the
limit, shorten large text fields or split the diagram into smaller, valid files.
