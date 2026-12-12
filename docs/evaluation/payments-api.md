# Payments API platform (like Stripe)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Payments API platform (like Stripe)](images/payments-api.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 33 | 44 | 21 | 3 | 4 |
| Second, with the app after its first changes | 35 | 46 | 24 | 5 | 2 |
| Second, as the app asks now | 35 | 46 | 25 (High 0, Consider 23, Info 2) | 5 | 2 |

## What was drawn

The same system as the first drawing, unchanged in scope: merchants' servers call a public API with a secret key and an
idempotency key; the gateway checks the key, scopes and rate limits; the charge is scored for fraud and sent through an
acquiring bank and a card network to the buyer's bank; a double-entry ledger records every movement of money; events fan
out to webhooks that are redelivered for days; a reconciliation run matches the ledger against the banks' end-of-day
settlement files and schedules payouts; disputes reverse entries; statements are built in a warehouse; KYC approves
merchants. 35 blocks (2 users, 1 client, 7 external systems, 10 services, 1 job, 1 file store, 3 caches, 6 databases,
3 queues, 1 load balancer), 2 groups, 3 notes, 46 connections. Timeouts are filled where a senior engineer would arrive
with them decided and left empty where the review is where the decision gets made, as in the first drawing.

## What changed since the first drawing

- The merchant's checkout — a page in each shopper's browser — is a `client` now, and the cardholder `uses` it; the
  merchant's servers stay an external system and are the ones that call the API. The first drawing had one external
  system doing both jobs, and the person "calling" their servers.
