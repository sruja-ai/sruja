# Ride hailing (like Uber)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Ride hailing (like Uber)](images/ride-hailing.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 33 | 42 | 8 | 4 | 5 |
| Second, with the app after its first changes | 35 | 47 | 8 | 5 | 3 |
| Second, at the third pass | 35 | 47 | 14 (High 0, Consider 12, Info 2) | 7 | 4 |

## What was drawn

The same ride-hailing system as the first drawing, from the same public sources (Uber's and Lyft's
engineering blogs and talks), simplified, with our names: the rider's and driver's phones feeding
positions into a live index, matching and pricing, the trip as a state machine from request to
payment, money and accounts, city-by-city rules, and maps, card payments, bank payouts and push
notifications run by other companies. 35 blocks, 47 connections, 1 group, 2 notes. Compared with
the first drawing: two services became clients, one service became a job, and one job, one file
store and five connections are new; everything else keeps its place.

## What changed since the first drawing

- The rider's and driver's phones are `client` blocks now, each with a `uses` line from its person.
- The two position feeds are `stream` lines (telemetry), still over gRPC; this system has no UDP.
- The held-open socket to the realtime gateway is a `stream` line from each app, not a call that
  "waits"; the pushes back are `sends`. Still two lines for one socket.
- Driver payouts was a service; weekly pay starts from a clock and ends, so it is a `job` now.
- A `job` for driver-document checks, started by each upload; restartable, unwatched (the honest
  value — a stalled check leaves a driver pending until they complain).
- A `fileStore` for driver documents: object storage, three copies, not rebuildable.
- `safe: true` on the line to the card payment provider: the charge carries an idempotency key.
- The two ETA lines are `reads` now, not calls: they were always queries.

## Blocks that were missing

- **One socket, not two lines.** Used a `stream` line up and a `sends` line down, with "one socket"
  in both labels. The false "waits" is gone, but nothing says the two lines are one connection, and
  nothing asks what happens when a socket dies silently — still the first realtime question.
- **A rate on a connection** (position updates per second). Used the label. Still the system's main
  load, still carried by label only.
- **Retention and replay on a queue** (trip events replayed to recompute payouts, and how far
  back). Used nothing. Unchanged from the first round.
- **A per-city scope** (which city a trip is in, which ruleset applies, when a change takes
  effect). Used a database, two caches and labels. Unchanged.
- **A spatial index** (the twenty drivers nearest a point). Used a cache with reads. Still a cache
  by elimination.
- **The trip as one state machine spread over services.** Used point-to-point connections.
  Unchanged.
- **Client behaviour when cut off** (the driver app buffers positions offline). Used the same note
  as last time. The client block has no properties at all: it is asked nothing, and it can say
  nothing.
- **A rate limit, quota or cost on an external line** (the maps provider bills per route). Used
  nothing. Unchanged.

## Questions asked

The review's line: **Questions: 8 (High 0, Consider 8, Info 0), shown as 5 cards. Marked noise by
the drawer: 3.**

I would keep 5, mark 3 as noise (all marked in the file and printed by the review), and none were
asked about the wrong thing. The kept ones: the realtime gateway's state on instance death; the
account records at ten times read traffic; who notices when the document-check job does not run;
retries piling onto the ETA service; and what happens if a bank payout goes through twice. The
three marked noise: the ten-times-reads question about the payments ledger and about driver records
(same reasons as the first round), and the twice-question about the push-notification line — a
retried push double-sends a banner, which is trivial harm, and the rule's reasoning about payments
taken twice is the wrong size for it.

The worst three:

1. **"What happens at ten times read traffic?"** about the **Payments ledger**
   (`core-db-no-cache`). A cache in front of a ledger is the one thing this design must not have;
   ten times read traffic is not how money paths fail. The rule asked it the second time running.
2. **"What happens if this goes through twice?"** about **"Notifications service calls Push
   notification service over HTTP and waits"** (`e_notify_push`). The honest answer is "the rider
   sees one banner twice", and no review of this system would put that on the agenda — while the
   same question about the bank payout, asked in the same breath and at the same strength, is one
   of the sharpest in the review. The rule cannot tell a push from a payout.
