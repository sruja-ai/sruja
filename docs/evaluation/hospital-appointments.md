# Hospital appointments (a hospital group in India)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Hospital appointments (a hospital group in India)](images/hospital-appointments.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 35 | 48 | 54 | 12 | 22 |
| Second, with the app after its first changes | 37 | 50 | 55 | 12 | 13 |
| Second, as the app asks now | 37 | 50 | 55 (High 14, Consider 41, Info 0) | 12 | 13 |

## What was drawn

The same system and scope as the first drawing: a hospital group in India where patients book in
an app, on the web or at a front desk; slots come from the clinicians' rotas; reminders go out by
SMS and WhatsApp; some visits are paid through a gateway; labs and imaging send results back into
the EMR through an integration engine; management reporting runs nightly on a copy; ABHA identity
goes through the ABDM gateway, and the DPDP questions of the healthcare-india pack apply. 37
blocks, 3 groups, 50 connections, 2 notes; `core` and `healthcare-india` packs. Drawn again into
the drawing.

## What changed since the first drawing

- The four programs on people's devices — the patient's app, the web portal, the front-desk
  terminal, the clinician's portal — are `client` blocks now, each joined from its person by a
  line that says `uses`; the manager's browser is drawn too, which the first drawing left out.
- The clinician's page cannot speak SQL to the EMR the way the first drawing had it. A clinical
  portal backend (a service, 2 instances) now sits between the browser and the EMR and the
  integration engine.
- The nightly management reporting is a `job` now. It also no longer says it holds sensitive
  health data: it keeps nothing once the run ends, and the data it handles is said on its
  connections — a correction of a first-drawing value that was not plausible.
- The ABDM identity check is marked `safe: true`: it only asks whether the id is valid, so asking
  twice answers the same and changes nothing.
- The job's `restartable` and `watched` are left unrecorded: both are genuinely undecided, and the
  job questions ask exactly that.

## Blocks that were missing

- **An analytics block that is a job.** The nightly run both starts from a clock and uses patient
  data for scoring. The healthcare pack's model block extends `service`, so drawing the run as a
  job — which the core change rightly asks for — lost the pack's only question about purpose and
  bias in analytics (`hc-ai-use-of-patient-data`, a keeper in the first drawing). Used: a job with
  the analytics said in its note.
- The other six wishes of the first drawing stand unchanged: delayed delivery on a queue (the
  24-hour reminder), the consent artifact said once per flow, per-hospital tenancy across 12
  hospitals, the money rules (which visits are paid, the fee), reminder localisation, and the HL7
  site-to-site private line that `sends` still misreads as brokered messaging.
- The new `fileStore`, `stream`/`udp` and the timeout-unchosen state had no honest use here: this
  system keeps no files outside the warehouse, streams nothing, and the first drawing had decided
  a timeout on every waiting edge. They were not added for show.

## Questions asked

**55 questions (High 14, Consider 41, Info 0), shown as 12 cards. Marked noise by the drawer: 13.**
I would keep 42; 13 are noise — questions a person reviewing this system would not want asked, of
that thing, at that moment. All 13 are also wrong in kind (asked of the wrong kind of thing, or
for a reason the drawing already answers); none is noise because the topic is trivial.

Worst three:

1. **"When is this data deleted, and who decides?"** (`hc-no-retention-period`) — about the Slot
   availability cache. The drawing says `ttlSeconds: 30` two properties above the one the rule
   read. The tool had the answer and asked anyway; the core pack, one card over, reads the same
   property and stays quiet. This was the first drawing's worst question and is unchanged.
2. **"What happens when retries pile onto a struggling dependency?"**
   (`core-retry-without-breaker`) — about the front-desk terminal's and the clinician portal's
   lines to the load balancer. The client fix was applied to the timeout question only; the two
   retry questions still fire on lines that start at a client, and a few dozen staff terminals
   cannot pile retries onto anything. Carried over from the first drawing unchanged.
3. **"Who can read this, and how would misuse be detected?"** (`hc-no-access-control-or-audit`) —
   about the two queues and the slot cache (3 of its 6 findings). Nothing serves reads of a queue
   to people, and the cache's entries live half a minute. The pattern the first report called the
   single largest source of noise — storage questions on things where nothing rests — survives
   intact. (The same rule on the rota records, the warehouse and the dashboards is kept: those are
   read by people, and unlogged reads of staff rotas and visit lists are a real worry.)

