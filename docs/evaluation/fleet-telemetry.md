# Fleet telemetry (a million connected cars)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Fleet telemetry (a million connected cars)](images/fleet-telemetry.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 30 | 38 | 5 | 3 | 1 |
| Second, with the app after its first changes | 31 | 39 | 9 | 6 | 1 |
| Second, at the third pass | 31 | 39 | 11 (High 0, Consider 10, Info 1) | 7 | 2 |

## What was drawn

The same system as the first drawing. A million cars' telemetry agents (clients now) stream measurements over the mobile carrier network, carried as UDP, to the nearest of several intake regions; each region's balancer hands the flow to its intake, which checks the device cache and registry, and sends decoded batches into a regional buffer queue that absorbs bursts and can replay; a stream bridge replicates into a central stream, from which four independent consumers take at their own pace — alert rules (which page on-call), a lake pipeline writing parquet to a data lake file store, a dashboard feed into a recent-values cache, and a maintenance model reading and writing a feature store; a replay runner (a job now) backfills lake gaps; a lag monitor watches the stream and pages. A separate path rolls signed updates out to the cars: update service, rollout-plan queue, delivery tier reading signed packages from a file store; the cars' update agents (clients now) poll and download. The engineer reaches the dashboard through a client page. 31 blocks (3 clients, 12 services, 1 job, 2 file stores, 1 database, 3 caches, 4 queues, 2 load balancers, 2 external systems, 1 user), 2 groups, 39 connections, of which 3 stream over UDP.

## What changed since the first drawing

- The telemetry agent and the update agent are `client` blocks; no person is drawn using them, the car is its own client.
- The dashboard gets a client page between the engineer and the dashboard service.
- The data lake and the update packages are `fileStore` blocks at 3 copies; the lake says `rebuildable: false` (years of measurements are the primary record), the packages `rebuildable: true` (built artifacts, re-made and re-signed). The lake's replicas/backups were re-read as copies; no other value from the first drawing turned out implausible, so none was changed.
- The replay runner is a `job`: starts when a backfill is asked for, ends; restartable, honestly `watched: false`.
- The measurement flow is `stream` over `udp` from the car through the carrier to the intake balancers.
- The agent's poll and download say `safe: true`.

## Blocks that were missing

- **A fleet of devices as one thing** — how many cars, what firmware mix, what an offline car does with its hour of buffer, how a million reconnect. Used `client` plus a note. The client is finally the right block for a car, but it has no properties at all, so the one number this system is about — a million — is still unsayable.
- **A stream with retention, replay from any point, and several independent consumer groups, each with its own lag** — still a `queue` with four `takes`; four independent readers remain one number, 24.
- **Object storage with a retention rule** — used `fileStore`, copies 3, rebuildable false; the right block at last, but it can say neither how long things are kept nor what a year-long query costs.
- **Consumer lag as a first-class property** (a lag budget per consumer, and what happens when it is blown) — still a monitor service and a note; backpressure remains the design's central question with no home.
- **A sampling policy** — still a note.
- **A signed rollout protocol** (canary percentage, watch period, halt condition, rollback) — still a queue with the plan in a label; the drawing can show the queue but not the stop button.
- **The carrier network with coverage and cost per region** — still one `externalSystem`.

## Questions asked

Questions: 9 (High 0, Consider 9, Info 0), shown as 6 cards. Marked noise by the drawer: 1.

I would keep 8; 1 is noise (and its premise, not just its target, is what makes it noise); none of the kept ones is asked about the wrong thing.

The worst three:

1. **"What happens at ten times read traffic?" — `core-db-no-cache` — of: Device records.** Marked noise. The readers are our own services at rates we set — intake on cache misses, the update service at the pace of rollouts we schedule ourselves — so surprise read traffic is not how this store fails. It fires only because the update service happens to have no cache edge beside it; had the rule looked at how the store is read, it would not ask.
2. **"What happens if this goes through twice?" — `core-retry-not-idempotent` — of: "Stream lag monitor calls On-call paging service over HTTP and waits" (e_lag_pager).** Kept, but it is the second paging line asked the same thing as the alert rules' paging line: one conversation about paging duplicates is had twice here. Right about the line, redundant in the review.
3. **"What happens when retries pile onto a struggling dependency?" — `core-retry-without-breaker` — of: "Update agent in the car calls Update service over HTTP and waits" (e_agent_ota).** Kept — this is the real failure mode of the whole system — but it reads as if one car polled one service. The rule cannot see the fleet, so the question with the largest blast radius in the design arrives looking like the smallest.

## The new questions

Of the ten new rules, four asked something of this drawing; the six others were silent on honest values.

