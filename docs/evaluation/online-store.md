# Online store: marketplace checkout and orders

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Online store: marketplace checkout and orders](images/online-store.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 38 | 50 | 8 | 2 | 2 |
| Second, with the app after its first changes | 45 | 60 | 11 | 3 | 2 |
| Second, at the third pass | 45 | 60 | 12 (High 0, Consider 11, Info 1) | 4 | 2 |

## What was drawn

The same marketplace as the first time, redrawn with the new blocks: 45 blocks and 60 connections
(16 services, 8 databases, 4 caches, 2 queues, 3 jobs, 2 file stores, 2 client apps, 2 people, a
load balancer, 5 external systems, 2 groups, 4 notes). Customers and sellers reach an API load
balancer through their browser apps; checkout calls promotions, inventory, fraud, payment and order;
order events go to a queue that inventory, notification and delivery take from; carriers, email and
push are outside; recommendations rebuild from an activity queue. The reservation sweeper, a picture
preparing run and a nightly index rebuild are job blocks now; pictures live in two file stores
behind the CDN; the payment line says it is safe to repeat because the provider recognises the
idempotency key. Drawn from my own knowledge of how large marketplaces publicly describe checkout
and order systems, simplified and guessed where nothing is public; I did not search the web.

## What changed since the first drawing

- The two browser apps are `client` blocks, reached by `uses` lines from the people; nothing is
  asked about them, and the people no longer call the load balancer themselves.
- Product pictures are two `fileStore` blocks (seller originals, 3 copies, not rebuildable;
  renditions, 2 copies, rebuildable) with a picture-preparing `job` between them; the CDN fetches
  renditions.
- The reservation sweeper that was a note is a `job` block, and so are the picture run and a
  nightly full re-index; each says whether a stopped run starts again and who is told.
- Lines the design truly makes harmless to repeat say `safe: true`: payment → payment provider
  (idempotency key), and the two index-write lines (a repeat writes the same document).
- Storefront → catalogue is a `reads` line now (it always was a read; as a `call` the new rule asked
  what a repeated product query does).
- Payment records are read back by the payment service now (status, reconciliation); the first
  drawing had a write-only line.
- Nothing in this system streams, so no line `stream`s and none goes over `udp`: pictures are
  fetched as files, not played.

## Blocks that were missing

- **A derived, rebuildable read model** for the search index. Still a `database`, so the review
  still asks about a failing primary and backups for something that can be thrown away and rebuilt
  (now nightly, by a drawn job — but the index block itself still says nothing about being derived).
- **A durable key-value store** for the basket. Still drawn as a `cache`; the TTL now says the
  expiry, but nothing asks what happens to the baskets when the store is lost.
- **`safe` with a scope and a lifetime.** The new flag lets the drawing say "a repeat is harmless",
  but not what makes it so, for whom, or how long: the 48-hour key lifetime that bounds the payment
  claim lives only in a note, and after 48 hours the line still claims safety.
- **Consumer groups.** Three groups take the order events, each with its own retry policy and its
  own dead-letter; one queue block with `consumers: 3` merges them.
- The carried-over absences: a checkout that is one all-or-nothing step with undo; named messages
  with a shape; money steps (authorise, capture, refund); an access rule on a read; a latency budget
  across a path; and an expiry on database rows (the 20-minute stock reservation).

## Questions asked

The review asked **11 questions** — High 0, Consider 11, Info 0 — shown as **3 cards**. Marked
noise: **2**. I would keep **9**, mark **2 as noise**, and call **0 wrong outright** (none asked
about the wrong thing; the two noise ones ask a fair question of a thing it does not fit).

The worst three:

1. "What happens at ten times read traffic?" of the **Search index**
   (`core-db-no-cache`). The index *is* the read-scaling layer, scaled by adding index copies and
   now rebuilt nightly by a drawn job; the suggestion nudges towards caching a copy of a copy, and
   what I would ask at ten times traffic (sharding, index size, slow queries) is not what it asks.
2. "What happens at ten times read traffic?" of the **Shipment records**
   (`core-db-no-cache`). Written from carrier webhooks, read as a trickle through the order; ten
   times customer traffic does not become ten times shipment reads.
3. "What happens if this goes through twice?" of **Notification service calls Email provider**
   (`core-retry-not-idempotent`). Kept, but the weakest kept question: a duplicate email is a
   nuisance, not a review topic for a marketplace checkout. Right at Consider strength; I would not
   fight to keep it.

Worth noting is a question the review *stopped* asking between my two versions of the same truth:
I made payment → payment records a read-write line (honest — the service reads attempts back), and
no question appeared, because the idempotency-key store sits beside the payment service and the rule
takes the neighbouring cache to be absorbing those reads. It absorbs nothing; it is a different
thing. The new "cache beside it" logic silently exempted a database nobody cached.

## The new questions

Of the ten new questions, this drawing was asked **one**: "What happens if this goes through
twice?" (`core-retry-not-idempotent`), 3 findings. **Wanted, and the best new thing**: of the parcel
carriers (a repeated booking is a real
duplicate cost) it is exactly the question a person would ask; of email and push it is fair and
gentle. Of payment → provider it was *not* asked, because the drawing now says `safe: true` — which
is what the first drawing begged to be able to say, but the flag then ends the conversation: nothing
asks what makes it safe or when the claim expires. The other nine new questions were not asked at
all, because the honest values of this system leave them unasked (stores have copies, caches have TTLs and
instances, queues have several consumers and dead-letters, jobs are restartable and watched, no
service is stateful, every database is backed up). That is the right outcome for this system, but it
shows what the nine are: they fire on unset and default values, and a drawing with plausible
production values silences them all — they are shape-checks more than design questions. This drawing
cannot say whether they would be good questions where the conditions hold.

## Questions missing

- The payment line says safe to repeat and the question is gone; nothing asks what the claim rests
  on, what happens when a repeat arrives after the 48-hour key has expired, or who reconciles a
  capture that succeeded but was never heard about.
- Payment records are read back by the payment service, and the review says nothing about them: the
  key store beside the service is taken to be absorbing those reads, and it is not.
- The customer double-clicks Place order: checkout declares no retries, so the at-most-once question
  is never asked of the most important money edge; the rule waits for a retries number the
  highest-stakes edge will never honestly carry.
- Two buyers take the seller's last item at the same moment: what stops both reservations
  succeeding, and what does the loser see?
- If the payment provider is slow for an hour at peak: orders queued and confirmed by email later,
  or refused?
- Checkout died after the capture but before the order was created: who notices, and what is owed?
- The end-to-end checkout budget (address, fraud, payment, order), and which hop may exceed its
  share.
- Index freshness: per-change indexing falls behind at peak and the nightly rebuild can overrun into
  the trading day; how far behind is allowed?
- A fraud score does not arrive in time: wait, manual review, or ship, and who watches the queue?
- Carrier webhooks: authenticated? the same event twice? an event for an order we have no row for?
- A refund fails at the provider: who retries, who is told, what does the customer see?
- Recommendations for a customer with no history, and how stale the shelf may be.
- The client apps are versionless: how long do old app versions work against a changed API?

## Rough edges

- `safe: true` is a bare tick with no follow-up; it silences the question that matters most on a
  money line, and nothing asks what makes it true, for whom, or for how long.
- Whether "what happens if this goes through twice?" is asked of a read depends on the word on the
  line: `reads` is exempt, `call` is asked. The same HTTP request gets the question or not depending
  on which honest word the drawer picked.
- A cache anywhere beside a service is taken to absorb its database reads; the idempotency-key store
  exempted the payment records without being on that read path.
- A job says whether a stopped run starts again and who is told, but not when it runs or what
  triggers it; every minute and nightly live in notes.
- Cache or database still decides which questions are asked, not what the thing is (basket, index).
- Labels still carry message names, money steps, access rules and fallback behaviour.
- The group's rectangle is still computed from its children; placing stores beside a wide group is
  trial and error (the cluster's right edge lands exactly on the next column).
- Two carriers are still one block; per-carrier failover cannot be said.

## Before and after

First drawing as reviewed then: **8 questions, 2 cards, 2 noise**. The same first drawing reviewed
by the app at the third pass: **14 questions, 3 cards, 2 noise** — the new rules added six
"goes through twice?" findings to the old drawing, five of them on lines where a repeat is plainly
harmless (product reads, index writes, provider calls the idempotency key already covered), because
the old drawing had no way to say safety. This second drawing, as the tool asks it after changing
again: **12 questions (High 0, Consider 11, Info 1), 4 cards, 2 noise** — see the last section.

Gone: the old drawing could not say where pictures live, that a sweeper exists, that a run can
start again, that some lines are safe to repeat, or that the programs people run are not ours to
ask about — all sayable now, and saying them removed six would-be noise questions about reads and
brought the sweeper and the pictures into the drawing at all.

Remain: every wish from the first report except two is still a wish (the search index, the durable
basket, named messages, the multi-step checkout, money steps, access rules, path budgets). The two
noise questions are the same two as the first time, on the same two stores, for the same reasons.

New: the questions the changes bought are double-edged. `safe: true` ends the conversation on the
payment line without asking what makes it true; the cache-beside exemption silently dropped a
database the second drawing honestly reads; and the nine not-asked new questions show they key off
default values, not off the design.

## What would help most

1. **Give `safe` a scope and a follow-up.** Let the line say what the claim rests on (a key, who
   honours it) and how long it holds, and when `safe: true` is claimed on a line that moves money or
   orders, ask once: "what makes this safe to repeat, and what happens when the claim runs out?"
   Today the flag is both the statement and the end of the review.
2. **Ask about idempotency where repeats actually come from.** The rule waits for a declared
   `retries` number; the customer's double-click and the browser's resubmit carry none. One question
   — "this edge does something twice is not the same as once; who makes that true?" — on money and
   order edges, retries declared or not, would cover the checkout better than anything asked today.
3. **Do not let a nearby cache vouch for reads it does not take.** A cache beside a service should
   either name which reads it is in front of, or leave the ten-times question standing. The
   idempotency-key store should never have exempted the payment records.

## After the tool changed again

The tool changed once more from what the twenty second drawings showed, and this drawing was judged
again only where questions are new or changed. The review line as it reads now: **12 questions —
High 0, Consider 11, Info 1 — shown as 4 cards; marked noise 2**. Nothing sits on top of anything
else, and no mark matched nothing. (At the second pass it was 11 questions, 3 cards, 2 noise.)

Each new or changed question:

- "What happens at ten times read traffic?" — of **Payment records**, at Info
  (`core-db-no-cache`, changed). **Kept, and the change that lands.** The payment service's only
  neighbouring cache is the idempotency-key store, and the new reason says exactly what the second
  drawing complained of: "a cache beside a service is often there for something else". The question
  the second pass silently dropped is back, at the right strength, for the right reason; the entry
  under missing that carried the complaint is removed.
- "What happens at ten times read traffic?" — of the **Search index**, at Consider
  (`core-db-no-cache`, same ask of the same target). **Still noise**, same reason: the index is the
  read-scaling layer, and the suggestion still nudges a cache in front of a store that is itself
  the cache's competitor. Making the block "cannot be made again" did not change this question,
  which is right — it is a traffic question, not a rebuild question — but it is still the wrong one
  to ask about an index.
- "What happens at ten times read traffic?" — of the **Shipment records**, at Consider
  (`core-db-no-cache`). **Still noise**, same reason as before: written from carrier webhooks, read
  as a trickle; ten times customers is not ten times shipment reads.
- Everything else that fires is unchanged from the second pass and still kept: the traffic question
  on the catalogue, review, order, stock and promotions records; the breaker question on the
  catalogue-to-index ingest; and "goes through twice?" on the carriers, email and push lines.
- The other changes touch nothing here. There is no stream in this system, so the stalled-stream
  question never fires; the job-line timeout change and the queue-fed-worker change have no target
  (all job lines carry a chosen timeout, and no service runs as one instance).

What I changed in the drawing, and why: **the search index is unticked as cannot-be-made-again now**
(`stateful: false`). Nothing original lives in it; the per-change indexing and the nightly re-index
job drawn beside it rebuild it whole — and the first drawing had even set `stateful: true` on it,
because the only other choice was to claim the index was lost with a disk. Its backups stay true:
snapshots restore faster than a full rebuild and keep an hour-old index while the rebuild runs. With
that, the store is no longer asked how it is brought back after a mistake, which the second report
asked for. I did not touch any other value: there is no stream to give a stall time, and no other
store here is built from other data.

Whether the three changes I asked for most are met:

1. *Give `safe` a scope and a follow-up on money lines* — **not met.** `safe` is still a bare tick;
   the payment line still ends the conversation, and the 48-hour key still lives only in a note.
2. *Ask about idempotency where repeats actually come from* — **not met.** The customer's
   double-click is still invisible; checkout → payment still declares no retries and is asked
   nothing.
3. *Do not let a nearby cache vouch for reads it does not take* — **met.** The exemption is gone;
   every store a service reads is asked, gently where each reader has a cache beside it, and the
   gentle reason is honest about what the drawing cannot say. The payment records question is the
   proof it was needed.

One small remaining asymmetry, for the record: the traffic question counts only services as
readers. Here that is harmless — the picture stores are read by a job and by the CDN, and the CDN
fronts the traffic anyway — but a store read mostly by a drawn job would be asked nothing about
traffic.