Also wrong in kind: "What happens at ten times read traffic?" on the rota records, the payment
ledger and the warehouse (no read path that scales with patients; "put a cache in front" is the
wrong advice for an analytics store). The keepers are worth keeping: the four unencrypted HL7
links, the WhatsApp cross-border transfer, the undecided basis for the analytics, the
erasure-versus-retention tensions on the rota, payment, EMR and warehouse stores, the six vendor
agreements, the nine idempotency questions, and both job questions.

## The new questions

Ten new core questions; this drawing was asked three of them. The other seven stay silent because
the honest values put them out of range — a fact about coverage worth knowing: this system cannot
exercise most of the new work.

- **What happens if this job stops halfway?** (`core-job-not-restartable`, of the nightly
  reporting run) — wanted. Exactly what a reviewer asks of a clock-started batch; nothing in the
  first drawing's question set could reach it.
- **Who notices when this job does not run?** (`core-job-unwatched`, of the same run) — wanted. A
  stale clinical-quality report is a silent failure; no other question would have asked.
- **What happens if this goes through twice?** (`core-retry-not-idempotent`, 9 findings) — the
  best of the new work here. Wanted on all nine: retried booking requests from the four clients
  (the double-booking race in another dress), a double-taken fee, duplicate patient texts, and
  duplicated HL7 orders to the lab and imaging vendors. It also behaved: once the ABDM
  verification was marked `safe: true` it correctly dropped out.
- Not asked, rightly: **what happens to its state when an instance dies** (no multi-instance
  stateful service here), **how is this database brought back after a mistake** (all six stores
  are recorded with backups), **what happens when the data behind this cache changes** (the cache
  has a TTL), **what happens when this cache is lost** (three instances), **what happens when this
  consumer stops** (4 and 3 consumers), **what happens to a message that keeps failing** (both
  queues have dead letters), **what happens if this store is lost** (no file store in this
  system's honest scope).

## Questions missing

Carried over from the first report — none of the six is asked yet:

- A clinician falls ill after patients are booked: who re-books them, how are the patients told,
  and does the slot search stop offering the lost clinics at once?
- What stops a double booking when a desk agent and the app take the same slot in the same second
  — is the hold atomic, and what does the loser see? (The idempotency question now asks about a
  retried request; this is about two different requests landing on one slot.)
- What happens when a patient does not arrive: no-shows, the waitlist, the fee?
- How are lab and imaging results matched back to the right patient, and what happens when the
  match fails?
- What may a front-desk account do that a patient account may not, and is that checked on every
  action or only at sign-in?
- The appointment service is down at 8am: how long until the hospitals fall back to paper?

Found while redrawing:

- A booking is cancelled an hour after it is made: is the reminder already waiting in the queue
  cancelled with it? The erasure question now reaches the reminder queue, but a plain cancellation
  is not an erasure.
- Had the clinician's page been drawn reading the EMR directly — the nearest alternative to adding
  the portal backend — nothing would ever ask about that read path: the ten-times-reads rule
  counts only service readers. The question returns here only because the redraw added a backend.

## Rough edges

- The client block was applied to the timeout question only. The two retry questions still fire on
  lines that start at a client, so the first drawing's noise there had to be marked again.
- The healthcare pack's booleans still cannot say "not decided": `encryptedAtRest`,
  `deletionSupported`, `accessControlled`, `auditLogged` read as plain no when nobody has
  answered. An open question and a refusal still look the same to the rules.
- The pack's storage questions still fire on things that keep data only briefly: the cache's TTL
  is read by nothing in that pack, and queues are asked about retention and audit as if people
  read them.
- Consent basis is still per connection: the same answer written ten times, nothing tying them
  together.
- The pack's model block extends service, so the pack and the core change fight: making the
  nightly run a job (right for a clock-started batch) removed the pack's analytics question.
- `dataCarried` still inherits from the tail block: lines from clients say nothing is carried,
  though the booking request carries the patient's identity; and the reply carries data back while
  direction is from-to only.

## Before and after

First drawing: 54 questions, 12 cards, 22 marked noise. The same first drawing under the changed
tool: 64 questions, 13 cards, 22 noise. This second drawing: 55 questions, 12 cards, 13 noise.

Gone:

- "What happens when this instance dies?" about phones and desk pages — the loudest noise in the
  first drawing (4 of its 5 findings) — is gone entirely; the rule now asks it of nothing here,
  because every real service runs 2+ instances and the clients are outside the question.
- "What protects this data if the storage is accessed directly?" about the stateless reporting job
  is gone: the job no longer claims to hold data.
- The instance-dies question about the reporting run is gone, replaced by the two job questions,
  which fit a clock-started batch.
- Noise fell from 22 to 13; every one of the 13 was also noise in the first drawing.

Remain:

- All four healthcare-pack patterns the first report named: storage questions on caches, queues
  and stateless things (5 of the 13 noise), booleans that cannot say "not decided" (the reason
  more of them fire), consent restated per connection, and the pack ignoring a TTL it could read.
- The retry questions on client-origin lines (2 noise) and the ten-times-reads question on stores
  no patient traffic reaches (3 noise).

New:

- The questions the changes added are all keepers in this drawing — the two job questions and nine
  idempotency questions — and the `safe` property removed a question that genuinely did not apply.
- A new stumble: fixing the reporting run with a job cost the pack's analytics/bias question,
  because the pack's model block extends service.
- A new subtlety: making readers into clients (or jobs) silences the ten-times-reads rule, which
  counts only service readers — a store read only by a client page and a nightly job is never
  asked about its read load.

## What would help most

1. **Let the healthcare pack read what the drawing already says.** Read `ttlSeconds` before asking
   a cache when its data is deleted; stop asking storage questions (retention, erasure, audit) of
   things where nothing rests — caches, queues, stateless services and jobs. That one misfit is
   still 5 of the 13 noise findings.
2. **Give the pack's booleans an unset/undecided state** (`encryptedAtRest`, `deletionSupported`,
   `accessControlled`, `auditLogged`), so a mid-design drawing can say "not answered yet" and the
   review asks "is this decided?" instead of asserting the worst.
