# Web search (like Google Search)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Web search (like Google Search)](images/web-search.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 36 | 45 | 10 | 4 | 4 |
| Second, with the app after its first changes | 38 | 47 | 9 | 4 | 1 |
| Second, at the third pass | 38 | 47 | 10 (High 0, Consider 8, Info 2) | 4 | 2 |

## What was drawn

The same system in two halves as the first drawing. **Serving**: a searcher's browser page (a client now) reaches a front end; the frontend checks a query cache, calls query understanding (with spelling and rewrites), and calls a query coordinator that fans one query out to every index shard server in parallel under a shared deadline, while an ads selector runs an auction in parallel; snippets come from a snippet cache over stored page copies (a file store now), thumbnails from a thumbnail file store; queries and clicks are logged. **Indexing**: a URL frontier schedules fetchers, which resolve DNS, obey robots.txt, fetch from the web, render pages with JavaScript, and extract; extractors write the page repository and the link graph, feed the frontier back, and enqueue pages for the index build (a job now), which consults spam scoring, publishes new shard files to the inverted-index file store that are pushed out to the serving servers; a ranking training run (a job) learns from the query log warehouse; a thumbnail build (a job) regenerates thumbnails. Webmasters reach Search Console through a client page; advertisers through an ads console page. 38 blocks (3 clients, 16 services, 3 jobs, 3 databases, 4 file stores, 2 caches, 2 queues, 1 load balancer, 1 external system, 3 users), 2 groups, 47 connections.

## What changed since the first drawing

- The results page, the Search Console page and the ads console page are `client` blocks, reached by `uses` lines from their people.
- The index build, the thumbnail build and the ranking training run are `job` blocks.
- Page copies (snippets), the page repository, the thumbnails and the inverted index master are `fileStore` blocks, all `rebuildable`; their replicas were re-read as copies at the same numbers. No other value from the first drawing turned out implausible, so none was changed.
- The crawl fetch and the model push say `safe: true` (a GET; the same bytes written again).
- Nothing in this system streams, so the new `stream` word drew no edge.

## Blocks that were missing

- **One index, many shards** — still `instances: 9000` on one service; nothing says "partitioned".
- **A shared deadline across a fan-out** — still one call edge with a timeout; nothing says partial answers are expected and merged.
- **Serving copies held in memory, refreshed by push** — still `sends` over file from store to servers; nothing marks the pushed copy as what queries actually touch.
- **Derived-and-fresh for databases, not just file stores** — `fileStore` gained `rebuildable`, but the link graph is a `database`, so it can only say `backups: false`, which invites the wrong question; freshness is still in notes.
- **A completion deadline on a job** — the job can say it restarts and is watched, not whether it finishes in time; the build's deadline is a note.
- **Crawl politeness** — still labels and notes.
- **Cache behaviour** — hit rate, hot keys, flush cost, event-driven invalidation; the ttl is still the only cache word.
- **The web as an adversary** — still one `externalSystem`.
- **Many serving cells** — still one group.
- **Query logs as personal data** — still a note.
- **An auction where no ad winning is normal** — still a call with a timeout.

## Questions asked

Questions: 9 (High 0, Consider 9, Info 0), shown as 4 cards. Marked noise by the drawer: 1.

I would keep 8; 1 is noise; 1 of the kept ones is asked for the wrong stated reason (kept for its question, not its reasoning).

The worst three:

1. **"What happens when retries pile onto a struggling dependency?" — `core-retry-without-breaker` — of: "Ranking training run sends messages to Index shard servers by file" (e21).** One retry of a model file push cannot pile onto anything. Marked noise. The real conversation about this line is rollout health — pause the push while shards struggle — which is not what the rule asks.
2. **"How is this database brought back after a mistake?" — `core-db-no-backup` — of: Link graph.** The question is worth asking (how long does a recompute from the page repository take), but the rule's reason — replicas all keep the bad write, only a copy from before the mistake undoes it — is false for derived data, which is undone by recomputing from its source. Asked with the wrong reason, and aimed at the least critical of the five derived stores.
3. **"What happens when the downstream hangs?" — `core-no-timeout` — of: "Thumbnail build reads from Page repository" (e42).** Kept — the gentle, no-timeout-chosen form is right for a batch read — but of the four hangs asked, this is the one whose consequence (stale thumbnails) a reviewer would rank last; the same question about the index build matters far more and the tool cannot tell them apart.

## The new questions

The ten new rules; only two of them asked anything of this drawing.

