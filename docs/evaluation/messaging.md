# Phone messaging (like WhatsApp)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Phone messaging (like WhatsApp)](images/messaging.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 26 | 39 | 7 | 3 | 2 |
| Second, with the app after its first changes | 30 | 46 | 12 | 6 | 0 |
| Second, at the third pass | 30 | 46 | 13 (High 0, Consider 12, Info 1) | 6 | 0 |

## What was drawn

The same phone messenger as the first time, redrawn with the new blocks: 30 blocks and 46
connections (11 services, 4 databases, 1 file store, 1 cache, 1 queue, 2 jobs, 3 client apps,
2 people, a load balancer, 4 external systems, 2 groups, 4 notes). Each person's phone holds one
long-lived socket through the edge load balancer to a connection gateway; the message service routes
ciphertext envelopes, queues undelivered ones in the per-device message store (swept at 30 days by a
drawn job), and wakes offline phones through APNs and FCM; a second person and their phone are drawn,
so the direct peer-to-peer call path exists and streams over udp, with the TURN relays for when
direct fails; encrypted media blobs are a file store behind the media service, with a nightly blob
collector; registration, contact discovery, groups, the metadata-only abuse filter and the metrics
pipeline as before. Drawn from my own knowledge of what such systems say publicly (Signal protocol,
WhatsApp's multidevice and message-store notes), simplified and guessed where nothing is public; I
did not search the web.

## What changed since the first drawing

- The handsets are `client` blocks now (phone, linked desktop, the other person's phone), reached by
  `uses` lines from their people; the fleet questions about one-copy handsets are gone without a
  noise mark, and a person using an app finally has its word.
- A second person and their phone are drawn, so a conversation has two ends; the direct call path,
  which most calls take, can be drawn at last.
- Call media is `stream` over `udp`, between the phones and through the TURN relays, where the first
  drawing had `sends` over "something else".
- Encrypted media blobs are a `fileStore` now: three copies, not rebuildable (the server has no key
  to remake them). The first drawing drew a database.
- Two `job` blocks are drawn: the expiry sweeper (drops undelivered messages older than 30 days) and
  the blob collector (deletes never-fetched and abandoned uploads). Both were prose in the first
  drawing's missing list.
- Lines that are truly safe to repeat say `safe: true`: the media upload, the blob put and the
  backup chunks (keyed by content hash). Push wakes and verification SMS keep no such claim — they
  are at-least-once, and a repeat arrives twice.
- The device session cache keeps its empty TTL on purpose (event-invalidated), as the honest value.

## Blocks that were missing

- **A way to mark data or links as end to end encrypted.** Still the central claim of the system,
  still no property anywhere can carry it, so no rule can ever ask about it. Notes and labels again.
- **A per-device mailbox.** The sweeper is a block now, but the mailbox itself is still a database:
  no owner, no held-until-its-owner-returns, no expiry on rows; the 30 days live in a note and a
  job's label.
- **What a send guarantees** (at-least-once, deduplicated by server id, ordered per sender). `safe`
  covers a repeated *call*; it says nothing about a `sends` line in flight. Still a note.
- **How long a store keeps what it holds.** Only a cache has a TTL. Two collector jobs are drawn,
  but the retention promise is still not a property any rule can read.
- **Scale on a line** (messages a second at peak, store size, delivery lag). Still nothing anywhere
  holds a rate or a size.
- **The multiplier on a group send** (one send becomes thousands of deliveries). Still label words.
- **One shape for a held connection.** The phone's socket is one connection for days, drawn as a
  `call` out and a `sends` back; nothing ties the two arrows to the same socket.

## Questions asked

The review asked **12 questions** — High 0, Consider 11, Info 1 — shown as **6 cards**. Marked
noise: **0**. I would keep **12**, mark **0 as noise**, and call **0 wrong about the wrong thing**;
one is asked for the wrong reason (the Message store, below).

The three weakest, quoted:

1. "What happens at ten times read traffic?" — of the **Message store**, at Info
   (`core-db-no-cache`). Kept, because ten-times catch-up on this store is the real question; but it
   is asked for the wrong reason — "each service that reads this database has a cache beside it...
   check that the cache takes these reads too". The device session cache holds socket routes and
   fronts nothing; the reason points at a cache and the question anyone wants is the reconnect
   storm.
2. "What happens if this goes through twice?" — of **Registration and sign-in calls SMS and voice
   provider** (`core-retry-not-idempotent`). Kept, but the weakest of the kept: a duplicated
   verification text is cost and confusion, not a design risk. Fair at Consider strength.
3. "What happens if this goes through twice?" — of **Push orchestrator calls Apple push (APNs)**
   (`core-retry-not-idempotent`). Kept: the wake is at-least-once and duplicates must be tolerated
   by the phone, which is worth one beat of the review — but the drawing's label already answers it,
   and no rule can read labels.

The strongest questions this time are the carried-over kinds given new targets: "What happens to its
state when an instance dies?" of the connection gateway is the best question the review has asked of
this system in either drawing — the socket table is the state of the whole design.

## The new questions

Of the ten new questions, this drawing was asked **three**:

- "What happens to its state when an instance dies?" (`core-stateful-service`, 3 findings):
  **wanted, and the new question that earns its place.** Gateway, TURN relays and abuse filter all
  genuinely keep state in the process; the gateway one is the central operational question of this
  system.
- "What happens when the data behind this cache changes?" (`core-cache-no-expiry`, 1): **wanted.**
  A stale socket route delivers to a dead gateway; the honest drawing (no TTL, invalidated by
  events) gets asked exactly what a reviewer would ask.
- "What happens if this goes through twice?" (`core-retry-not-idempotent`, 3): **wanted, with one
  weak target.** Right on the media upload and backup lines it is answered by the new `safe` flag —
  the drawing says the design's actual guarantee, and the question correctly does not fire there.
  On the push and SMS lines it fires fairly; the SMS one is the weakest question in the review.

The other seven new questions were not asked, because this system's honest values leave them unasked: the
blob store keeps three copies, both jobs are restartable and watched, the queue has two consumers
and a dead-letter, the cache runs six instances, every database is backed up. As with the store, the
seven read as checks on unset defaults rather than questions about a design; this drawing cannot say
how they behave where the conditions hold.

## Questions missing

- What exactly happens when two sends race: at-least-once with device dedup by server id, and
  per-sender order kept across a recipient's three devices? `safe` on an upload says nothing about
  this.
- The reconnect storm: thousands of phones returning at once after an outage, all catching up
  against the message store. The ten-times question reached the store only as "check that the cache
  takes these reads too".
- When a phone number is re-registered or a key changes, how does the key directory keep an attacker
  from silently re-keying other people's chats, and what do their apps show?
- What does the store look like when a hundred million undelivered messages pile up, and how far
  behind may the expiry sweeper run before the 30-day promise quietly breaks?
- What delivers a message when APNs and FCM are slow or refusing at once: when does the push path
  give up, and what falls back?
- What bounds group fan-out: a thousand members times three devices is three thousand deliveries
  from one send; what protects the core from that multiplier?
- What the blob collector must never delete (an edited message's replacement, a resume in progress),
  and what happens to storage when it falls behind a viral picture.
- Who can read a phone cloud backup: what does its key protect against, and what does an attacker
  with the person's cloud account get?
- What can the abuse filter actually see on metadata only, and what is the path back for an account
  it wrongly silences?
- What breaks first at the New Year peak: gateways, message service, or store?
- When a region's TURN relays saturate, do calls move or fail, and what does the person see?
- Old app versions: the client blocks are versionless; how long does the server keep the protocol a
  two-year-old app speaks?

## Rough edges

- Moving the blobs from database to file store was the honest move, and it cost the only question
  anyone wanted about them: the file-store rule asks about single-copy loss and nothing else, so the
  heaviest read path in the system is now asked nothing. An honest correction made the review quieter.
- noTimeout exempts lines that start at a client, but the two retry rules do not; the phone's missing
  timeout is nobody's question while its retries are. Here the inconsistency worked for the review (a
  million phones retrying against a struggling media service is the real failure mode), but it does
  not look like a distinction the tool holds on purpose.
- The socket is drawn as a `call` with a 10-second timeout though it lives for days; only the label
  can say the timeout is one message's ack wait.
- The per-device mailbox is still a database where the intuition says queue.
- The most important fact of the system — the server cannot read messages — still has no home except
  prose.
- The session cache's honest value is "no TTL, invalidated by events"; the review asks the right
  question but cannot tell an event-invalidated cache from a forgotten one.
- A stream line between two client blocks carries the path most calls take, and nothing is ever asked
  of it; the review says nothing about when the direct path fails, though the relay path sits beside
  it in the drawing.

## Before and after

First drawing as reviewed then: **7 questions, 3 cards, 2 noise**. The same first drawing reviewed by
the app at the third pass: **18 questions (High 2, Consider 15, Info 1), 7 cards, 2 noise** — the new rules
added eleven findings to the old drawing, two of them the same handset fleet questions the first
report marked noise, six of them "goes through twice?" on lines the old drawing could not say were
safe. This second drawing, as the tool asks it after changing again: **13 questions (High 0,
Consider 12, Info 1), 6 cards, 0 noise** — see the last section.

Gone: the handset noise marks (client blocks — the change did exactly what it was changed for); the
wordless "uses" line; call media mis-drawn as sends over "something else" (stream over udp); the
blob store drawn as rows; the missing sweeper and blob collector (jobs now); and the first report's
loudest absence — the message store was never asked about traffic — which is now asked, at Info,
though for the wrong reason.

Remain: end-to-end encryption as prose; the per-device mailbox; the delivery contract; retention as
a property; scale numbers; group fan-out; the held-connection shape. Every one of the first report's
wishes except the client block and the file store is still a wish.

New: the honest corrections changed what gets asked in ways the tool does not seem to have
intended — the blob store's ten-times question vanished with its new block type, and the client
exemption silenced the timeout question but not the retry questions.

## What would help most

1. **Retention and delivery semantics a rule can read.** An expiry property on any store (the 30
   days, unfetched media), and a guarantee on `sends` lines (at-least-once, ordered, deduplicated).
   With those, the review could ask whether the 30-day promise and the per-sender ordering hold
   under reconnect storms and fan-out — the questions this system's reviewers would actually put on
   the table.
2. **A visibility marking with a question.** "Who can read this if the server is compromised?" asked
   of stores and lines marked end to end encrypted would make the central claim of this system part
   of the review instead of part of the margins.
3. **Ask stores of files about traffic, not only about loss, and let the question's reason follow the
   real pattern.** The file-store block dropped the one wanted question about the blob store; and
   when the cache-beside reason fires, the reason should ask what the reads actually are (here, a
   reconnect storm) rather than assuming a cache fronts them.

## After the tool changed again

The tool changed once more from what the twenty second drawings showed, and this drawing was judged
again only where questions are new or changed. The review line as it reads now: **13 questions —
High 0, Consider 12, Info 1 — shown as 6 cards; marked noise 0**. Nothing sits on top of anything
else, and no mark matched nothing. (At the second pass it was 12 questions, 6 cards, 0 noise.)

Each new or changed question:

- "What happens when this stream stalls?" — of **Phone app streams to TURN and STUN relays over
  UDP** and the reverse (`core-stream-stalls`, new). **Kept, and the best of the three changes.**
  It is a real question about this system — a phone entering a tunnel or a dead NAT mapping stops
  sending without closing anything — and it is the question that made me look up the honest answer
  and draw it: thirty seconds of silence, the ICE consent deadline, after which the path is treated
  as lost and the call re-forms. With that time on the streams the question no longer fires, which
  is the value carrying the answer, not dodging it. The direct streams between the two phones are
  never asked (both ends are clients, right per the rule) and they now carry the same thirty
  seconds.
- "What happens at ten times read traffic?" — of **Encrypted media blobs**, at Consider
  (`core-db-no-cache`, changed: stores of files are asked now). **Kept.** The heaviest read path in
  the system is asked again. The second drawing moved the blobs honestly from database to file
  store and lost this question for it; that regression is undone. The media service reads the store
  with no cache beside it, which is the truth.
- "What happens at ten times read traffic?" — of the **Message store**, at Info
  (`core-db-no-cache`, reason re-worded). **Kept, with the same caveat as at the second pass.** The
  new reason ("nothing in the diagram says which of its reads that cache takes") is fairer than the
  old one, but the question still reaches the store through the session cache, when the review
  wants the reconnect storm. The entry under missing stays.
- "What happens at ten times read traffic?" — of **Profiles and groups** and the **Key directory**,
  at Consider (`core-db-no-cache`, unchanged targets, slightly changed words). **Kept**, as before.
- Everything else is unchanged from the second pass and still kept: the state questions on the
  gateway, TURN relays and abuse filter; the session-cache question; the two phone retry questions
  (media upload, backup herd); "goes through twice?" on the push and SMS lines.
- The other changes touch nothing here: no job line runs without a chosen timeout, and no service
  in this drawing runs as one instance fed by a queue.

What I changed in the drawing, and why: **the four call-media streams now carry `timeout: 30000`**
— how long they may send nothing before the path is treated as lost. This is the system's real
number (RFC 7675 consent freshness: consent checks every few seconds, the path expires thirty
seconds after the last one), and the tool could not carry it before; the streams were drawn with no
time at all. No store property changed: nothing in this system's four databases is built from other
data — the messages, keys, profiles and even the usage warehouse are originals as far as the drawn
sources go, so they all stay "cannot be made again".

Whether the three changes I asked for most are met:

1. *Retention and delivery semantics a rule can read* — **not met.** The 30 days still live in a
   note and a job's label, and what a `sends` line guarantees is still prose.
2. *A visibility marking with a question* — **not met.** End to end encryption is still margins.
3. *Ask stores of files about traffic, not only loss; let the reason follow the real pattern* —
   **partly met.** A file store a service reads is asked now, which undoes the blob-store
   regression; but the reason still talks about caches fronting reads rather than asking what the
   reads actually are (a reconnect storm for the message store), and a store read only by a drawn
   job is still asked nothing — here the picture-originals store, though that one is honestly
   quiet, since the CDN fronts the traffic.