3. **"What happens at ten times read traffic?"** about **Driver records** (`core-db-no-cache`).
   Those reads happen at sign-in and document checks, at a rate the drivers themselves set; the
   real questions there are write volume and document expiry.

Two silences worth recording: nothing asked about **trip-status reads** at ten times traffic, and
nothing about **loss of the demand counters**. The first is the wrongly-suppressed question from
the first report, still suppressed (see Before and after). The second is because the cache-loss
question asks only about a cache with one instance, and the demand counters run six; a person would
ask what surge pricing does when they are lost. Both are under "Questions missing".

## The new questions

Of the ten new questions, this drawing was asked four. The other six were not asked, because the
honest values already decide them: the file store keeps three copies; all three caches have times
to live and more than one instance; both queues have several consumers and dead-letter queues; both
jobs can start again. One line each:

- **What happens to its state when an instance dies?** (realtime gateway) — wanted, and exactly at
  the strength it deserves; the best question in the review.
- **Who notices when this job does not run?** (document check) — wanted; the honest unwatched value
  produced a question a person would ask, and the same rule correctly stayed quiet about the
  watched payout run.
- **What happens when retries pile onto a struggling dependency?** (matching to ETA) — wanted; it
  is the one question the first report already praised, and it survived the drawing's changes.
- **What happens if this goes through twice?** (bank payout; push) — half wanted: right about the
  payout, noise about the push, and no way to say which is which.
- **What happens if this store is lost?** — not asked (three copies). Its Info tier, for a
  rebuildable one-copy store, never got a case in this system.
- **What happens when the data behind this cache changes?** — not asked (every cache has a time to
  live). The question can only push on an undecided value; nothing checks whether the chosen values
  are sane, e.g. nothing distinguishes a 30-second position TTL from a 30-day one.
- **What happens when this cache is lost?** — not asked (no single-instance cache), which is why
  the demand-counter question above went unasked: the rule's condition is narrower than the
  question a person asks.
- **What happens when this consumer stops?** — not asked (six and five consumers).
- **What happens to a message that keeps failing?** — not asked (both queues dead-letter).
- **What happens if this job stops halfway?** — not asked (both jobs restartable).

The pattern across all ten: each asks about an undecided value, and a drawing whose values are
decided silences them all. They reward honest detail — the unwatched job, the retries without a
breaker, the bank line not marked safe were all caught correctly — but none of them can push on a
value that is present and dubious.

## Questions missing

- When the driver's phone loses signal mid-trip: how stale may the position shown to the rider get,
  what does the trip do in the meantime, and who is told what when the signal returns? (Carried
  from the first report; the client block changed nothing here.)
- How does matching keep from offering the same driver to two riders at once, and what happens when
  a driver accepts one trip while a second offer is still live? (Carried.)
- When a charge fails after the trip has finished, how long is it retried and when is it written
  off? (Amended: the first report's double-charge half is now answered on the drawing by `safe`;
  the failure policy is not.)
- A city's rules change while trips are live: how long may pricing and matching run on the old
  rules, and what breaks when trip and quote disagree about which ruleset applies? (Carried.)
- The end-to-end budget from a position leaving the phone to its being drawn on the rider's map.
  (Carried.)
- How many position updates per second at peak, which hop falls behind first, what is dropped?
  (Carried.)
- What rejects an impossible driver position (wrong city, two kilometres in a second), and where?
  (Carried.)
- Which legal entity charges the rider in each country, and where does the data-residency boundary
  sit? (Carried.)
- What happens to trip-status reads at ten times traffic — the question the ten-times rule
  suppressed for the second time running (see Before and after).
- How long may a driver's document sit unverified, and what happens when the checks cannot run for
  hours? Drivers cannot go online until a paper clears.
- What does surge pricing do when the demand counters are lost, and for how long?

## Rough edges

- Placing blocks by grid column and row by hand, with no view of the drawing; overlaps are learned
  only from the review.
