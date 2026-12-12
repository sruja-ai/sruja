# Multi-tenant SaaS: project tracker for thousands of companies

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Multi-tenant SaaS: project tracker for thousands of companies](images/multi-tenant-saas.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 31 | 42 | 9 | 3 | 4 |
| Second, with the app after its first changes | 31 | 44 | 12 | 5 | 2 |
| Second, as the app asks now | 31 | 44 | 12 (High 1, Consider 11, Info 0) | 5 | 2 |

## What was drawn

The same system and scope as the first drawing: a project tracker sold to thousands of companies;
a tenant gateway resolves each address to a company id and checks the session; one application API
serves all 4,300 companies against a shared store where every row carries the company id under
row-level security, or the dedicated stores of the twelve biggest customers; a tenant map says
which store serves which company; sign-in goes through each company's own identity provider; usage
is metered per company for monthly invoicing; a leader-elected scheduler fires one job per company
at 02:00 into a queue with 8 workers; a singleton migration worker moves a company onto a store of
its own by copy, verify, then flipping the tenant map. 31 blocks, 1 group, 44 connections, 5
notes; `core` pack. Drawn again into the drawing.

## What changed since the first drawing

- The browser app and the mobile app are `client` blocks now, joined from the member by lines that
  say `uses`; nothing is asked of them as services.
- The held websocket is a line that `stream`s now (browser, through the balancer, to the realtime
  service, over websocket), and it no longer carries a timeout — a stream does not wait.
- Two lines are marked `safe: true` where the design truly makes a repeat harmless: the gateway's
  session resolve (a lookup) and the attachment store's signed put and get (a put by key
  overwrites the same object).
- The email provider, which the first drawing left with no connection at all, is now joined: the
  morning digest is an email, so the notification service sends through it (retried, with a
  breaker) — a correction of a first-drawing defect.
- The nightly scheduler and the worker pool stay services, not jobs: the scheduler is a
  leader-elected pair that runs all the time, and the clock-started thing that ends is each
  company's run — one message among 4,300 — which no single block can stand for.

## Blocks that were missing

- **Tenancy as a property of a block and a connection** (shared by all, one per company,
  dedicated to one; "this read is tenant-scoped"). Still the top wish; used two database blocks
  with long notes and labels.
- **Per-company limits and quotas on an edge.** Still cannot be said at all; metering exists as
  blocks, limiting does not.
- **A scheduled trigger that says when it fires and that it fans out to one run per company.** The
  job block arrived, but it cannot stand for the fan-out: the batch is 4,300 short runs through a
  worker pool, and one job block would say one run. The fan-out is still caption text.
- **A search index** (derived, rebuildable, one slice per company). Still used `database`. The new
  `fileStore` is nearer — it can say "can be made again" — but it still says files, not a
  queryable index; neither block is the thing.
- **Configuration that differs by company**, said on the block that varies. Still a configuration
  database and a note.
- **Residency per tenant** (EU companies' rows stay in the EU). Still nothing in the tool comes
  near it; still dropped rather than faked.

## Questions asked

**12 questions (High 1, Consider 11, Info 0), shown as 5 cards. Marked noise by the drawer: 2.**
I would keep 10; 2 are noise; none is asked about the wrong thing, though one keeper is aimed
slightly wide, quoted third.

Worst (only two are noise):

1. **"What happens at ten times read traffic?"** (`core-db-no-cache`) — about the Search index. It
   is the read-optimised layer, scaled by adding index replicas and shards per company; a cache in
   front of a copy of a copy is the wrong suggestion, and index freshness and size per company —
   what I would ask — are not asked. Same as the first drawing.
2. **"What happens at ten times read traffic?"** (`core-db-no-cache`) — about Plans and metered
   usage. Billing reads are monthly invoicing and occasional plan checks; they do not grow ten
   times with user traffic. What grows here is the writes from the meter, which this question does
   not touch. Same as the first drawing.
3. Kept but aimed wide: **"What happens at ten times read traffic?"** (`core-db-no-cache`) — about
   the Shared store. Ten times aggregate traffic is not this system's real risk; the risk is one
   company at thirty times the median. The question reaches the store but asks the wrong shape of
   growth, which is why the noisy-neighbour question stays missing (below).

The keepers are the right ones for this system: the singleton migration worker ("What happens when
this instance dies?", High), the state question on the scheduler (its leader state is which
companies were already fired) and on realtime (the tabs it holds), ten-times-reads on the shared
store, the dedicated stores and the per-company configuration the gateway reads per request, the
retry pile-on on the scheduler's publishing line, and all three idempotency questions (a repeated
SAML sign-in and assertion replay, a double-fired nightly job, duplicate digest emails).