- **`core-stateful-service` (asked, ×2 — index shard servers, URL frontier):** wanted here, the best asks in the review. The shard servers' state is the index slice itself, and the frontier's state is the crawl schedule; both are conversations a review should have.
- **`core-db-no-backup` (asked, ×1 — link graph):** wanted as a question, wrong reason (see above).
- **`core-file-store-one-copy` (not asked):** right to be silent — every file store honestly has 2–3 copies — but its rebuild-cost variant exists only at one copy, so the rebuild conversation for the big derived stores never happens at any honest value.
- **`core-cache-no-expiry` (not asked):** right — both caches have honest ttls — and the stampede question it cannot ask remains the missing one.
- **`core-cache-one-instance` (not asked):** right — 60 and 40 instances are the honest values.
- **`core-queue-single-consumer` (not asked):** right — 300 and 20 consumers are honest.
- **`core-queue-no-dead-letter` (not asked):** right — both queues honestly have dead-letter paths.
- **`core-job-not-restartable` (not asked):** the builds honestly are restartable — but asserting the flag ends the inquiry exactly where a review would begin: where does a rerun resume, how much redo does a crash cost.
- **`core-job-unwatched` (not asked):** right at these values — a build that misses its deadline is definitely alerted on — though the question that matters is lateness, not silence.
- **`core-retry-not-idempotent` (not asked):** right — the two retrying connections are truly harmless to repeat, and saying `safe` is the new word earning its keep.

## Questions missing

Nothing asked, and a person at the review would ask:

1. How fresh is the index end to end, from a page changing to it being searchable, and which part of that is the build falling behind the crawl?
2. When one shard slice is slow or dead, does the query wait for it, and what does the slowest one percent of queries look like?
3. What is the query cache hit rate, and what happens when a news event turns one query into a million uncached ones a minute?
4. A spam wave passes the scorer: how is it noticed, how fast can results be fixed, and what does a wrong manual action do to an honest site?
5. What is kept from query and click logs, for how long, and who can read it?
6. Can the ads path make the organic results slower or wrong, and what shows when the auction returns nothing good?
7. During a shard version flip, one query can see two versions of the index: does that change any answer, and how is it watched?
8. A site blocks the crawler or its robots.txt changes: how fast does the index notice, and does a mistake take a whole site out of results?
9. A whole serving cell is lost: how much spare capacity is in the other cells, and does traffic shed, queue, or fail?
10. How is a bad query rewrite or spelling suggestion caught before it quietly hurts results for millions of queries?
11. The build says it starts again: where does a rerun actually resume, and how much of a day's work does a crash redo?
12. Does the index build finish inside its deadline every day, and what is served when it does not?

Of the first report's ten missing questions, none is asked now. All ten are still the right list, and 1–3 are still the ones the tool has no way of reaching: freshness, tail latency under fan-out, and cache stampedes.

## Rough edges

- The one derived database is asked how it comes back from a mistake, for a reason that is false for derived data; the four derived file stores, where rebuild cost is the real story, are asked nothing because they have copies. The backup question lands on the least critical of the five derived stores.
- The ten-times-read rule went silent on the query log warehouse by accident: the trend watcher writes to the query cache, so the rule takes that cache to be in front of warehouse reads it never touches. Had the one warming line not been drawn, the noise marked in the first drawing would come straight back.
- `instances: 9000` is still an invented number standing for a partitioned index, and reads as a precision nobody has.
- One edge still stands for a fan-out to thousands of shard servers, so the drawing looks like one small call where the whole product sits.
- A job is a better shape for the build than a service was, but the questions it earns (starts again, who is told) are still not the question that matters for a pipeline: does it finish in time.
- The two console pages are honest as clients, but they cost two blocks that carry no review weight; a person at a whiteboard would not draw them.

## Before and after

First drawing as made: 10 questions, 4 cards, 4 marked noise. The same first drawing under the tool at the third pass: 19 questions, 7 cards, 4 noise. This second drawing: 9 questions, 4 cards, 1 noise.

Gone: the first drawing's worst noise is gone and for the right cause — the browser page is a client, so nothing asks about an instance of it dying, and nothing asks about calls leaving people's devices piling up. The three ten-times-read noises on batch-read stores are gone for the right cause too: their readers are jobs now, and the rule counts only service reads. The undrawn fan-out, partitioned index, freshness and personal-data gaps remain undrawn, as they were.

Remain: everything the first report called missing is still missing — all ten questions, led by freshness, tail latency and cache stampede. The invented `instances: 9000` and the one-edge fan-out remain.