- One socket, two lines: nothing ties the stream up to the sends down, so a reader must trust the
  labels.
- The client block has no properties: being asked nothing also means being able to say nothing, so
  the driver app's store-and-forward still lives in a note.
- Rates, queue retention and queue replay still live only in labels.
- The ten-times-reads rule went quiet about trip records again (details under Before and after).
- External lines carry no rate limit, quota or cost per call.
- The job block does not say what starts it: a clock-run once a week and a run per upload are the
  same block, and "who notices when this job does not run" reads oddly for a job that runs
  thousands of times a day, whose real question is how long one run may take.
- The twice-question is Consider-strength everywhere: too strong for the push, too weak for the
  bank payout, and the drawing has no way to say which a line is.

## Before and after

Numbers. First drawing as the old tool reviewed it: 8 questions, 4 cards, 5 marked noise, of which
the report would keep 3. The same first drawing under the tool at the third pass: 14 questions
(High 2, Consider 12), 6 cards. This second drawing: as the tool asks it after the third pass, 14 questions (High 0, Consider 12,
Info 2), 7 cards, 4 marked noise, of which 10 are kept. (At the second round it read: 8 questions
(High 0, Consider 8), 5 cards, 3 marked noise, 5 kept.)

Stumbles gone:

- "What happens when this instance dies?" about the rider's phone: gone. The phones are clients and
  are asked nothing; the only single-instance question left in the drawing is none, and the
  first report's worst noise is gone with it. The twin High question about the driver app is gone
  too — that one I half regret losing, since a driver's phone dying mid-trip is real; but it now
  lives in the missing list, asked of the offline story, where it belongs.
- Both "pick a timeout" questions about the held-open sockets: gone. The lines are streams and are
  not asked about hanging. The real socket question (silent death, reconnects) was never asked by
  anything and still is not.
- The charge-idempotency wish: answered. `safe: true` says what the first report could only put in
  a label, and the twice-question correctly skips the card charge because of it.
- The queues' and caches' quiet: the old tool asked nothing about queues or caches at all; the new
  one checks their values and, finding them decided, stays silent for a true reason this time.

Stumbles that remain:

- The wrongly-suppressed ten-times question is suppressed again, and by the improved rule. The trip
  service touches the live position index and reads only one store, so the rule takes the index as
  fronting trip-status reads it has nothing to do with. The new gentler Info tier fires only when
  the service reads more than one store, which trip does not; the Info tier never fired anywhere in
  this drawing. The fix helped the case the first report described in the abstract and not the case
  it actually came from.
- The ten-times question is still wrong about the ledger and about driver records, at the same
  strength, two drawings running.
- Everything on the money-and-scale side that made the first missing list long — offline drivers,
  rates, city rules, retention, residency — is still unasked; the changes aimed at the first
  drawings' block-and-connection gaps, not at these.

New this time:

- Zero High questions. Both of the first drawing's High questions were about the phones-as-
  services; with the phones correctly outside, the tool has nothing firm left to say about this
  system, and the one question I would raise firmly (a double bank payout) sits at Consider. The
  firm strengths are tied to two conditions only — a lone instance and a lone copy — and a drawing
  whose values are decided walks past both.
- The unwatched job, caught correctly; a question the first tool could not have asked because there
  were no jobs.

## What would help most