- **`core-retry-not-idempotent` (asked, ×3 — two paging lines, the lake write):** wanted here, the best of the new asks. A duplicate page and a duplicate parquet file are both real; the lake-write one is the only question in the review that touches double-counted hours, which is one of the system's deepest risks.
- **`core-cache-no-expiry` (asked, ×1 — Feature store):** wanted. Feature staleness — what the model reads when the numbers behind it are old — is a real question, and "entries live until overwritten" is the honest value that surfaces it.
- **`core-job-unwatched` (asked, ×1 — Replay runner):** wanted. A stalled backfill really does go unnoticed in such systems; watched false is the honest value and the question is the right one.
- **`core-db-no-backup` (not asked):** right — the one database has backups.
- **`core-stateful-service` (not asked):** right — with the cars re-typed as clients, no stateful multi-instance service remains; the state that matters (an hour of buffer in each car) moved outside what rules can see, which is the client's cost, not the rule's fault.
- **`core-file-store-one-copy` (not asked):** right at 3 copies — but its rebuild-cost variant exists only at one copy, so for the lake, where "what is lost is lost" deserves a conversation, nothing is ever asked at any honest value.
- **`core-queue-single-consumer` (not asked):** right — 8, 8, 24 and 6 consumers are honest; though "24 consumers" for four independent groups is a fiction the property invites, so the rule would be reading a made-up number.
- **`core-queue-no-dead-letter` (not asked):** right — all four queues have dead-letter paths.
- **`core-cache-one-instance` (not asked):** right — 8, 6 and 4 instances.
- **`core-job-not-restartable` (not asked):** right that a backfill is restartable — though the flag ends the conversation at "can it rerun" just before "what does a rerun of an hour-long backfill cost the live consumers".

## Questions missing

Nothing asked, and a person at the review would ask:

1. When a region's intake is cut off, what do its cars do with their measurements, and how long before the agent starts overwriting an hour of buffer?
2. The central stream is one block: when it is lost or must be rebuilt, how much of the day is gone, and from where does each consumer replay?
3. When a consumer falls behind, which signals are dropped or thinned first, who decides, and how is the gap recorded so the lake's holes are known?
4. Which measurements are kept for years and which are decayed early, and what does a million cars for ten years cost to keep?
5. A million cars reconnect after an outage or an update campaign: what does the reconnect curve look like, and what absorbs it?
6. An update misbehaves in the field: how does the fleet tell, how fast does the rollout halt, and what rolls a million cars back?
7. How are credentials rotated on a million cars nobody can visit, and what does a car whose keys were revoked do?
8. Clocks drift and offline cars send an hour at once: which timestamp decides order in the lake, and what reads double-counted hours?
9. What is each consumer's lag budget (dashboards may lag minutes, alerts may not), and where is it written down?
10. The backfill competes with live traffic for the same stream consumers: how much lag may the replay job add while it runs, who may pause it, and what is it forbidden to overtake?

Of the first report's nine missing questions, none is asked now. The most unreachable remain 3, 5 and 9 — backpressure, the reconnect storm, and lag budgets — which are the questions a reviewer of this system leads with.

## Rough edges

- The client is the right block for a car at last, but it carries nothing: no count, no offline behaviour, no firmware spread. The fleet is the system, and its scale and habits are a note again.
- The retry questions on the update path are the most important in this system, but the rule sees one car: the largest blast radius arrives reading like the smallest.
- The queue still has no retention, replay, consumer groups, partitions or per-consumer lag; four independent consumers of one stream are drawn as one number, 24.
- Backpressure, the design's central question, still has no home.
- The goes-through-twice conversation is had three times where twice would do: the two paging lines are one conversation, and the tool cannot group them.
- The lake-write idempotency question and the car-time ordering question are two halves of one real risk (a duplicate file double-counts an hour); the tool asks one and cannot connect it to the other.
- The brief's shape of a person using their device does not exist here: nobody uses the telemetry agent, so the car is a bare client with no `uses` line, and nothing in the tool distinguishes a device-client from an app-a-person-holds.
- Placing blocks by grid column and row by hand, with no view of the drawing; overlaps are only found by running the review.

## Before and after

First drawing as made: 5 questions, 3 cards, 1 marked noise. The same first drawing under the tool at the third pass: 13 questions, 6 cards, 1 noise. This second drawing: 9 questions, 6 cards, 1 noise.

Gone, for the right cause: the first drawing's strangest question — "what happens when this instance dies?" about a block standing for a million cars — is gone because cars are clients now. The goes-through-twice questions on the agents' poll and download are gone because they are genuinely safe to repeat and the new `safe` word says so. The read-traffic noise about Update packages is gone because a signed-package store is a file store now, which is the honest type.

Remain: the ten-times-reads noise on Device records, same premise as before, still firing for an adjacency reason. The fleet's size is still unsayable (the client has no properties at all), so the update-path retry questions — the most important in the system — still read one car at a time. The stream's retention, replay, consumer groups and lag are still unsayable; backpressure and the reconnect storm are still unasked. All nine of the first report's missing questions are still missing.

New: four of the ten new questions fire and all four are wanted — the idempotency card in particular turns out to be the only place the review touches double-counted hours. New stumbles: the idempotency conversation is had twice about two paging lines the tool cannot group; and the wrongly-suppressed lake question from the first report was not fixed but re-typed out of existence — a file store is never asked about read traffic, so what a year-long query across a million cars costs is asked by nothing, at any values.

## What would help most

