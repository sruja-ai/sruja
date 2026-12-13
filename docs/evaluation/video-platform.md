# Video platform (like YouTube)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Video platform (like YouTube)](images/video-platform.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 38 | 48 | 12 | 4 | 7 |
| Second, with the app after its first changes | 38 | 48 | 13 | 7 | 6 |
| Second, at the third pass | 38 | 48 | 14 (High 0, Consider 10, Info 4) | 6 | 5 |

## What was drawn

The same system as the first drawing, redrawn: a creator uploads a large file in resumable chunks
to an upload service, which keeps the original in a store of files and puts one job per rendition
on a transcode queue; a transcoder farm (drawn as a job) cuts them into a renditions store. Viewers
are served segments from CDN caches near them, which fetch from the renditions store on a miss.
Watch page, home page, search, comments and likes sit in one main region: services over caches over
replicated stores, with a search index rebuilt from a queue of metadata changes. Live streams are
ingested and repackaged in real time and pushed to the same CDN, with chat fanned out through
gateways holding one open connection per viewer. Watch events feed both a recommendation pipeline
and an analytics warehouse.

Drawn from the same sources as the first drawing (YouTube engineering posts about transcoding and
watch-page caching, how CDNs and HLS/DASH delivery work, how live and chat are generally built).
38 blocks, 5 groups, 48 connections — the same shape as the first drawing, with the types now
saying what the labels used to say: 2 clients, 1 job, 2 file stores, 3 stream lines, 4 connections
marked safe to repeat.

## What changed since the first drawing

- The browser player and studio and the phone app are `client` blocks now, with `uses` lines from
  the people. Nothing is asked of them.
- Original videos and Renditions are `fileStore` blocks (originals: 3 copies, the only ones in the
  system; renditions: 2 copies, made again from the originals).
- The transcoder farm is a `job`: starts again (the queue redelivers, renditions overwrite) and
  watched (dead-letter and pipeline-lag alerts).
- The three live media flows are `stream` lines (the mezzanine over UDP; the contribution feed stays
  on "something else" because RTMPS runs over TCP; the segment push over HTTP).
- `safe: true` on four connections where a repeat is genuinely harmless: sign-in, the index rebuild
  (full overwrite), the resumable upload (put by offset), the rendition writes (put by key).
- The like-totals line is labelled exactly (flush is a write; the only read warms a new counter once)
  but stays `read-write`, because that read is real.

## Blocks that were missing

