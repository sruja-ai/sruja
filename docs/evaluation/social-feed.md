# Social feed (like X and Instagram)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Social feed (like X and Instagram)](images/social-feed.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 38 | 48 | 10 | 4 | 6 |
| Second, with the app after its first changes | 38 | 48 | 15 | 7 | 4 |
| Second, at the third pass | 38 | 48 | 14 (High 0, Consider 11, Info 3) | 6 | 4 |

## What was drawn

The same system and scope as the first drawing: a social network of short posts and pictures. Writing goes through the API to a compose service, which stores the post row, hands pictures to a processor (resize, strip location, check), keeps originals and renditions in stores of files, and puts delivery on a fan-out queue. Delivery has the two cases the design turns on: ordinary accounts get the post written into each follower's prebuilt feed; the account with ten million followers is merged at read time from the posts store over a hot-posts cache. Likes and views flow through an engagement queue to trending and notifications and out to Apple and Google push; search is an index fed by a second consumer group; direct messages go through gateways holding one open connection per device; every post and picture passes a moderation queue, with a person at a console for hard cases. Drawn from the agent's own knowledge of what is public about such systems. 38 blocks, 6 groups, 48 connections — the same counts as the first drawing, with two services become clients, two databases become file stores, and one call become a stream.

## What changed since the first drawing

- The phone app and desktop web app are `client` blocks now, joined from their people with `uses` lines; nothing is asked about them.
- Original pictures and picture renditions are `fileStore` blocks now (originals 3 copies, not makeable again; renditions 3 copies, makeable again).
- The held-open direct-message session is a `stream` over WebSocket now, not a call, so it is not asked about hanging.
- Connections whose repeat is harmless by this design's own working say `safe: true`: the picture processor's file writes (same bytes, same key) and the indexer's rebuild of a post's entry.
- Connections a report needs to name have explicit ids, so a noise mark no longer moves when connections are inserted.
- No property value was tuned to bring a question in or out. One judgement changed: the counters-cache question, kept in the first drawing, is marked noise this time (see below).

## Blocks that were missing