1. **Give the client a body, or let one client stand for many devices.** A count ("a million"), an offline behaviour ("buffers an hour, then overwrites"), and a reconnect behaviour would make the fleet a first-class thing, turn the retry questions' magnitude from one car into the fleet, and give the reconnect-storm and credential-rotation questions somewhere to live.
2. **Give the queue the facts a stream has:** retention, replay from a point, named consumer groups with a lag budget each. That is where backpressure — the question this design turns on — would finally be askable, and it would stop four independent consumer groups being one made-up number.
3. **Ask per connection-group and per store, not per line and per adjacency.** The two paging lines are one conversation asked twice; Device records is asked about read traffic because of which services happen to sit next to it; and a file store with 3 copies is asked nothing about what its loss or its query cost means. Rules that grouped by what the conversation is, rather than by which line carries it, would ask fewer and better questions.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system. Only what the newest changes to the tool made new or different was judged; the numbers and judgements above are left as the record of the second drawing, and this section is the drawing as it stands now.

The review's line as it reads now: **Questions: 11 (High 0, Consider 10, Info 1), shown as 7 cards. Marked noise by the drawer: 2.** I would keep 9 of the 11.

Each new or changed question:

- **"What happens at ten times read traffic?" — `core-db-no-cache`, Consider — of: Update packages. Noise (newly marked).** The rule now reads file stores as well as databases, and the question the first report marked noise about this store came straight back. Its only reader is our own delivery tier, fetching packages at a rollout pace we set; surprise read traffic is not how a signed-package store fails, and the real question is how a campaign is paced. It fires because delivery happens to have no cache beside it — the same adjacency reason as before, now reaching the honest block type.
- **"What happens at ten times read traffic?" — `core-db-no-cache`, Info — of: Data lake. Kept.** The first thing the tool has ever asked about reading the lake, which the second report named as a gap that had been re-typed out of existence. It only gestures at the real question — what a year-long query across a million cars costs — but at Info, with the honest caveat that the recent-values cache beside the dashboard does not take these reads, it opens that conversation instead of silencing it. Kept, with the caveat that it reaches the cost question sideways, not head on.
- **"Who notices when this job does not run?" — `core-job-unwatched`, Consider — of: Replay runner. Kept, now with a true reason.** The rule's reason changed: it used to say the job starts from a clock, which is false for a backfill started by a request; it now says a clock or arriving work. The question was kept at the second round anyway; the reason finally fits the job it is asked about.
- **"What happens at ten times read traffic?" — `core-db-no-cache`, Consider — of: Device records. Unchanged; the earlier drawer's noise mark still matches and stays.** The rule's new reach and its new cache rule change nothing about this finding: it fires at the same strength, for the same adjacency reason and on the same wrong premise as at the second round.

Changed rules that asked nothing here, and so had nothing to judge — except where their silence is itself the finding: the new stream-stall question, the one new firm (High) question this system could have earned, asks nothing, because all three stream edges run between blocks outside the system's services — car to carrier, carrier to balancer — and the rule counts only streams with a service or a job at one end. The stall of the measurement flow, the exact thing the rule was written for, is asked of nothing at any strength; that silence is the biggest miss of this round for this drawing. Also silent: the softer firm ask on a job's line at timeout 0 (the replay write has a timeout), the queue-handed worker at Consider (no service here runs a single instance), and the derived-store variants of the backup and single-replica questions (the one database is primary, with backups and three replicas).

What was changed in the drawing, and why: no value was changed. Device records is primary registry data — car identity, keys, firmware versions — so the new cannot-be-made-again word rightly stays ticked for it; no time after which the measurement flow is treated as lost is decided anywhere public, so no stream timeout was invented, and the stall rule would not read one on these edges in any case. The additions are the noise mark on the Update packages ask and a line under `changes` recording why no value was touched.

The three changes asked for most, judged against what changed:

1. **Give the client a body, or let one client stand for many devices — not met.** The client still has no properties at all; the million is still a note, and the retry questions on the update path still read one car at a time.
2. **Give the queue the facts a stream has: retention, replay, consumer groups, a lag budget each — not met.** Four independent readers of the central stream are still one made-up number, 24, and backpressure still has no home.
3. **Ask per connection-group and per store, not per line and per adjacency — partly met.** The read-traffic rule now asks per store and counts file stores, which is why the lake is finally asked something about being read. But it still decides by cache-adjacency — Device records and Update packages are both asked because of which service happens to sit beside them — and the two paging lines are still two conversations. The new stall rule is per line too, and its line condition keeps it off the one flow that matters here.

## After a region became a kind of group

A region is a kind of group since 13 December, and the two intake regions say `region` here where they said `zone`. Nothing else in the drawing changed, and no question changed with it.

The same day brought a question for a block drawn under one name in two regions. The two intake regions hold the same three blocks, so the review now asks **"What moves traffic to the standby when this region fails?"** (core-region-standby, Consider), in one card, of the regional intake balancers, the intakes and the regional buffers. It is the question this page asked for under "Questions missing" — what the cars do when a region's intake is cut off — asked of the drawing at last. Nobody has judged whether the words are the right ones for it.