New: a quieter review that says more of what it does say. Nine questions, all Consider, of which eight are genuinely wanted; the single-instance and timeout rules now aim well (the four no-timeout asks are exactly the batch reads the first report praised, and only those). New stumbles of its own: the backup rule asks its question with a reason that is wrong for derived data; the read-traffic rule's cache-beside guess went silent on the warehouse by accident rather than understanding; and the job's restartable and watched flags end their inquiries at the point where a review would start them. High is empty, and for a system this size that is honest — the tool's firm questions are about small-system failure modes, and the dangers that would sink this design are all in the missing list.

## What would help most

1. **A way to say one thing is many parts.** A block that is one logical thing partitioned into slices, each slice with copies, would replace `instances: 9000` and let the tool ask about a slice dying and about the query that must touch every slice — the two questions at the centre of this design.
2. **Derived-and-fresh as a first-class word, on databases as well as file stores.** A `derived from` with a freshness figure would move the backup question off the link graph, give the file stores a rebuild-cost question at honest copy counts, and put freshness — the number this system is actually reviewed on — on the drawing instead of in notes.
3. **A deadline on a job, and a cache question that is not answered by a ttl.** "Must finish by when, and what happens when it is late" is the whole conversation about the index build; "what happens when a popular entry expires or a hot query goes uncached" is the whole conversation about the two caches. Neither can be said today.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system. Only what the newest changes to the tool made new or different was judged; the numbers and judgements above are left as the record of the second drawing, and this section is the drawing as it stands now.

The review's line as it reads now: **Questions: 10 (High 0, Consider 8, Info 2), shown as 4 cards. Marked noise by the drawer: 2.** I would keep 8 of the 10.

Each new or changed question:

- **"What happens at ten times read traffic?" — `core-db-no-cache`, Info — of: Thumbnails. Kept.** The rule now reads file stores as well as databases, and no longer lets a cache beside the reader silence it. This is the one store in the drawing where the question's premise truly fits: the frontend reads thumbnails per query, so ten-times query traffic is ten-times thumbnail reads, and the Info's new caveat is honest here — nothing says the query cache takes these reads, because it does not.
- **"What happens at ten times read traffic?" — `core-db-no-cache`, Info — of: Query log warehouse. Noise (newly marked).** The premise the first report already rejected about this store, back in gentler clothing. Its only service reader is the trend watcher, polling at a rate we set; its heavy reader, the training run, is a job the rule does not count. The new Info form adds a check — does the cache beside the reader take these reads — whose honest answer is a trivial no: the query cache is warmed by the trend watcher, it does not stand in front of the warehouse, and no cache should. A warehouse's scaling conversation is sharding and scan cost; this is still not it.
- **"How is this database brought back after a mistake?" — `core-db-no-backup` — of: Link graph. No longer asked.** Databases can now say they can be made again, and the link graph truly can — the drawing has said so in its notes and wishes since the first report — so it now carries `stateful: false`. The question the second report kept (for its question, against its reason) is gone, and the false reason went with it; but the good half of that conversation, how long a recompute from the page repository takes, is now asked by nothing at any value. The link graph has two replicas, so the new gentle question about a single-replica derived store does not reach it either. One kept question was lost together with one wrong reason, and the right question still has no home.

Changed rules that asked nothing here, and so had nothing to judge: the new stream-stall question (nothing in this system streams); the softer firm ask on a job's line at timeout 0 (no job line here says 0; the four gentle batch-read asks are unchanged, and they remain the best-aimed questions in the review); the queue-handed worker at Consider (no service here runs a single instance); the reworded reason on an unwatched job (all three jobs are watched).

What was changed in the drawing, and why: the link graph got `stateful: false`, because that is the truth about it and the tool can now carry it; a noise mark was added for the warehouse ask above; a line was added under `changes` saying both. Nothing else was touched: the ads index and the query log warehouse are primary records, so they rightly keep the default; the earlier noise mark on the model push (e21) still matches and stays.

The three changes asked for most, judged against what changed:

1. **A way to say one thing is many parts — not met.** The index is still one block with an invented `instances: 9000`, and the fan-out is still one edge.
2. **Derived-and-fresh as a first-class word, on databases as well as file stores — partly met.** A database can now say it can be made again, and the backup question with its false reason is off the link graph, exactly as the wish asked. But there is still no `derived from` and no freshness figure, and the rebuild-cost question on the four derived file stores still exists only at one copy, so at honest copy counts it is asked of nothing. The half of this wish this system cares most about — freshness on the drawing — is unmet.
3. **A deadline on a job, and a cache question that is not answered by a ttl — not met.** The job still cannot say when it must finish, and the caches' only questions are still gated on a missing ttl; High is still empty, and still honestly so for this system.