Eight places where nothing came near what was meant (full list in the drawing's `wishes`). Two of the first drawing's nine are answered — the client program and the store of files — and one is new:

1. **A conditional connection** (still the worst). "Write into followers' feeds only for small accounts; do nothing here for the large account, which merges at read time" is the central decision of the design, and the drawing still states its opposite.
2. **A held-open session that counts.** `stream` is near, but it reads as one continuous one-way flow of one connection. Nothing says one-per-device, both ways, twelve thousand to a gateway — so nothing can ask what a gateway's death does to its sessions.
3. **A derived-and-rebuildable database.** `rebuildable` exists on the file store only; the search index, which is made again from the posts, cannot say so, and the backup question arrives with the wrong remedy.
4. Also still missing: a ranking model and feature store, write-behind ("flushed in batches") on a connection, an image CDN, two consumer groups on one queue, and a region.

## Questions asked

The review asked **15 questions** (High 0, Consider 12, Info 3), shown as **7 cards**. **4 marked noise** by the drawer. Of the 15: **11 I would keep**, **4 are noise**, and 2 of the kept ones were reached for the wrong reason (see below).

Worst three, quoted:

1. **"What happens when the data behind this cache changes?"** (core-cache-no-expiry) of *Like and view counters*. A new question, on its first real ask, and it aimed at the one cache whose honest TTL is empty for the wrong reason: this cache is a write-behind buffer, newer than the totals behind it, emptied by the flush rather than by expiry. The premise inverts; the question this block deserves — what a flush loses — is asked nowhere, because the cache-loss question fires only at one instance and this runs six.
2. **"What happens at ten times read traffic?"** (core-db-no-cache) of *Follows graph*. Unchanged noise from the first drawing: the reads are one bulk scan per fan-out job and a bounded follow-list read during the merge; the question a reviewer wants is how long fan-out takes for ten million followers, which nothing can ask.
3. **"How is this database brought back after a mistake?"** (core-db-no-backup) of *Search index*. The question is fair and I kept it, but the reason and suggestion behind it assume a backup is the only undo; the honest answer — "it is made again from the posts" — is a word the tool cannot hear for a database.

Of the kept two asked for the wrong reason: the ten-times question on *Posts* fired through the moderation path's reads, not the timeline reads that make Posts the store everything hits (the right question by the wrong door, as in the first drawing); and the backup question on the search index above.

## The new questions

The ten new rules, each with whether this drawing was asked and whether it was wanted:

- **core-stateful-service** ("What happens to its state when an instance dies?") — asked of the direct-message gateway (12 instances, stateless). Wanted: the best question in this review, and exactly the gateway question the first drawing said was missing. It stops one line short, though: it asks about the instance's state, not about the thousands of open sessions a death strands.
- **core-db-no-backup** ("How is this database brought back after a mistake?") — asked of the search index. Half wanted: fair question, wrong reason and remedy for a rebuilt index.
- **core-file-store-one-copy** ("What happens if this store is lost?") — not asked; both file stores have three copies. Rightly quiet, and the old database questions about the picture stores are gone, which was the point of the change.
- **core-cache-no-expiry** ("What happens when the data behind this cache changes?") — asked of the like-and-view counters. Not wanted here; wrong premise for a write-behind buffer (noise above).
- **core-cache-one-instance** ("What happens when this cache is lost?") — not asked; no cache runs one instance. Rightly quiet, but the same shape will never fire at the CDN either, where loss of an edge pop is a real event.
- **core-queue-single-consumer** ("What happens when this consumer stops?") — not asked; every queue runs many consumers. Rightly quiet, though the rule reads one number for all takers and could not have seen the two-group case anyway.
- **core-queue-no-dead-letter** ("What happens to a message that keeps failing?") — not asked; every queue has a dead-letter. Rightly quiet. The queue question that matters here — keeping up at peak — is still unasked.
- **core-job-not-restartable** ("What happens if this job stops halfway?") — not asked; nothing in this system is a job.
- **core-job-unwatched** ("Who notices when this job does not run?") — not asked; nothing in this system is a job. Both job questions are silent for want of any block they fit, not because the system was bent around them.
- **core-retry-not-idempotent** ("What happens if this goes through twice?") — asked twice, of the two push connections (notification service and gateway to Apple/Google). Wanted both times: at-least-once push really can deliver twice. And the three writes that are safe by design now say `safe: true` instead of taking the question — five such questions in the first drawing's review as it stands now, down to two honest ones.

The new variants of the old questions: the gentle no-timeout and single-instance questions fired nowhere (clients are out of scope, the session streams, and every wait now has a timeout; no service runs one instance) — in the first drawing's review these were the two noise cards. The gentle ten-times (Info) fired on Profiles, Notifications and Prebuilt feeds, all read by the API beside caches that may not take those reads: a fair half-admission of the coarse cache check, kept.

## Questions missing

What a reviewer would ask that nothing asked (full list in the drawing's `missing`):

1. **The two cases of fan-out** — how long for ten million followers, what followers miss, what the read-time merge does to the posts store. Still the top of the list.
2. **Skew** — one celebrity post, one cache entry and one row, read millions of times in an hour. The only scaling question the tool knows is "ten times", evenly spread.
3. **Queue lag at peak** — whether the four queues keep up on New Year's Eve, and how stale timelines, notifications and moderation may be. The new queue questions ask about one consumer and a missing dead-letter, both already healthy here; keeping-up is still beyond them.
4. **Removal propagation** — how fast and how completely a take-down reaches feeds, caches, CDN and phones.
5. Also not asked: the notification storm (millions of pushes from one post, rate limits and drops); read-your-own-post versus followers' lag; who moderates direct messages; a gateway dying with its sessions; and what a counters flush loses between flushes.

## Rough edges

- A connection cannot be conditional, so the drawing still says the opposite of the design for large accounts.
- The cache check is still per service, not per read: any cache edge on a service covers every store it reads, so Profiles and Notifications get only the Info question. The new Info variant admits the doubt; it still cannot ask per store.
- `consumers` is one number per queue for all takers; two queues here have two independent groups each.
- The CDN as one cache puts `instances: 400` next to 6 and 12, and at that count the cache-loss question can never fire at it.
- `stream` is the nearest word for the DM session but reads as a continuous one-way flow of one connection; it cannot say one-per-device or thousands-per-gateway.
- `rebuildable` exists on the file store only; a rebuildable database cannot say so.
- Groups stand in for regions, `zone` the nearest kind.
- Nothing in this system is a job — the nearest candidate, trending, is a continuous consumer recomputed every few minutes, not work that starts and ends — so the job questions are silent for want of a block, which is honest but worth knowing when reading the numbers.

## Before and after

| | First drawing | Same file, tool as now | This drawing |
| --- | --- | --- | --- |
| Questions | 10 (High 2, Consider 8) | 22 (High 2, Consider 17, Info 3) | 15 (High 0, Consider 12, Info 3) |
| Cards | 4 | 9 | 7 |
| Noise | 6 | 6 (old marks) | 4 |

Gone, because the tool can now say it: the two High questions about phones and browser tabs as single-instance services; the hang question on the held-open session; the database questions on the picture stores (including "brought back after a mistake" of renditions, whose answer is "made again"); three of five "what if this goes through twice" questions, replaced by `safe: true` where the design truly repeats harmlessly; and the fragility of noise marks pinned to generated edge ids.

Still here: the conditional connection, the coarse per-service cache check, one number for all queue consumers, the CDN as one cache, regions as groups, and every missing question about the design's real risks (fan-out duration, skew, queue lag, take-down propagation, notification storms).

New: the review of an honest drawing of this system now has no High-strength question at all — which is right (nothing drawn is a single point of failure) and also shows that the tool's firmest questions are all single-point-of-failure shaped. Of the ten new questions, four fired and three were wanted (the gateway's state, twice about pushes; the backup question half-wanted), one was wrong-premised (the counters cache); six did not fire because the honest values here are already healthy — several consumers, dead-letters, three-copy stores, no jobs. The new queue and job rules are the ones this system's risks would have needed (lag, keeping up), and they are the ones that cannot reach it.

## What would help most

1. **A conditional connection (a "when" on a line).** Still the first wish of the first drawing and still unanswered; the push/pull split is this design's core, and until a line can say its condition, the drawing says the opposite of the design and questions are asked per store instead of per case.
2. **Say what a cache is for, and check per read.** Read-through vs write-behind would have turned the counters question into the right one (what does a flush lose); a cache attached to a read rather than to a service would ask ten-times per store; and a loss question that scales with instances would reach the CDN and the counters.
3. **Questions about keeping up, not just about presence.** The new queue questions ask whether a consumer and a dead-letter exist; the risk in this system is whether the queues fall behind at peak. A lag/backlog question (and one that knows a queue can have two independent consumer groups) would ask what a reviewer actually wants asked.

## After the tool changed again

The tool changed once more after the twenty second drawings were judged, and this drawing was judged again, only on what is new or changed.

The review now asks **14 questions** (High 0, Consider 11, Info 3), shown as **6 cards**, **4 marked noise**. Before this pass it asked 15 questions in 7 cards: the new stream question arrived and was answered off the page, and the backup question left for good.

Each new or changed question, kept or noise:

- **"What happens when this stream stalls?"** (core-stream-stalls, new) — asked of the held-open direct-message session while no idle time was set: **wanted**. It is the right question about a chat session — how long may a device send nothing before it is treated as gone — and it is the question the first drawing reached for when it called the timeout noise. It no longer fires, because the drawing now carries the answer: the session pings every 30 seconds and is dropped after a minute of nothing. A stream's timeout finally means something that fits it; the decision is on the page instead of in a prompt.
- **"What happens at ten times read traffic?"** (core-db-no-cache, Info — the reason changed to "a cache beside a service is often there for something else") — of Profiles, Notifications and Prebuilt feeds: **kept**, as before. The new reason is truer here — the timeline and hot-post caches are not in front of profile or notification reads, and the tool now says so itself instead of pretending the caches cover them. Still gentle, still per service: it cannot ask about one read.
- **"How is this database brought back after a mistake?"** (core-db-no-backup) — of the Search index: **no longer asked**. The store's "cannot be made again" (stateful: false) is read now, so a rebuilt index is no longer told to take backups. This was a question I kept last time, not one I marked; no mark is removed — all four of my noise marks (Follows graph, Direct messages, the counters cache, the indexer's unbreakered retries) still match, and none matched nothing.
- The other changed rules asked nothing of this drawing: it has no job (so nothing for the gentler job's-line rule), no one-instance worker fed by a queue, and no service reads the picture stores (the ten-times question still only reaches stores that services read).

What changed in the drawing, and why:

- The direct-message session is given `timeout: 60000` with a 30-second idle ping on its label. A chat gateway truly has a time after which a silent connection is treated as lost; the new meaning of a stream's timeout is the first place the drawing can say it. Not set to silence a prompt: the value is the plausible one, and the prompt's work — decide the time — is done.
- The search index's note was rewritten (the old one said only a file store could say it is made again), the answered wish — a database that can say it is derived and made again — was dropped from the wish list (now 7), and the rough edge about `rebuildable` being a file-store word was dropped with it (now 7). Both were true when written and are not now.

Are the three changes asked for most met?

1. **A conditional connection** — not met. The push/pull split is still invisible.
2. **Say what a cache is for, and check per read** — partly. The Info question's reason now admits a cache beside a service may be there for something else, which is a half-step; the check is still per service, the counters cache still takes the noise mark for a read-through premise, and the loss question still fires only at one instance.
3. **Questions about keeping up** — not met. No queue question changed; lag at peak is still asked by nothing.

One thing not in the three but asked for since the first report — a way for a rebuildable database to say so — is **met**.

## After a region became a kind of group

A region is a kind of group since 13 December, and the main region says `region` here where it said `zone`. Nothing else in the drawing changed, and no question changed with it.