3. **Finish the client fix and un-fight the packs.** The retry rules should treat a line that
   starts at a client the way the timeout rule now does; and a job should be able to carry the
   pack's model tag (or the pack should have an analytics block that is a job), so the nightly
   run can be both a clock-started batch and a use of patient data.

## After the tool changed again

The tool changed once more, from what the twenty second drawings showed; this drawing was judged
again, only where the questions are new or changed. The review's line as it reads now is identical
to the second drawing's: **55 questions (High 14, Consider 41, Info 0), shown as 12 cards. Marked
noise by the drawer: 13.** (37 blocks, 3 groups, 50 connections.)

New or changed questions, one line each:

- **Read traffic, reshaped** (`core-db-no-cache`: file stores count too; asked gently where every
  reader has a cache beside it) — no finding changed here. All six stores it reaches still have a
  reading service with no cache beside it, so all six stay at Consider; no store's every reader has
  a cache, so the gentle branch never fires; and there is no file store in this system. The three
  noise marks (rota records, payment ledger, warehouse) still match, for the same reasons.
- **A store that can be made again** (`stateful: false`) — considered and rejected. The only
  derived store here is the Reporting warehouse; it holds two years of visit rows whose upstream
  sources are partly undecided (the bookings DB's retention is "not decided yet", the event bus is
  transient), so "can be built again" is not true of it and unticking would be a claim the design
  does not support. No property changed. The search-index example the change was written for is
  not in this system.
- **A stalled stream** (`core-stream-stalls`, new) — not asked: nothing streams in this system
  (reminders, HL7 and payment calls all wait for answers; none is a flow that goes on while open).
- **A job's line, not asked firmly at 0** (`core-no-timeout`) — no effect here: the nightly run's
  two lines both have chosen timeouts (30s extract, 20s write), so neither branch of the question
  was asked before or now.
- **A worker a queue hands to** (`core-single-instance-service`) — no effect: no service here runs
  one instance.

Nothing was removed from `noise` (all 13 marks still match nothing-missing: every one still names
a question that is asked), and nothing was added: of the five changes, none produced a question
that is new, stronger or weaker about anything in this drawing, so the drawing itself is unchanged
from the second pass. The numbers in **Before and after** stand as written.

The three changes I asked for most, judged against this round:

1. **Let the healthcare pack read what the drawing already says** (read `ttlSeconds` before asking
   a cache when its data is deleted; stop asking storage questions where nothing rests) — **not
   met**. All five changes are core-pack changes; the two retention and three audit noise marks,
   and the pack ignoring the cache's TTL, are exactly where they were.
2. **Booleans that can say "not decided"** in the healthcare pack — **not met**.
3. **Finish the client fix and un-fight the packs** (retry rules on client-origin lines; a job that
   can carry the pack's model tag) — **not met**. The two retry questions still fire on the desk
   and clinician lines, and the analytics job still cannot reach the pack's bias question.