Eight places where nothing came near what was meant (full list in the drawing's `wishes`). Three of
the first drawing's eight wishes are answered by the changes — the client program, the store of
files, and the continuous media stream — and are gone from this list:

1. **A CDN.** Thousands of caches in hundreds of places, with purges, hit ratios and an origin
   shield. Still one `cache` block with a TTL; `instances: 400` still stands in for thousands of
   machines.
2. **Regions.** Which blocks share a region and what is lost when it is lost. Still groups of kind
   `zone` plus a note.
3. **Write-behind counters.** Likes flushed in batches; no connection can say "eventually".
4. **Two consumer groups on one queue.** Watch events feed recommendations and analytics
   independently; `consumers` is still one number for every taker.
5. **A resumable upload.** One session of many chunk requests; still one call plus a label.
6. **A job that is a pool.** New since the first drawing: the transcoder farm is now a job, and a
   job has no count of its own. That 200 transcoding runs go at once, and that the farm grows with
   the queue, can only be said in a note — the first drawing's `instances: 300, autoscaling` has no
   successor anywhere the review reads.
7. **A held-open two-way session.** Chat's one open WebSocket per viewer. The new `stream` line is
   one-way (sound, picture, telemetry, tokens); chat is messages both ways, so it is still a `call`
   over WebSocket plus words. The number that matters (sockets per gateway) is sayable nowhere.
8. **A database that is made again.** The search index is rebuilt, not backed up. `fileStore` got a
   property for this (`rebuildable`) and `database` did not; `stateful: false` is on the block and
   nothing in the review reads it.

## Questions asked

The review asked **13 questions** (High 0, Consider 11, Info 2), shown as 7 cards; **6 marked as
noise**. I would keep **7**, mark **6** as noise, and all 6 noise marks are questions asked for the
wrong reason (about the right block, with the wrong premise or remedy). Worst three:

1. **"How is this database brought back after a mistake?"** — of the *Search index*
   (`core-db-no-backup`). The block says `stateful: false` — rebuilt from the metadata stream, never
   restored. The question's reason ("only a copy from before the mistake undoes it") is false for a
   derived store, and its suggestion (take backups) does not fit. The question a reviewer wants —
   how long a rebuild takes, does search degrade meanwhile — is not asked.
2. **"What happens when the data behind this cache changes?"** — of the *Like counters*
   (`core-cache-no-expiry`). These are write-behind counters: likes land in the cache and are
   flushed in batches. The premise — a change written behind the cache that readers go on missing —
   is backwards. The wanted question (what happens to counts not yet flushed when the cache is
   lost) is not asked.
3. **"What happens at ten times read traffic?"** (Info) — of the *Like totals*
   (`core-db-no-cache`). The only read of the totals is the once-in-a-life warm of a new counter;
   ten times viewer traffic does not ten-times it, and the card's check ("does the cache take these
   reads too") points at a cache that is written through, not read from behind.

The 7 I kept are genuinely useful: the undecided timeout on the chat-history write; the state
question on the chat gateway (open sockets are its state); ten times read traffic on Accounts and
on the Search index; the Info ten-times on Comments (does the comment cache take the long tail);
and the two unbreakered retries (CDN origin fetch, transcoder writes) where retries piling onto a
struggling store is a real risk. Notably, no High question is asked at all — the first drawing's
only High questions were about browser tabs.

## The new questions

Ten questions are new since the first drawing. Only three of them were asked of this drawing; the
other seven did not fire, because honest values (copies, dead-letter, consumers, restartable,
watched, safe) answer them. One line each, as asked or as silenced:

1. **What happens to its state when an instance dies?** (Chat gateway) — wanted. This is the
   ten-thousand-sockets question in other words, the closest the tool comes to this system's real
   live risk; it still does not ask the number that matters.
2. **How is this database brought back after a mistake?** (Search index) — not wanted as asked.
   Wrong premise for a declared-rebuilt store (see worst three above).
3. **What happens when the data behind this cache changes?** (Like counters) — not wanted here.
   Backwards premise for write-behind counters (see worst three above).
4. **What happens if this store is lost?** — not asked: both file stores have 2–3 copies. The
   question's shape is right for this system, and the Info downgrade when a store is rebuildable is
   the right strength for the renditions store had it held one copy.
5. **What happens when this cache is lost?** (Info) — not asked: no cache in the drawing runs one
   instance. The right question for this system is the cache herd when a *full* cache empties, which
   this per-instance question does not reach.
6. **What happens when this consumer stops?** — not asked: no queue has one consumer. But the
   question is on the wrong axis for this system: with 200 consumers the risk is lag, not consumer
   count, and nothing asks about lag.
7. **What happens to a message that keeps failing?** — not asked: all four queues declare a
   dead-letter. Saying so silences the question completely, and nothing then asks who looks at the
   dead-letter queues or how fast.
8. **What happens if this job stops halfway?** — not asked: the job says it starts again. The
   checkbox is stronger than the truth: "starts again" here means redone from the top, and nothing
   asks what a redo of a half-finished 100-gigabyte transcode costs.
9. **Who notices when this job does not run?** — not asked: the job says watched. Same shape: the
   checkbox answers, and nothing asks who, or how fast.
10. **What happens if this goes through twice?** — not asked: every retrying connection in this
    drawing is honestly safe to repeat (put by key, put by offset, full overwrite, a sign-in check).
    First real test of the question on this system; it did not misfire, and there was nothing to
    ask.

## Questions missing

What a reviewer would ask that nothing asked (full list in the drawing's `missing`):

1. **The transcode queue is still never questioned.** What happens when it falls behind by hours —
   what does a creator see, what is dropped at peak?
2. **The cache is still never questioned.** What happens when the metadata cache empties all at
   once — how big is the herd on the video metadata store?
3. **Skew.** One video goes viral: what breaks first — the hot CDN object, the like counter, the
   comment burst? The only scaling question knows even traffic.
4. **End-to-end latency.** Last chunk uploaded to playable, and the budget per step.
5. **Held-open connections.** A chat gateway dies with ten thousand sockets; the state question
   brushes this but does not ask it.
6. **Index freshness.** How long until a published video is searchable.
7. **Rebuild, not restore.** How long a full rebuild of the search index takes, and whether search
   degrades meanwhile — the recovery question the tool asked about backups instead.
8. **The unflushed loss.** What happens to like counts not yet flushed when the like counters cache
   is lost — the question the tool asked about staleness instead.
9. **Dead-letter watchers.** Who looks at the four dead-letter queues, and how fast? `deadLetter:
   true` silenced everything about the queues, including this.
10. **Region loss.** Which blocks exist elsewhere when the main region is lost.
11. **Cost.** Originals kept forever, CDN egress, transcoder hours.

## Rough edges

- Whether "ten times read traffic" is asked still turns on whether I happened to draw a cache block
  beside each reader (and now also on whether the reader reads more than one store). A cache that
  absorbs one percent of reads silences the question as completely as one that absorbs ninety-nine.
- `consumers` is still one number per queue: two independent groups on watch events cannot be drawn
  honestly.
- Marking a connection's question as noise still requires the machine-given id (`e21`), which moves
  if connections are inserted.
- Every new question is switched off by a checkbox — `safe`, starts again, watched, copies — and
  nothing in the drawing backs the checkbox. A drawing that guesses true everywhere is asked
  nothing; the honest and the careless look identical to the review. This is the first drawing's
  `stateful` stumble, one property wider.
- A job has no count of its own, so the transcoder's worker number (200) now sits on the queue's
  `consumers` — a property of the wrong block.
- The new UDP carrying fits one of the three live flows honestly; RTMPS (TCP) and the HTTP segment
  push stay misdescribed, with the truth in the label.

## Before and after

First drawing, as reviewed then: **12 questions, 4 cards, 7 marked noise, 5 kept**. The same first
drawing re-reviewed by the tool at the third pass: **22 questions, 9 cards** — the ten new questions add
10 findings to the old drawing. This second drawing: **13 questions, 7 cards, 6 marked noise, 7
kept**. (After the tool changed again, as the drawing stands now: **14 questions — High 0, Consider
10, Info 4 — 6 cards, 5 marked noise, 9 kept**; see the last section.)

Stumbles gone:

- The two High questions about browser tabs and the hang question on the chat session are gone —
  the client block removed the first drawing's largest class of noise (3 of 7 marks).
- The database questions on the two file stores are gone: no more "primary fails" shape over blob
  stores, no more backups question on the rebuildable renditions, no more ten-times question on the
  originals (first drawing: 1 of the 3 wrong ten-times marks).
- Streams say "continuous"; the live flows no longer read as request/response with a wrong timeout.

Stumbles remaining (all re-marked noise, same reasons as the first report):

- Ten times read traffic on Chat history and on the Watch-time warehouse.
- Retry-storm question on the search indexer's batch rebuild.
- The cache-beside-reader toggle, the single `consumers` number, and the unread `stateful`.

New since the change:

- The new questions misfire where the old ones could not reach: write-behind counters (staleness
  premise backwards) and a derived index (backups premise wrong). Two new noise marks of a new kind.
- The honest job is silent: both job questions are answered by checkboxes, so the first real test of
  the job block on this system asked nothing — and the job cannot say the one number (runs at once)
  that its queue's lag question would need.
- `deadLetter: true` now silences the queues entirely; nothing asks who watches the dead-letters.
- No High question at all remains: the review's top-severity layer is empty for a system whose real
  risks (region loss, viral skew, chat gateway death) are all unasked.

## What would help most

1. **Read `stateful` — and give the question it should change.** The search index declares it is not
   the only copy and the review still asks it about backups. A rule that reads `stateful: false` and
   asks "how is this made again, and how long?" would fix the worst noise mark of this drawing and
   answer the first report's oldest rough edge.
2. **A count and a lag question for work that is a pool.** A job (or queue) that can say how many
   workers run and can be asked "what happens when this falls behind by hours?" would reach the
   largest queue in the drawing and the transcoding farm — the two biggest risks the tool cannot
   point at.
3. **A question that knows a cache can be emptied and a key can be hot.** "What happens when this
   cache empties at once?" and a scaling question about one hot object would raise the viral-video
   failure that no current question touches, and stop the cache-beside-reader toggle from deciding
   whether ten-times traffic is asked at all.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system.

The review line as it reads now: **14 questions** (High 0, Consider 10, Info 4), shown as **6
cards**; **5 marked as noise**, 9 kept, and no mark matches nothing.

The new and changed questions, one line each:

- **What happens when this stream stalls?** (new, Consider, the three live lines) — **kept.** The
  right question about the one part of this system that really stalls, and right at Consider while
  no time is chosen; the second round asked nothing about live at all. It was then silenced
  honestly: the stall times are now on the lines (below), because the design truly treats a silent
  stream as lost. What remains is the half of its own suggestion it does not ask — "say what happens
  then" — now under missing.
- **What happens at ten times read traffic?** (Info) of *Video metadata* and *Precomputed
  recommendations* — **kept, twice.** These are new: the cache beside the reader used to silence
  both. Each line is labelled "on cache miss", so the drawing does say which reads the cache takes
  and the question's reason ("nothing in the diagram says which of its reads that cache takes") is
  false for these two lines; but the question its check lands on — can the store absorb the misses
  at ten times — is exactly the metadata-cache-herd question this report already had under missing.
  Right question, right strength (the cache does take the routine reads), from a partly wrong stated
  reason.
- **What happens at ten times read traffic?** (Info) of *Like totals*, same finding with a changed
  reason — **still noise.** The softened reason ("a cache beside a service is often there for
  something else") does not repair the premise here: the totals' only read is the once-per-counter
  warm, ten times viewer traffic does not ten-times it, and the like cache is written through. The
  mark stays; its quote of the card's check is updated to the new wording.
- **How is this database brought back after a mistake?** — no longer asked of the *Search index*,
  because `stateful: false` is read at last. The mark against it matched nothing and is removed.
  **The change is right**: take-backups was the wrong remedy for a rebuilt index, which is exactly
  what the mark said. But the question the mark asked for instead — how long a rebuild takes, does
  search degrade meanwhile — is asked by nothing, and with three replicas the tool now says nothing
  at all about the index. The wrong question is gone; the right one still does not exist.
- The other changes reach nothing here. No line in this drawing has a timeout of 0 (so no High
  stall and no High hang), no one-instance worker is fed by a queue, and the widening of the
  ten-times question to stores of files reaches nothing because the originals are read by a job and
  the renditions by the CDN — neither counts as a service. The widening to every read store is what
  produced the two new Info findings above.

What changed in the drawing:

- The three live stream lines carry their stall times now, because a stream's timeout finally means
  the time after which the stream is treated as lost, and these designs truly have one:
  contribution feed 10 s (an encoder that stops sending is dropped), mezzanine 5 s (a real-time UDP
  link silent for five seconds is lost), segment push 15 s (about three four-second segments without
  a new one declares the live entry dead). With the times written, the stalled-stream question
  stands down; that is not the question being answered — what happens *then* is under missing.
- The noise mark on the Search index's backups question is removed (it matched nothing).
- One line added under missing: what happens when a live stream is treated as lost.
- Nothing else was touched. The Search index has carried `stateful: false` since the second
  drawing; every other value is the drawer's.

Whether the three asks are met:

1. **Read `stateful` — and give the question it should change**: **partly met.** It is read, and the
   worst noise mark of this report stands down because of it; but the question it should become
   ("how is this made again, and how long?") was not written — only a single-replica made-again
   store gets a gentler primary-fails question, and this one has three replicas, so it is asked
   nothing.
2. **A count and a lag question for work that is a pool**: **not met.** A job still cannot say that
   200 transcode runs go at once, and nothing asks when the transcode queue falls behind.
3. **A question that knows a cache can be emptied and a key can be hot**: **partly met.** The
   cache-beside-reader toggle no longer decides *whether* ten-times traffic is asked — every store a
   service reads is asked, and the toggle now decides only Consider or Info, which is the honest
   distinction. Still nothing asks what happens when a cache empties all at once, or about one hot
   object.

One more stumble of the kind this report already recorded: the honest stall times join the
checkboxes (`safe`, starts again, watched, copies) as a value that silences its question instead of
opening the next one. A decided drawing is asked nothing about the thing it knows most about.

## After a region became a kind of group

A region is a kind of group since 13 December, and the main region says `region` here where it said `zone`. Nothing else in the drawing changed, and no question changed with it.