- `safe: true` where the design truly makes a repeat harmless: the merchant's API call (the idempotency key is the
  documented mechanism; the SDKs retry, hence retries 2) and the three ledger-writing lines (entries are appended once
  under a unique transfer id — what the first drawing's note meant by "appended once"). Deliberately **not** marked on
  the payout to the bank rails or the dispute evidence to the networks: whether a repeat is harmless there is exactly
  the open question, and the review now asks it.
- Reconciliation is a `job` now — it starts when the settlement file lands and ends when it has matched — restartable
  (the first note already claimed a rerun does not double-post) and watched. It was a two-instance stateful service.
- The banks' end-of-day files are a `fileStore` now, written by the banks and read by the reconciliation run. The first
  drawing had to draw them as messages sent to a service, which read as a stream when they are one batch a day.
- The webhook's redelivery-for-days is `retries` on the delivery line now, and the line is deliberately not safe:
  at-least-once means the merchant may receive an event twice, and the review asks. The first drawing had retries 0 and
  the redelivery only in a label.
- No other value was corrected. The first drawing's four noise marks all match nothing now: the review no longer asks
  what happens when the downstream hangs on a call that starts outside the system.

Nothing in this system streams sound, picture, telemetry or tokens, so the new `stream` verb and `udp` had no honest
use here; the flow with no analogue was left alone rather than forced.

## Blocks that were missing

The three blocks the first report reached for — a client app, a job, a file store — all exist now and all three were
used. What is still missing is properties, not blocks:

1. **A queue that holds its delivery promise** — how long a message is kept (days), when the next attempt comes, whether
   order is kept, that a delivery is at-least-once. Used: the dead-letter switch, retries on the delivery line, a note.
   The twice-question now fires on the delivery line, which is half of it; the promise itself is still words.
2. **A mark on a store that holds secrets or card data** — encrypted, restricted, audited. Used: notes on the vault, the
   key store and the HSM. Unchanged from the first drawing.
3. **A timeout that can say the other side may have done the thing anyway.** Used: one number. Unchanged.
4. **That the ledger's copies cannot disagree** — quorum, linearizable writes across three sites. Used: a replica count
   and a note. Unchanged.
5. **That a settlement file is complete** — that the one file that arrived is the day's whole truth. Used: the fileStore
   and a label. The fileStore says these are files handed over at night; it cannot say one file is complete.
6. **That the platform is shared by thousands of merchants.** Used: notes and the rate-limit cache's name. Unchanged.
7. **That a retry count on an inbound line stands for thousands of independent clients**, not one caller — every
   merchant's SDK retries on its own, and no breaker of ours can stop them. Used: retries 2 on the merchant's line.

## Questions asked

Questions: 24 (High 0, Consider 23, Info 1), shown as 5 cards. Marked noise by the drawer: 2.

I walked all 24. I would keep 22; 2 are noise. Of the 22 kept, 1 is asked for the wrong reason (counted here as
wrong-reason, kept anyway): the Info ten-times question about the API key store is prompted by the gateway having a
cache beside it and reading another store — but that cache holds rate-limit counters and could not take key-hash reads,
so the reason given ("check that the cache takes these reads too") does not fit. The question itself is worth asking:
key lookups happen on every request, and "what happens at ten times read traffic" is how a person would raise it.

The worst three, quoted:

- *"What happens if this goes through twice?"* — of: "Onboarding and KYC calls Identity verification provider over HTTP
  and waits" (`kyc-idv`, rule `core-retry-not-idempotent`). A repeat re-runs a check keyed to the applicant; the worst
  it does is a second session and a duplicate fee, not the double payment the rule's reason warns of. Marked noise.
- *"What happens if this goes through twice?"* — of: "Disputes and refunds calls Card networks and waits" (`disputes-net`,
  same rule). Evidence submission is keyed to the dispute; no money moves. The harm the reason names does not exist on
  this line. Marked noise.
- *"What happens at ten times read traffic?"* (Info) — of: "API keys (hashes only)" (rule `core-db-no-cache`). Wanted,
  but reached by a reason that does not apply to this line, as above.

One more wrongness worth naming, on a question I kept: *"What happens when retries pile onto a struggling
dependency?"* — of "Merchant's servers calls Public API load balancer" (`in-api`). The question is right and important
(retry storms from thousands of merchant SDKs into a struggling API are the canonical overload of such a platform), but
the rule's suggestion — add a circuit breaker to this connection — is aimed at the wrong party: the caller is the
merchant's, and the tools that answer are load shedding and per-tenant limits, which no property holds.

## The new questions

Ten questions are new since the first drawing. Only one of the ten fired on this drawing; the other nine are silent
because the honest values here are plural (multi-instance caches and queues, backed-up and replicated databases, a
dead-letter on every queue, a watched and restartable job). That silence is itself the finding: the ten are shape
questions — counts of copies, instances, consumers — and a mature platform's drawing has none of the shapes they fire
on. One line each:

- **core-db-no-backup** ("How is this database brought back after a mistake?") — not asked; every database is backed up,
  which is the honest value here. Nothing missed.
- **core-file-store-one-copy** ("What happens if this store is lost?") — not asked; the settlement files get two copies,
  the honest value for a replicated bucket. Nothing missed.
- **core-queue-single-consumer** ("What happens when this consumer stops?") — not asked; four to eight consumers on each
  queue. Nothing missed.
- **core-queue-no-dead-letter** ("What happens to a message that keeps failing?") — not asked; all three queues have a
  dead-letter. Nothing missed.
- **core-cache-no-expiry** ("What happens when the data behind this cache changes?") — not asked; every TTL is set,
  because expiring is what those entries are for. Nothing missed.
- **core-cache-one-instance** ("What happens when this cache is lost?", Info) — not asked (four to six instances). But
  its question is real for the rate-limit counters: a blip that empties them briefly unthrottles everyone. The rule only
  speaks at one instance, so the question is unreachable at a size the system actually runs. A strength gap, not noise.
- **core-job-not-restartable** ("What happens if this job stops halfway?") — not asked; the reconciliation run is
  restartable by design. The flag let the drawing carry the note's claim as a property, which is a gain.
- **core-job-unwatched** ("Who notices when this job does not run?") — not asked; being told is table stakes here, and I
  set watched true. What remains open — the settlement file not arriving at all — is a question about the trigger, which
  no job property reaches (it is under missing).
- **core-stateful-service** ("What happens to its state when an instance dies?") — not asked; reconciliation, the only
  stateful block, is a job now, and the restartable flag answers better what this question was reaching for.
- **core-retry-not-idempotent** ("What happens if this goes through twice?") — asked 4 times, and it is the one that
  lands on the system's heart: wanted on the webhook delivery (at-least-once, the merchant may receive twice) and on the
  payout to the bank rails (exactly the first report's open question: are payouts idempotent too?); noise on dispute
  evidence and KYC verification, where the harm it names cannot occur. The safe flag and this question together now say
  and test the thing the first report asked for first.

## Questions missing

Nothing asked, and a person at the review would ask:

1. The issuer's approval comes back after our timeout has fired: how do we learn the outcome, and what does the merchant
   see in the meantime? The timeout is drawn; the ambiguous half is still invisible.
2. A ledger write fails after the issuer approved, or one leg of a transfer posts and the other does not: who finds out,
   how is it repaired, and can two sites' copies disagree? The safe marks say each entry applies once; they say nothing
   about the pair.
3. Who can read the card vault and the secret keys, how are they encrypted and rotated, and what access is audited —
   where exactly does the PCI boundary sit?
4. The merchant was down for an hour: is every webhook delivered when they return — with what retention, in what order?
   The twice-question covers duplication; retention and ordering are still invisible.
5. A payment is on the acquirer's settlement file but not in the ledger, or the reverse: what happens next, who is paged,
   by when must it be resolved? The run being watched and restartable is claimed; the mismatch path is not.
6. The acquirer's settlement file does not arrive at all, or arrives half-written: who notices before the run works on
   half a day? The job block asks who is told when a run fails, not what starts it.
7. What stops one merchant's traffic, or one leaked secret key, from taking the API down for everyone?
8. A payout retry lands in a closed merchant account, or the merchant changes bank between schedule and send: where does
   the money sit, and who is told? The twice-question covers paying twice; not this.
9. Where does a balance inquiry read from — the ledger, or a materialized balance store? The dashboard asks for balances
   and no line in the drawing carries them.

Of the first report's eight missing, #1 (never twice) is now largely asked — the twice-question on the payout line and
the safe marks on the charge path — and the other seven remain, joined by #6 and #9, which the redraw itself surfaced.

## Rough edges

- Marking a question as noise still needs the exact connection id, which appears only in the review output, not while
  drawing.
- The webhook's line back to the merchant's servers still crosses the whole drawing; there is no "returns to its caller".
- Groups are still rectangles, so the payments core is a single column with empty cells around it.
- Nothing ties the safe mark to the thing that makes it safe: the idempotency-key cache and the transfer id are separate
  blocks, so the flag asserts the property while its mechanism sits apart and must be joined by name.
- Retries is a bare count: the 5 on the webhook line stands for days of backoff until it succeeds, which the number
  cannot say.
- The job block asks whether a run can start again and who is told, but not what starts the run: the settlement file
  arriving is the trigger, and it is invisible.
- Converting reconciliation to a job silently removed the ledger's ten-times-read question: the rule counts service
  readers only, so a batch reader's scale question disappears with the block's kind. The leaving is arguably right here
  (reconciliation reads are batch, not traffic), but the mechanism is blunt.

## Before and after

First drawing, as reviewed then: 21 questions, 3 cards, 4 noise. First drawing as reviewed now (before redrawing): 22
questions, 6 cards, and the 4 old noise marks match nothing — the review had already stopped asking them. Second
drawing: 24 questions, 5 cards, 2 noise.

Gone:

- All four first-report noise marks. The inbound call from the merchant's servers and the three hops between other
  companies are no longer asked about hanging; the tool now tells outside callers from the system's own. This was the
  first drawing's largest stumble and it is fully gone.
- Idempotency is sayable. The first report's wish #1 — a mark for safe-to-repeat on a connection — exists, is asked
  about, and was used exactly where the design earns it: on the merchant's call and the ledger writes, and withheld on
  the two lines where the answer is genuinely open, which the review then asks.
- The daily bank file is sayable: a fileStore instead of "sends to a service", which the first report wished for.
- The batch/serving confusion is reduced: reconciliation out of the service vocabulary, so the stateful-instance
  question it never really answered is gone.

Remain:

- The queue's delivery promise, secrets marking, the ambiguous timeout, the ledger's quorum, and multi-tenancy — all
  five still live in notes and labels the review never reads.
- The rough edges that are about drawing, not blocks: noise-marking by id, the crossing webhook line, rectangular groups.

New:

- High strength never speaks. Both drawings produced 0 High questions, because the High channel fires only on
  single-instance services, single-replica databases and single-copy file stores, and a platform at this scale honestly
  has none. Severity reflects the shape of the defaults, not the stakes: for a system whose worst failures are a
  disagreeing ledger and a leaked vault, the review's firmest prompts are structurally silent.
- Nine of the ten new questions are silent here for the same reason (see above); the one that fires is the right one.
- The twice-question's reason text names "a payment taken twice or an order placed twice", which is what made it noise
  on the two lines where no money moves; a reason that followed the connection's target would not have overreached.
- The job conversion had a side effect the tool did not announce: the ledger's ten-times question vanished with the
  block's kind (service readers only).

## What would help most

1. **A queue (or a delivery connection) that holds its delivery promise**: retention, redelivery schedule, ordering, and
   at-least-once as properties with questions of their own. The twice-question now covers duplication; the promise —
   "the webhook arrives even after the merchant was down for an hour" — is still words, and it is the second most
   important thing about this system.
2. **Let a store say what makes it different**: that it holds secrets or card data (who can read it, what is audited),
   and how its copies relate (quorum or sync across sites, versus async followers). The vault and the ledger are the
   highest-stakes blocks in the drawing and get exactly what a three-row table gets; the PCI question and the
   never-disagree question would both become askable.
3. **An ambiguous outcome on a connection**: a way to say "we stopped waiting, but the thing may have been done" — for
   money the worst case, and the one failure mode of the charge path that no property or question reaches today.

## After the tool changed again

The tool changed once more from what the twenty second drawings showed. This drawing was re-reviewed and judged only
where the questions are new or changed.

The review's line as it reads now: Questions: 25 (High 0, Consider 23, Info 2), shown as 5 cards. Marked noise by the
drawer: 2. Nothing sits on top of anything else, and no mark matched nothing.

Each new or changed question, judged:

- *"What happens at ten times read traffic?"* (Info) — of: **Card vault** — new: the read-traffic rule now asks gently
  where every reading service has a cache beside it, saying that nothing shows which of its reads the cache takes. Kept.
  The vault is on the hot path of every charge, and the question it prompts — whether to put a cache in front of card
  data — is exactly the tension a review should surface, since caching card data is its own PCI question.
- *"What happens at ten times read traffic?"* (Info) — of: **API keys (hashes only)** — same rule, changed reason. Kept,
  and the reason is fixed: it now says a cache beside a service is often there for something else, which is true here
  (the rate-limit counters could never take key-hash reads). The half-wrong reason this report complained about at the
  second drawing is gone.
- The read-traffic rule now counts stores of files as well as databases. In this drawing that changes nothing: the
  settlement files' only reader is the reconciliation job, which the rule does not count — the same job-blindness noted
  at the second drawing, still present.
- *"What happens when this stream stalls?"* — new rule, not asked here, correctly: nothing in this system streams.
- The change that stops asking a job's line firmly at timeout 0, and the change that asks a one-instance queue-fed
  worker at Consider: neither finds a target here (no job line is at 0; no service runs one instance), so nothing to
  judge.

What changed in the drawing: nothing. No `stateful: false` was set, because no database here is honestly made again:
the payment records, card vault, ledger, merchant accounts and key hashes are all primary, and the reporting warehouse —
the one store built by feeding it from other data — is not claimed by anything public to be rebuildable, so its backups
stay its recovery. No stream timeout was set, because nothing streams. The two noise marks from the second drawing
(the twice-question on dispute evidence and on the KYC check) still match and stand unchanged. The change is recorded
under `changes`.

The three changes asked for most, checked against this round:

1. **A queue that holds its delivery promise** — not met. Nothing in this round touches queues.
2. **A store that says what makes it different** (secrets marking, replication mode) — not met. The nearest new thing,
   the made-again flag, says provenance, not secrets and not whether copies can disagree; the vault and the ledger still
   look like any other store and are asked exactly what one asks a three-row table.
3. **An ambiguous outcome on a connection** — not met. Nothing in this round reaches the charge that may have gone
   through after we stopped waiting.