## The new questions

Ten new core questions; this drawing was asked two of them.

- **What happens to its state when an instance dies?** (`core-stateful-service`, of the Nightly
  scheduler and Realtime updates) — wanted on both. The scheduler's state is the fan-out
  position (which companies were fired before the leader died), and realtime's state is about
  17,000 held tabs. This question did not exist when the first drawing was made, and both targets
  were drawn stateful precisely for these reasons.
- **What happens if this goes through twice?** (`core-retry-not-idempotent`, 3 findings) — wanted
  on all three, and it behaved exactly as hoped: marking the session resolve and the storage put
  safe removed them, leaving only the three lines where a repeat genuinely bites.
- Not asked, rightly: **how is this database brought back after a mistake** (every store is
  recorded with backups), **what happens if this store is lost** (no file store — the attachment
  store is provider-run, an external system), **what happens when the data behind this cache
  changes** (TTL 900), **what happens when this cache is lost** (4 instances), **what happens when
  this consumer stops** (2 and 8 consumers), **what happens to a message that keeps failing**
  (both queues have dead letters).
- Not asked, and could not be asked honestly: **what happens if this job stops halfway** and
  **who notices when this job does not run**. The nightly work is one short run per company
  through a worker pool, and the migration worker is a long-running singleton service on purpose;
  a job block here would have to stand for 4,300 runs at once, which is not true. The two best
  questions for the nightly batch (part-way failure, silent non-run) are unreachable in this
  system without an untrue drawing.

## Questions missing

All ten from the first report are still unasked; added while redrawing:

- What keeps company A's rows out of company B's answers — and which test fails when someone
  removes the tenant filter from one query? The centre of this system, and nothing asks it.
- The one company doing 40% of the load spikes: what sheds first, and what do the other 4,299
  companies see while it does?
- Per-company rate limits on the API: what stops one company's integration script from degrading
  everyone, and where is the limit enforced?
- The nightly job for the biggest company takes 50 minutes: what happens on the night it takes 90
  — does the batch still finish by 06:00, and whose digest is late?
- When a company's contract ends: how is their data deleted from shared store, dedicated stores,
  index and backups, and how is the deletion proven?
- A customer's identity provider is down: can their people still sign in, for how long, and what
  does the session lifetime become?
- How are per-company secrets (SAML certificates, API tokens) stored, rotated, kept out of logs?
- Mid-migration, what do that company's users see, and how is the cutover rolled back if
  verification fails at 03:40?
- Metering accuracy: are usage events lost or duplicated when the queue backs up, and what happens
  when a customer disputes the invoice number?
- Which companies are still on the shared store, and what triggers moving the next one?
- New: when a realtime instance dies, every tab it held drops at once and reconnects — does the
  reconnect wave hammer the API and the shared store? The state question asks what is lost; the
  stampede it causes is the review question.

## Rough edges

- The defining fact of the system — tenancy — can still only be written in prose; a reader must
  trust the notes to know which company each thing belongs to.
- One block still stands for twelve dedicated stores; each fails alone and each is one customer's
  everything, and the block cannot say either thing.
- "Holds 200,000 open websockets" still has no property to live in; `stateless: false` and a note
  are the nearest the tool comes.
- A stream is never asked about, even one that stalls: a tab that silently stops receiving updates
  for hours is a real failure, and the new word for the held connection makes that silence
  permanent.
- The job block has no honest place here; both new job questions would need a drawing that is not
  true to get asked.

## Before and after

First drawing: 9 questions, 3 cards, 4 marked noise. The same first drawing under the changed
tool: 15 questions, 6 cards, 4 noise. This second drawing: 12 questions, 5 cards, 2 noise.

Gone:

- "What happens when this instance dies?" about the browser tab and the phone app — 2 of the first
  review's 4 noise findings — is gone entirely: the palette no longer forces client programs into
  services, so that noise no longer has to be manufactured and then marked.
- The held connection is said with the right word (`stream`), and its wrong-but-invited 0-timeout
  reading is gone with it.

Remain:

- The two db-no-cache noise findings (index, billing) — the same two, unchanged.
- Everything that made the first report's wishes: tenancy, tenant-scope on edges, per-company
  limits, the scheduled fan-out, the search index, per-company configuration, residency. Nothing
  in the changes touches any of them; the first report's top three helps all stand.

New:

- The state question arrived and is wanted on both of its targets here; the idempotency question
  arrived and, with `safe`, asks only where a repeat could bite — the two strongest of the new
  questions in this system.
- A new coverage gap: the job questions cannot be reached honestly in this system, because the
  thing that ends is one run per company among 4,300 and the job block would say one run. The
  riskiest moments of the nightly batch (stopping part-way, running double, not running at all)
  are reachable only through the retry questions on the publishing line.
- A new silence: nothing is ever asked about a stream, even one that stalls.

## What would help most

1. **Tenancy as a property of blocks and edges, with one rule**: "how is this tenant-scoped read
   enforced, and what test fails if it is not?" Still the change that would raise the question
   this whole review exists for; nothing in this round's changes came near it.
2. **Per-tenant limits and skew on an edge.** The ten-times-reads question asks about aggregate
   growth; this system's real risk is one company at thirty times the median. A heaviest-tenant
   question (what sheds first; where the limit is enforced) would aim the question at what
   actually bends.
3. **A way to say a fan-out and a stalled stream**: a scheduled trigger that can say "one run per
   company" (so part-way failure, doubling and silent non-run can be asked of the batch, not only
   of the publishing line), and at least an Info question for a stream that stops while it looks
   open.

## After the tool changed again

The tool changed once more, from what the twenty second drawings showed; this drawing was judged
again, only where the questions are new or changed. The review's line, run first on the drawing as
the second pass left it: **13 questions (High 1, Consider 12, Info 0), shown as 6 cards. Marked
noise by the drawer: 2.** After the drawing was given the two values the tool can now hear, it
reads: **12 questions (High 1, Consider 11, Info 0), shown as 5 cards. Marked noise by the drawer:
2.** (31 blocks, 1 group, 44 connections.)

New or changed questions, one line each:

- **What happens when this stream stalls?** (`core-stream-stalls`, new) — asked once, at Consider,
  of the balancer-to-realtime held websocket: **kept**. This is precisely the question my second
  report called permanently silent ("a tab that silently stops receiving updates for hours is a
  real failure"), and at Consider — no time chosen yet — it is at the right strength. The
  browser-to-balancer stream is rightly not asked: one of its ends is a client, whose own wait is
  its own. The held connection truly has a stall time (tabs and the service heartbeat, and the
  balancer closes a connection that has sent nothing through its idle window — the first drawing's
  "updates pushed for hours" is impossible without one), so the drawing now says 60s, and the
  question is answered by the drawing rather than left open. Had the line said 0, the High version
  would have been a claim the design does not make.
- **Read traffic, reshaped** (`core-db-no-cache`: file stores count too; asked gently where every
  reader has a cache beside it) — no finding changed. Every store read here still has a reading
  service with no cache beside it, so all five stay at Consider; the gentle branch never fires;
  there is no file store. Both noise marks (index, billing) still match, for the same reasons.
- **A store that can be made again** (`stateful: false`) — **used**: the Search index is the
  change's own example, and the second drawing could say "rebuildable" only in its note. With
  `stateful: false` it is spared the backup question (which was silent anyway — the index records
  backups), the failing-primary question stays silent (two replicas), and the ten-times-reads
  question still fires, so my noise mark there still matches: a makeable store is still asked
  whether its reads scale, which is right.
- **A job's line, not asked firmly at 0** (`core-no-timeout`) — not asked: this drawing has no job
  blocks, for reasons recorded in the second pass.
- **A worker a queue hands to** (`core-single-instance-service`) — no change here: the migration
  worker is called by the operator, not handed work by a queue, so its High question stands; no
  one-instance worker in this drawing is queue-fed.

Nothing was removed from `noise` (both marks still name questions that are asked) and nothing was
added: the one new question was wanted, and no existing question changed strength or reason. The
numbers in **Before and after** happen to stand as written — the drawing now says two things it
could not, and the review line returns to the second drawing's counts because the honest values
answer the new question.

The three changes I asked for most, judged against this round:

1. **Tenancy as a property of blocks and edges, with one rule** — **not met**. Still prose-only.
2. **Per-tenant limits and skew on an edge** — **not met**. The ten-times question still asks
   about aggregate growth; the one company at thirty times the median is still unaskable.
3. **A way to say a fan-out and a stalled stream** — **partly met**. The stalled-stream half is
   met exactly where I asked for it: the question exists, and the timeout on a stream now carries
   the time after which silence is treated as lost. The fan-out half is not met: "one run per
   company" is still caption text, and the job block still cannot stand for 4,300 short runs.
