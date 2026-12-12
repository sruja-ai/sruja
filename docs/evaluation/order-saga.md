# Order saga (place, pay, reserve, ship)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Order saga (place, pay, reserve, ship)](images/order-saga.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 27 | 39 | 8 | 3 | 4 |
| Second, with the app after its first changes | 27 | 39 | 15 | 4 | 2 |
| Second, as the app asks now | 27 | 39 | 18 (High 0, Consider 15, Info 3) | 5 | 2 |

## What was drawn

The same system and scope as the first drawing: one order placed, paid for, taken from stock and shipped, each step its own service, with the refund and release as compensation connections, a seen-keys cache for duplicated messages and webhooks, a reservation cache with a 15-minute TTL, the event bus that tells the customer, and the nightly stock reconciler. The three flows are carried over unchanged on the same block and connection ids: the happy path, and two variants — the stock runs out after payment (compensation: refund) and the payment never answers (the order fails). 27 blocks, 2 groups, 39 connections — the same counts as the first drawing, with two services become clients, the reconciler service become a job, and four step commands now saying they are safe to repeat.

## What changed since the first drawing

- The storefront mobile app and web page are `client` blocks now, joined from the customer with `uses` lines.
- The stock reconciler is a `job` now: a nightly run that starts from a clock and ends, restartable (a repeated compare-and-correct does nothing twice) and unwatched (nobody is told when it does not run).
- The four saga step commands (charge, reserve, ship, refund) say `safe: true` — the orchestrator retries with the same idempotency key, which its own note in the first drawing already said.
- The nightly stock check `reads` from the warehouse system instead of calling it: it fetches counts, it does not command.
- The three flows carried over unchanged. No property value was tuned to bring a question in or out: what remains of the twice questions is what the drawing cannot already answer.

## Blocks that were missing

