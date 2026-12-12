# Collaborative document editor (like Google Docs, Notion)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Collaborative document editor (like Google Docs, Notion)](images/collaborative-editor.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 27 | 40 | 10 | 3 | 2 |
| Second, with the app after its first changes | 27 | 40 | 12 | 5 | 0 |
| Second, at the third pass | 27 | 40 | 13 (High 0, Consider 13, Info 0) | 4 | 0 |

## What was drawn

The same system as the first drawing, redrawn with the tool at the third pass: a person using a browser
tab and a phone app, both client blocks now; an edge load balancer into a realtime session plane
holding one gateway socket per open tab, a session-placement service whose lease hands each open
document to exactly one document session server, that session server (which orders every change,
appends it to the document's operations log, starts sessions from the latest snapshot, broadcasts to
the room, keeps presence in a cache, checks permissions, and renews its lease); the operations log as
a database, the snapshots and the images as file stores; document metadata, sharing and comments;
change events fanned out to the search indexer and to notifications over email and mobile push;
search, export, a standing log compactor, an asset service; accounts; and the derived search index.
27 blocks, 1 group, 40 connections — the same shape as the first drawing.

Drawn from my own knowledge of what such systems say publicly (Google's accounts of their
operational-transform pipeline and per-document coordination, Notion's posts on their realtime stack
and session servers, and general practice for websocket rooms, append-only change logs and snapshot
compaction), simplified, and guessed where nothing is public. No block was added or dropped.

## What changed since the first drawing

- The browser tab and the phone app are `client` blocks now, each with a `uses` line from the
  person. The first drawing's only two noise marks were the fleet questions that earned on them.
- The snapshots are a `fileStore` now — three copies, can-be-made-again true, because the compactor
  remakes them from the operations log. The read-traffic question that used to land on it is gone
  with the database block, and nothing replaced it.
- The images and attachments are a `fileStore` too — three copies, nothing can remake them. The
  read-traffic question is gone from them the same way.
- The gateway's call to session placement is a `read` now: it asks which server holds the document.
- The session server's append to the operations log is marked `safe: true`: each change carries the
  server sequence number, which is the key the log recognises a repeat by.
- The asset service's write of an upload is marked `safe: true` as well: an upload lands under one
  key the service assigns, so a repeat writes the same bytes.
- Keystroke batches stay `sends`, not `stream`: the unit is a message that must land once, in place,
  and neither word can say "ordered"; a stream would invite reading the flow as uncounted.
- The compactor stays a service on purpose: a standing loop over documents, not a run that starts
  and ends, so the job block does not fit it.

No property was changed to make a question go away; the two `safe: true` marks and the one `read`
are corrections of what the connections truly do, and each is listed above.

## Blocks that were missing

None. Two of the first drawing's eight wishes are satisfied outright — the program on the person's
device (now a client block) and the store of files (now two file stores). The eight wishes below are
what no block can still say; the first drawing's other six wishes all remain, unchanged in substance.

## Questions asked

Questions: 12 (High 0, Consider 12, Info 0), shown as 5 cards. Marked noise by the drawer: 0.

I would keep all 12; none are noise; none are wrong. What happens to the state of the gateway, the
placement service or the session server when an instance dies; how the search index is brought back
after a mistake; ten-times read traffic on the operations log, the metadata, the index and the
accounts; retries piling onto the log append and the placement lookup; a notification going out
twice — each is a question a person at the review of this system would want asked of the thing it is
asked of. The two questions the first drawing marked as noise are gone at the source: the
single-instance rule cannot reach a client block, so it cannot fire wrongly on a tab or a handset.
No mark was needed, so none matched nothing.

Since none were noise, the three weakest kept questions, quoted with their rule and target:

1. "How is this database brought back after a mistake?" — `core-db-no-backup`, of the **Search
   index**. The question is wanted — a bad write reaches both replicas, and the recovery is a
   rebuild from the change events, whose duration and cost are a real review conversation — but the
   tool cannot be told the index is derived, so the suggestion attached to the question ("take
   backups on a schedule") is the wrong advice for this store, and the drawing's own note carries the
   right answer.
2. "What happens to its state when an instance dies?" — `core-stateful-service`, of **Session
   placement**. The state the question reaches (a table of leases in memory) is real, but the thing
   that matters about placement is that exactly one server holds a document — leadership — and the
   question cannot say or ask that; it grazes the placement question instead of putting it.
3. "What happens if this goes through twice?" — `core-retry-not-idempotent`, of the notification
   service's call to **Mobile push (APNs, FCM)**. A repeated push is a visible duplicate, not a
   double charge; fair as a prompt at Consider strength, and the weakest of the twelve.

Also worth saying: High is 0, as in the other second drawing. The tool's firm questions are about a
single-instance service and a single-replica database; this system plausibly has neither, so the
review's strongest word never reaches its sharpest risk — the session server dying mid-keystroke —
which sits behind a Consider-strength state question instead.

## The new questions

The ten questions added since the first drawing, and whether this drawing wanted them:

- **What happens to its state when an instance dies?** (`core-stateful-service`) — asked of the
  gateway, the placement service and the session server. Wanted, three times; the session server one
  is the closest the tool has come to the system's central question, and it is still about the
  fleet's state, not the document's holder. Too gentle for the session server.
- **How is this database brought back after a mistake?** (`core-db-no-backup`) — asked of the search
  index. Wanted for the conversation it opens; the attached advice is wrong for a store that is
  remade, because "can be made again" is sayable only of a file store.
- **What happens if this store is lost?** (`core-file-store-one-copy`) — not asked: both file stores
  keep three copies. The block was the wanted one; the question would have been right had the
  drawings said one copy. And the file store brought a loss with it: the read-traffic question no
  longer reaches any file store, so the snapshots (read on every document open) and the images
  (served constantly) left the review's capacity question entirely.
- **What happens when the data behind this cache changes?** (`core-cache-no-expiry`) — not asked:
  both caches have a time to live. The first drawing's answer would have been the same; presence and
  roles are both short-lived by design.
- **What happens when this cache is lost?** (`core-cache-one-instance`) — not asked: four instances
  each. A person would still ask what a room sees when the shard of the presence store holding its
  cursors goes — the one-instance trigger is narrow.
- **What happens when this consumer stops?** (`core-queue-single-consumer`) — not asked: the change
  events queue has four consumers. Wanted in principle; nothing to ask here.
- **What happens to a message that keeps failing?** (`core-queue-no-dead-letter`) — not asked: the
  queue has a dead-letter. Same.
- **What happens if this job stops halfway?** (`core-job-not-restartable`) — not asked: no job is
  drawn. The compactor is honestly a standing loop, so the per-run framing does not fit it; the
  questions a reviewer would ask of compaction (how far behind, what a million-operation document
  costs to open) are unaskable under any of the three compute blocks.
- **Who notices when this job does not run?** (`core-job-unwatched`) — not asked, for the same
  reason.
- **What happens if this goes through twice?** (`core-retry-not-idempotent`) — asked of the email
  and push calls. Wanted, twice. On the first drawing the same rule fired five times; the other
  three (the log append, the placement lookup, the upload write) earned it only because the drawing
  lacked the words "safe" and "read", and now say what they are.

The two new variants of old questions never fired here: no service is left with one instance (the
gentle "nothing in the diagram starts it" form has nothing to attach to), and every database has a
cacheless reader (so the gentle Info form of the read-traffic question never appears — all four fire
firmly, through the background readers, exactly as the first report complained).

## Questions missing

Carried from the first report, still unasked, in the same order:

- When the session server holding a document dies mid-keystroke, how many acknowledged changes can
  be lost, how do the tabs in the room resync, and how long is the document not editable? (The state
  question now reaches the doorstep of this; the specifics are still unasked.)
- What is the merge rule when two people type at the same position while one of them is offline, and
  what does each screen show in the meantime?
- How big can a document's operations log grow before it is compacted, how long does opening a
  document with a million changes take, and how far behind may the compactor fall?
- When someone's access is revoked while they have the document open, when does their socket
  actually drop, and what could they have synced before it did?
- A client offline for a day replays its own changes from the version it branched from: what if the
  server has compacted past that version, and how big can the replay be?
- One mention on a five-hundred-person document can email five hundred people: what throttles,
  batches or deduplicates mention and share notifications?
- How far behind the document may the search index lag, and is search promised to find what was
  typed a minute ago?
- Who can read the document and its comments at rest, and is "anyone with the link" reviewed like a
  permission change when the link leaks?
- What is the p99 from keystroke to the other screens in a room of fifty, and what breaks that
  budget first: gateway, session server, or the clients?
- Exporting a five-hundred-page document while others edit: which version is exported, and what
  stops the export worker from pulling the session server's memory?

New this time:

- When the session placement lease lapses because placement is slow, can two session servers
  briefly believe they hold the same document, and what does the room see while they disagree?
- When a gateway dies, every tab whose socket it held drops at once: how many tabs is that, how fast
  do they re-home, and what does a room see while its gateway is replaced?
- What happens when ten times as many documents are opened: the snapshot store serves every document
  open and the asset store serves every image, and nothing asks whether either can take it.

## Rough edges

- The client block has no properties at all, so the offline contract the phone client carries — a
  day offline, replay from the branched version — now lives only in a note.
- Leadership of one document is still prose on note n1; `instances` still counts the fleet.
- Three kinds of store — the operations log (append-only rows), the snapshots (files, remade from
  the log), the images (files, people's content). Two are file stores now and one is a database; the
  append-only part still lives in a note.
- The file store's copies property conflates the provider's internal replication with copies in more
  than one place; I wrote three for replication the drawing cannot verify, and it cannot say "three
  copies, one region".
- Presence is still hundreds of tiny writes a second per room; drawn as a read-write to a cache, its
  rate and its fan-out are invisible.
- The read-traffic question still reaches the hot stores only through the background readers — the
  compactor for the log, the comments service for the metadata, the search service for the index,
  the sign-in service for the accounts — because the session server's presence cache exempts the hot
  reader. The new gentle form of the question did not change this drawing: every store also has a
  cacheless reader, so all four fire firmly. The snapshots and the images no longer fire at all:
  they are file stores now, and nothing asks a file store about read traffic.
- A keystroke batch is a message that must land once, in place; `sends` says message and `stream`
  says flow, and neither says ordered, so the drawing cannot ask what happens on a gap.

## Before and after

Three reviews to compare. The first drawing under the old tool: 10 questions (High 2, Consider 8),
3 cards, 2 marked noise, 8 kept. The same first drawing under the tool at the third pass, without
redrawing: 19 questions (High 2, Consider 17), 6 cards — the new rules reached it and asked nine
more questions of it, three of which (the log append, the placement lookup, the upload write,
asking "what happens if this goes through twice?") it earned only for lack of the words "safe" and
"read". This drawing under the tool as it stood at the second pass: 12 questions (High 0, Consider
12), 5 cards, 0 noise; after the tool changed again (the last section): 13 questions (High 0,
Consider 13), 4 cards, 0 noise.

Gone: the two fleet questions about a tab and a handset (the client block removes the class, not
the instance); the three unearned repeat questions; the primary-and-replica questions hanging over
stores of files; the person's typing drawn as a call over "something else" (now a `uses` line).

Remain: every wish from the first report except the two the tool satisfied — leadership per
document, the append-only log, the ordered connection, the offline contract, latency budgets, the
broadcast; the presence rate; and the read-traffic question still reaching the hot stores by the
back door. (The back door was closed at the third pass; see the last section.)

New: the state question, asked three times, is the tool's first question that touches the
system's centre at all — and it is Consider-strength and about fleet state, not the document's
holder; the bring-back question reached the derived search index with wrong advice attached; and
the file store change traded the two wrong database questions on the snapshots and images for
nothing at all, taking the read-traffic question with it. (Reversed at the third pass; see the
last section.)

Numbers side by side: questions 10 (old tool, first drawing) → 19 (new tool, same drawing) → 12
(new tool, new drawing, second pass) → 13 (third pass); cards 3 → 6 → 5 → 4; noise 2 → 2 → 0 → 0;
High 2 → 2 → 0 → 0.

## What would help most

1. **One active holder per key on a service, with a question about what happens when the holder
   moves.** The first report's top wish, still unmet. The new state question is its nearest
   approach and still asks about the fleet of thirty, not the document whose server died
   mid-keystroke — which is where this system's real risk, and its missing questions, sit.
2. **Delivery semantics on a connection (ordered, from a version, at-least-once) and growth on a
   store (append-only, when it is folded, how long it may fall behind).** With those, the review
   could ask what happens on a gap in the change stream and whether a document with a million
   operations can still open — the correctness and capacity questions this product actually turns
   on, none of which any of the fifteen questions reaches.
3. **Numbers anywhere (sizes, rates, counts on a fan-out), and the read-traffic question extended
   to file stores.** "Ten times" is asked without what it is ten times of, the five-hundred-person
   document is indistinguishable from a two-person one, and the two stores that serve every document
   open have left the capacity question entirely since they became file stores.

## After the tool changed again

The tool changed once more, from what the twenty second drawings showed, and this drawing was
judged again, only where the questions are new or changed. The review's line as it reads now:
**Questions: 13 (High 0, Consider 13, Info 0), shown as 4 cards. Marked noise by the drawer: 0.**
At the second pass it read 12 questions as 5 cards; the read-traffic question grew by the two file
stores and the bring-back question left the search index, so one card disappeared and one grew.

Each new or changed question, kept or noise:

- **"What happens at ten times read traffic?"** (`core-db-no-cache`, changed: a store of files is
  asked as well as a database, and a cache beside the reading service no longer silences the
  store) — now asked of six stores at Consider: the operations log, the metadata, the index and
  the accounts as before, plus the snapshots and the images as file stores. Kept, all six. The two
  restored targets are the ones the second report put under missing ("what happens when ten times
  as many documents are opened"), and the change also fixed the route: the log and the metadata
  are now asked for themselves, through the session server, instead of arriving through the
  compactor and the comments service. The gentle Info form never fires here — every store still
  has a cacheless reader.
- **"How is this database brought back after a mistake?"** (`core-db-no-backup`, unchanged in
  itself, gone from this drawing) — no longer asked of the search index, because the index now
  says `stateful: false`: it is built from the change events and built again when lost, which is
  what the drawing's note always said and the second report's wish asked for. It left for the
  right reason, not as noise. With two replicas the new gentle form of the replica question does
  not fire either. What remains unsayable about the index is in the rewritten wish: a file store
  says the same fact with a different word (`rebuildable`), and no store can say that its loss
  costs something short of data — for the index, a rebuild with search degraded meanwhile.
- **"What happens when this stream stalls?"** (`core-stream-stalls`, new) — not asked here: the
  drawing has no stream. The change flow between client and session server stays `sends`, on the
  judgment from the second drawing: the unit is a message that must land once, in place, and
  neither word can say "ordered". Had it been drawn as a stream, the stall question is one a
  person would want (what does a tab do while its flow of others' changes is stuck?); the
  connection's fifteen-second socket timeout is the nearest the drawing comes, and it lives on the
  client's calls, which the tool does not ask about.
- The other changes reach nothing here: no job is drawn (a job's line, and the job questions,
  stay out of reach), no service runs as one instance, and no edge sits at timeout 0.

What changed in the drawing, and why: the search index got `stateful: false` — the property
relabelled "cannot be made again" — because it is derived from the change events, the one store in
this drawing that is. The wish that asked for this was rewritten to what is still unsayable about
derived stores (two words for one fact, and no room for "its loss costs a rebuild"), and the two
`changes` entries that said the read-traffic question had left the snapshots and images for good
were corrected, since it is back. No noise marks existed at the second pass, so none needed
removing; nothing the review now asks needed marking.

The three changes asked for most, met or not:

1. **One active holder per key on a service, with a question about what happens when the holder
   moves** — not met. The state question still counts the fleet of thirty; leadership of one
   document is still prose on note n1.
2. **Delivery semantics on a connection (ordered, from a version, at-least-once) and growth on a
   store (append-only, when it is folded, how far behind)** — partly met at the margins. A
   connection can now carry a time — how long a stream may send nothing — which is the first
   thing a line can say beyond its protocol; but none of ordered, from-version or at-least-once
   is sayable, and a store still cannot say how it grows or when it is folded.
3. **Numbers anywhere, and the read-traffic question extended to file stores** — partly met. File
   stores are asked now; numbers are still nowhere, so the six read-traffic questions are still
   asked without what "ten times" is ten times of.