1. **A socket (or "held-open") connection, drawn once, both ways.** It would say what no current
   word says — one connection that carries a subscription up and pushes down — and it is the hook
   the missing realtime question (silent death, reconnect storms, how stale a rider's map may get)
   needs before any rule can ask it. The second-worst remaining gap in this drawing is one word
   wide.
2. **Push on dubious values, not only on missing ones.** Every new question keys on a default or an
   empty: one instance, one copy, no TTL, no dead-letter, restartable false. This drawing decided
   everything honestly, and ten questions went quiet at once. A version of each that reads the
   value and asks whether it is right (a 30-second TTL on a rules cache; six consumers against a
   peak rate nobody has written down) would keep asking after the drawing is mature. The same
   change could carry strength: `safe` unset on a line that moves money would be High, on a push it
   would not be asked at all.
3. **The ten-times rule should ask which store a cache actually fronts**, not take "touches some
   cache, reads one store" as cover. Two drawings running it has been wrong twice and silent once
   for the same reason: it guesses at cache coverage. A `fronts` choice on the cache-to-store line,
   or simply asking per read edge, would fix all three at once.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system.

The review's line as it reads now: **Questions: 14 (High 0, Consider 12, Info 2), shown as 7 cards.
Marked noise by the drawer: 4.** Of the new and changed questions I would keep 5 and mark 1 as
noise; all three of the second drawing's noise marks still match, so the drawing now carries 4
marks and 10 of the 14 questions are kept.

Each new or changed question, judged:

- **What happens when this stream stalls?** (new rule; Consider, four findings: the two held-open
  sockets and the two position feeds) — kept, all four. This is the realtime question this report
  has asked for since the first drawing, finally asked, and asked the right way: not "the app
  waits" but "the other end stops sending without closing — when do you give up". About the
  sockets it is the silent-death-and-reconnect question; about the driver's feed it is the
  signal-loss question at the top of the missing list; about the rider's feed the same mechanism
  on the same pipeline. No stall time is entered on any of the four: none is decided in what is
  public about these systems, and "not chosen yet" is the honest state, so the questions stay and
  stay gentle.
- **What happens at ten times read traffic?** about Trip records (changed: the Info tier now
  reaches it) — kept. The question this report has twice recorded as wrongly-suppressed is finally
  asked. But it arrives at Info, and for the old wrong reason: the rule takes the live position
  index, which the trip service touches for "where the car is now", as a cache beside the service,
  so its reason says every reading service has a cache beside it. Nothing fronts trip-status reads
  and the labels say so. The wrong guess has moved from the rule's condition, where it silenced
  the question, into its reason, where it under-states it; a person would raise this as a real
  agenda item, not a footnote.
- **What happens at ten times read traffic?** about City rules (new, Info) — noise, marked. The
  edge from pricing already says "On a cache miss": the drawing answers the Info tier's own check,
  and its premise — that nothing shows which of its reads the cache takes — is false for this
  store. What is left (the miss rate at peak) is a footnote; the city-rules question a person
  asks is how long the caches may run old rules, which is in the missing list.
- **Who notices when this job does not run?** (reason changed: a job is now said to be started "by
  a clock or arriving work", not only by a clock) — kept, as the drawer kept it. The document
  check starts from each upload, and the reason no longer assumes a clock, which was the point of
  the rough edge below it. The rough edge itself remains: the job block still does not say what
  starts it.
- Not asked here, so nothing to judge: the queue-handed one-instance-worker change (no
  one-instance services in this drawing), the job's-line change (no job line at timeout 0), and
  cannot-be-made-again stores (no database here is honestly rebuildable from other data, so none
  was unticked — with three replicas and backups, the honest values ask nothing new anyway).

What changed in the drawing: nothing in the blocks, connections or properties. No stream here has
a publicly-decided stall time to enter, and entering a guessed one would only erase the questions;
no store became `stateful: false`. One noise mark was added (City rules, Info tier) and none was
removed, because none had matched nothing.

The three asks, measured against this pass:

1. **A socket drawn once, both ways** — not met. Still two lines for one socket. But the question
   the wish was guarding is now asked on each half, at Consider, by the stall rule; what is still
   missing is the tying of the halves together and the reconnect story.
2. **Push on dubious values, not only missing ones** — not met. Every changed rule still keys on
   empty, 0 or a guess ("the service touches some cache"); nothing asks whether the chosen 30 s,
   60 s and 120 s times to live are right, which is where the demand-counter and city-rules
   questions live.
3. **The ten-times rule should ask which store a cache fronts** — partly met. It no longer goes
   silent about trip records, which two drawings of silence had made the sharpest complaint in
   this report. But it still guesses coverage from "touches some cache", so the question arrives
   at Info for a wrong reason instead of Consider for a right one. A `fronts` choice on the
   cache-to-store line remains the fix.