Six places where nothing came near what was meant (full list in the drawing's `wishes`). The first drawing's client-program wish is answered; the others stand:

1. **That a consumer of the at-least-once bus deduplicates, and where the keys live.** `safe` now says our own outgoing commands are recognised when repeated, but nothing on a queue or a consumer says what arrives twice or that the taker dedupes. The guarantee that drives half of this design is still a "Seen-keys cache" block plus words, not a property the rules can read.
2. **Compensation.** Still no way to mark one connection as the undo of another; the refund and the release are second connections between the same pairs, distinguished by words in labels.
3. **The saga's sequence, as structure the review reads.** The flows are carried into the file and the review never reads them; the sequence that defines a saga is invisible to every question.
4. **A reservation.** Still a cache standing in for a hold with an owner and an expiry; the cache questions stay quiet (TTL set, three instances), and the race between the 15-minute expiry and the shipping is asked about by nothing.
5. Also still missing: saying that a message or webhook *arrives* twice (`safe` covers only what we send), and waiting for a reply event with a deadline (still drawn as a call's timeout).

## Questions asked

The review asked **15 questions** (High 0, Consider 15, Info 0), shown as **4 cards**. **2 marked noise** by the drawer. Of the 15: **13 I would keep**, **2 are noise**, none asked about the wrong thing outright.

Worst three, quoted:

1. **"What happens at ten times read traffic?"** (core-db-no-cache) of *Saga store (step log)*. Unchanged noise from the first drawing: the only reader drawn is the orchestrator itself; the log is appended before every step and read back on restart. The worry is write latency before each step, not tenfold reads, and "put a cache in front" misfits an append-only log.
2. **"What happens when retries pile onto a struggling dependency?"** (core-retry-without-breaker) of *"Warehouse console calls Public load balancer over HTTP and waits"*. A handful of staff terminals; no pile of retries is possible from them. The same connection's twice question is fair — one repeated dispatch mark is possible, and the dedupe for it is drawn — so one connection earns a noise mark and a keeper at once, and the tool cannot tell the two questions apart in weight.
3. **"What happens if this goes through twice?"** (core-retry-not-idempotent) of *"Notification service calls SMS provider over HTTP and waits"* — quoted as the mildest of the nine findings that share one card. The card weighs a duplicate text message the same as the double charge at the payment gateway, which is the most important question in the review; nothing about the card's shape says which of the nine matters.

## The new questions

The ten new rules, each with whether this drawing was asked and whether it was wanted:

- **core-stateful-service** ("What happens to its state when an instance dies?") — not asked; no service keeps state. Rightly quiet: the orchestrator is stateless by design and the tool no longer makes that look like a risk.
- **core-db-no-backup** ("How is this database brought back after a mistake?") — not asked; every database has backups. Rightly quiet.
- **core-file-store-one-copy** ("What happens if this store is lost?") — not asked; this system has no file store.
- **core-cache-no-expiry** ("What happens when the data behind this cache changes?") — not asked; both caches have TTLs, and for the reservation the TTL is the point. Rightly quiet — but the TTL question that matters here (expiry racing completion) is beyond any rule.
- **core-cache-one-instance** ("What happens when this cache is lost?") — not asked; both caches run three instances. Rightly quiet.
- **core-queue-single-consumer** ("What happens when this consumer stops?") — not asked; the bus has three consumers. Rightly quiet, though `consumers` is again one number covering three different takers (orchestrator, notifications, reconciler).
- **core-queue-no-dead-letter** ("What happens to a message that keeps failing?") — not asked; the bus has a dead-letter. Rightly quiet, and the follow-up a reviewer would ask — who watches the dead-letter itself — is unaskable.
- **core-job-not-restartable** ("What happens if this job stops halfway?") — not asked; the reconciler says it can start again, which is the honest value. Rightly quiet.
- **core-job-unwatched** ("Who notices when this job does not run?") — asked of the stock reconciler. **Wanted: the best question in this review.** It replaced the first drawing's High question about a lone instance with the question that actually mattered about it, and it fires only because the honest value is "unwatched".
- **core-retry-not-idempotent** ("What happens if this goes through twice?") — asked nine times, and this is the heart of what the changes did. The first drawing had no way to answer the question anywhere, and it fired fourteen times; the four keyed saga commands now say `safe` and take no question, and the nine that remain — gateway charge and refund, courier booking, warehouse messages, two notifications, three lines into the balancer — are exactly the ones the drawing cannot already answer. Wanted at every one of the nine, though one card of nine flattens very different stakes.

The new variants of the old questions: the gentle no-timeout and lone-service questions fired nowhere (every wait has a timeout, and the clients and the job took the two lone services out of scope); the gentle ten-times (Info) fired nowhere, because no service here reads two stores beside a cache.

## Questions missing

What a reviewer would actually ask at the review of this system (full list in the drawing's `missing`):

1. **The orchestrator dies between steps**: who picks the saga up, how long may it sit half-done, what wakes it? The step log is drawn; nothing asks about the recovery that is its whole purpose. Still the top of the list.
2. **The deadline for the whole order**: when is a stuck saga declared dead, and what is the settled ending — refund, restock, a word to the customer?
3. **Refunds that do not land**: the refund command now says it is safe to repeat and the gateway retry is asked about, but who watches a refund that failed or never returned, and what settles the order then?
4. **The reservation race**: the 15-minute TTL expires while shipping is still booking the courier — what stops the same jacket being sold twice, and who wins?
5. Also not asked: which count wins when the warehouse and the stock database disagree at checkout; what the customer sees while the saga sits between charge and reserve; whether the three takers of the at-least-once bus deduplicate; and who watches the dead-letter queue itself.

All of these are behaviour in time — failure between steps, retries after partial success, expiring holds, races — which no block or connection property can carry, so no rule can ask them. The second drawing's changes did not reach this list; they reached the questions about things the drawing can now *say*.

## Rough edges

- Step ids must be unique across every flow in the file; a variant branches from the base flow by step id, and if the base is edited the variant silently branches from the wrong place.
- A step travels along at most one connection, and simultaneous things need parallel groups nested inside steps; the caption carries everything, and nothing ties a `timeout` step to the failure it depicts.
- The flows are carried into the file unchanged and the review asks nothing about them; from the command line nothing checks that the steps name connections that exist. Every connection keeps its explicit id from the first drawing so reordering edges could not silently rewrite what the flows point at.
- The job block cannot say when a job runs or how long a run may take: "nightly" lives in the name and the notes.
- `safe: true` records the promise that a repeat is harmless, not where the promise is kept: the seen-keys cache is a separate block the connection does not point at, and the reader must trust the word.
- Two connections between the same pair (charge and refund, reserve and release) read as overlapping lines; telling the undo from the doing rests on the labels alone.

## Before and after

| | First drawing | Same file, tool as now | This drawing |
| --- | --- | --- | --- |
| Questions | 8 (High 3, Consider 5, Info 0) | 22 (High 3, Consider 19, Info 0) | 15 (High 0, Consider 15, Info 0) |
| Cards | 3 | 4 | 4 |
| Noise | 4 | 4 (old marks) | 2 |

Gone, because the tool can now say it: the two High questions about a phone and a browser tab as single-instance services; the High question about the reconciler as a lone service, replaced by the better-aimed "Who notices when this job does not run?"; five of the fourteen "what if this goes through twice" questions, silenced by `safe: true` on the four keyed saga commands (the orchestrator's own note said they repeat harmlessly; now the drawing says it too).

Still here: the step-log ten-times noise, the warehouse-console breaker noise, and every missing question about behaviour in time — recovery between steps, the saga deadline, refund reconciliation, the reservation race. The compensation link, the read-less sequence, and the delivery guarantees remain unsayable.

New: the review of this drawing is now entirely Consider-strength (no High, no Info), and almost every question it asks is one a person would ask: of 15 questions, 13 are keepers and only 2 are noise, against 4 of 8 in the first drawing. The tool's questions moved from the drawing's periphery (clients, lone instances) to its centre (double charges, double bookings, unwatched nightly runs, repeated warehouse messages). What it still cannot reach is the saga itself: the sequence, the compensation, the deadline, the recovery, the expiry — the flows carry them into the file and the review reads none of them.

## What would help most

1. **Let the review read the sequence and the undo.** The flows are already in the file, and a design-side twin of them — steps, and which connection compensates which — would make the saga's whole spine askable: what happens between steps when the orchestrator dies, what is the deadline, who undoes this when it fails. Nothing else would change this drawing's review more.
2. **Delivery guarantees as properties.** A queue that says at-least-once and a consumer that says whether it deduplicates would let the tool ask the question this design exists to answer about arrivals (the bus and the two webhook lines), the way `safe` now answers it about commands. Saying where the keys live — pointing a safe command at its dedupe store — would close the same gap for what we send.
3. **State with a lifetime and an owner.** A reservation is neither a cache nor an ordinary row; one property ("a hold that expires, and completion must beat expiry") would let a rule ask the reservation race, which is the sharpest edge in this design and is asked about by nothing today.

## After the tool changed again

The tool changed once more after the twenty second drawings were judged, and this drawing was judged again, only on what is new or changed.

The review now asks **18 questions** (High 0, Consider 15, Info 3), shown as **5 cards**, **2 marked noise**. It asked 15 questions in 4 cards before this pass; the whole difference is one new gentle card.

Each new or changed question, kept or noise:

- **"What happens at ten times read traffic?"** (core-db-no-cache, Info) of **Payments DB** — **kept**. It reached the store because the payment service has the seen-keys cache beside it; the question makes me state what the drawing cannot: that the cache is for callback ids and takes none of the payment-history reads. Fair at Info.
- **"What happens at ten times read traffic?"** (core-db-no-cache, Info) of **Stock DB** — **kept, but at the wrong strength**. Checkout-time availability is this design's real scaling worry, and a person would press it harder than Info. The gentle strength is honest — the drawn caches might, for all the tool knows, take those reads, and nothing in the drawing says otherwise — but the drawing has no way to say that a cache is in front of *these* reads and not those, so the store that matters most gets the mildest question.
- **"What happens at ten times read traffic?"** (core-db-no-cache, Info) of **Shipping DB** — **kept**. Mild: consignment lookups are quiet, and the answer ("the dedupe cache takes none of these reads; the store absorbs ten times") is worth one line.
- The other changed rules asked nothing of this drawing: no stream (so nothing for the stalled-stream question), no store built from other data (so nothing for the read "cannot be made again" property), the job's lines all have timeouts chosen (so nothing for the gentler job's-line rule), and no one-instance worker fed by a queue.
- My two noise marks — ten times on the saga store, retries-piling on the warehouse console's line — still match; nothing matched nothing, and no mark was removed.

What changed in the drawing, and why: **nothing**. There is no stream and no store that is truly made again from other data — the step log is the original record, not derived — so the tool's new ways of saying things had nothing honest to say here. This is recorded under `changes`.

Are the three changes asked for most met?

1. **Let the review read the sequence and the undo** — not met. The flows are still carried into the file and still read by no rule; recovery, deadline and compensation are still asked by nothing.
2. **Delivery guarantees as properties** — not met. Nothing says what arrives twice or that a consumer dedupes.
3. **State with a lifetime and an owner** — not met. The reservation is still a cache, and the expiry race is still asked by nothing.

One adjacent step was taken, though it is not one of the three: the ten-times question no longer lets a cache beside a reader stand in for a cache in front of the reads, which is how Payments, Stock and Shipping entered the review this pass. The drawing still cannot say which reads a cache takes — that is the half that would have settled Stock DB's strength.
