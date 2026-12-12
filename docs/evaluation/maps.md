# Maps and navigation (like Google Maps)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Maps and navigation (like Google Maps)](images/maps.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 32 | 40 | 13 | 4 | 3 |
| Second, with the app after its first changes | 32 | 39 | 19 | 7 | 2 |
| Second, as the app asks now | 32 | 39 | 18 (High 0, Consider 15, Info 3) | 7 | 1 |

## What was drawn

The same system as the first drawing, unchanged in scope: a phone draws the map from tiles through a global edge cache;
places come from owners and walkers through moderation; routes are computed against live per-road speeds that phones
report; imagery comes from a camera fleet and licensed providers; transit comes from agency feeds. 32 blocks (2 users,
1 client, 10 services, 2 jobs, 3 file stores, 2 caches, 6 databases, 2 queues, 1 load balancer, 3 external systems),
2 groups, 3 notes, 39 connections. The scope and the blocks are where the first drawing put them; the kinds, the
connection verbs and a few values changed (below).

## What changed since the first drawing

- The Maps app is a `client` now — one copy on each person's phone — and the person `uses` it. The first drawing drew it
  as a one-instance service, which got it asked what happens when "this instance dies": the first report's worst noise
  mark, now matched by nothing.
- Tile builders and the imagery pipeline are `job`s now — triggered work that ends — restartable, with watched left
  false because nothing public says anyone is told when they stop; whether staleness or a coverage gap is noticed is
  genuinely a review question. The predictor stays a service (a standing fleet, not a run that ends).
- The tile pyramid, place photos and the panoramas are `fileStore`s now — files, not rows. Tiles are `rebuildable`;
  photos and panoramas are primary and are not. The first drawing drew all three as databases.
- The location pings `stream` now, where the first drawing could only say "sends". The transport stays as drawn: nothing
  public says the telemetry uses UDP, so `udp` was not claimed.
- The pings queue's dead-letter is corrected from true to false: a telemetry queue drops pings it cannot process, it
  does not park them. The first value was not plausible; the review now asks what happens to a failing ping.
- `safe: true` where a repeat is harmless by the nature of the thing: the agency poll (a repeated poll re-fetches the
  same feed) and the panorama write (keyed by capture, so a retry re-puts the same files). Deliberately not marked on
  the app's line to the front end: some of what the app sends are edits, and whether a retried edit posts twice is a
  real question — the review asks it.
- The predictor's two edges to live traffic are one `read-write` edge now, with both halves in the label.
- No other values changed. Of the first drawing's three noise marks, two match nothing now; the imagery pile-up mark
  still matches and is marked noise again, for the same reason.

## Blocks that were missing

The three block gaps of the first report are filled and used: the app on the device is a `client`, the triggered
pipelines are `job`s, the picture and tile stores are `fileStore`s. What is still missing is properties, not blocks:

1. **A client that can be asked what it does offline** — what it keeps locally, and how stale what it shows may be. The
   block silenced the wrong question and replaces it with nothing: nothing is asked of a client.
2. **A stream that can say loss is acceptable** — dropping some pings is the design, not a failure. Used: `stream`, the
   dead-letter off, and words on the queue; the drawing still cannot hold the answer.
3. **Data whose value expires in minutes** — live speed per road segment: not a cache (nothing to re-fetch it from), not
   really a database. Used: database with an expiry note, as before.
4. **Geography** — data keyed by where it is and queries by area. Used: labels and notes. Unchanged.
5. **Derived layers rebuilt and flipped atomically per region**, and how far behind the serving copy may be. Used: the
   fileStore's rebuildable flag (a gain) and notes; the flip is still words.
6. **One base map, everywhere** — a master and serving copies in every region. Used: one database block and a note.
7. **A feed whose schema drifts** (GTFS) — a contract about files, not a request-response API. Used: a poll drawn as a
   call, marked safe to repeat.
8. **The camera fleet as hardware in the world** — ours, but not compute. Used: externalSystem marked owned.
9. **Coverage numbers** — what share of roads has live traffic, how fresh the panoramas are. Used: notes.
10. **Anonymization as a claim** — that pings are stripped of identity, and that someone verified it. Used: a note and a
    label. Nothing asks whether it is real.

## Questions asked

Questions: 19 (High 0, Consider 19, Info 0), shown as 7 cards. Marked noise by the drawer: 2.

I walked all 19. I would keep 17; 2 are noise. Of the kept, 1 is asked with a suggestion that does not fit its target
(counted here as wrong-reason, kept anyway): the dead-letter question about the pings queue is wanted — "what happens
to a message that keeps failing?" is exactly the loss-tolerance conversation — but the rule's reason (a failing message
is delivered again and again and holds up those behind it) and its suggestion (add a dead-letter queue) describe a work
queue, and for lossy telemetry the right answer is the opposite: drop it on purpose.

The worst three, quoted:

- *"How is this database brought back after a mistake?"* — of: "Live traffic" (rule `core-db-no-backup`). The data is
  trusted for minutes and exists to go stale; a bad write heals itself as fresh pings overwrite the segment. There is
  nothing to restore and the question's premise describes durable rows. Marked noise.
- *"What happens when retries pile onto a struggling dependency?"* — of: "Imagery runs writes to Panoramas by file"
  (`imag-pan`, rule `core-retry-without-breaker`). A triggered pipeline writing into a store we own and size ourselves —
  the same mark the first drawing earned. A stalled run falls behind; it does not pile up. Marked noise.
- *"What happens to a message that keeps failing?"* — of: "Location pings" (rule `core-queue-no-dead-letter`). Kept,
  because the question is the right prompt; but its reason and suggestion do not fit lossy telemetry, as above.

## The new questions

Ten questions are new since the first drawing. Four fired on this drawing — more than on payments-api, because maps'
honest values are shadier (derived stores without backups, unwatched pipelines, a telemetry queue with no dead-letter).
One line each:

- **core-db-no-backup** ("How is this database brought back after a mistake?") — asked 4 times. Wanted on the place
  search index, the address index and the transit schedules: they are derived, the recovery path is a rebuild or a
  re-poll rather than a restore, and how long that takes is a real question. Noise on live traffic (above).
- **core-file-store-one-copy** ("What happens if this store is lost?") — not asked; every file store honestly keeps two
  or three copies, so the question never fires here. Nothing missed.
- **core-job-not-restartable** ("What happens if this job stops halfway?") — not asked; both jobs are restartable
  because a re-run redoes the same inputs. The flag let the drawing carry that claim as a property.
- **core-job-unwatched** ("Who notices when this job does not run?") — asked twice, wanted on both: who notices when
  tile builds stop (a region's map goes quietly stale) and when imagery runs stop (a coverage gap opens). This is the
  first question the tool has asked that reaches the first report's "how would anyone notice" family.
- **core-queue-single-consumer** ("What happens when this consumer stops?") — not asked; 200 and 50 consumers. Honest.
- **core-queue-no-dead-letter** ("What happens to a message that keeps failing?") — asked once, of the pings queue after
  the dead-letter was corrected to false. Wanted as the prompt; its suggestion is the opposite of the design (above).
- **core-retry-not-idempotent** ("What happens if this goes through twice?") — asked once, of the app's line to the
  front end, which is deliberately not marked safe. Wanted: most of what the app sends are reads, but edits flow through
  the same line, and whether a retried edit posts twice is real. A question the first report never thought of.
- **core-stateful-service** ("What happens to its state when an instance dies?") — not asked; nothing here keeps state
  in a service.
- **core-cache-no-expiry** ("What happens when the data behind this cache changes?") — not asked; both TTLs are set.
- **core-cache-one-instance** ("What happens when this cache is lost?", Info) — not asked; the caches run 60 and 300
  instances. Nothing missed.

## Questions missing

Nothing asked, and a person at the review would ask — the first report's ten all remain:

1. What exactly works with no signal, and how does the phone warn that what it shows is hours old? The client block asks
   nothing about the thing that matters about it.
2. Location pings are people's movements: what is kept, for how long, who can query it, and can a trip be re-identified?
3. Live traffic is wrong or missing for a whole region (an ingest outage): do routes quietly get worse, and how would
   anyone notice?
4. A wrong map edit or a spoofed place goes live to everyone: how fast is it caught, and how is it rolled back?
5. What are the hit rates of the tile and place caches, and what happens when one place (a stadium, an evacuation) is
   asked for a million times a minute?
6. Satellite imagery is licensed: what happens when a provider lapses or pulls a region overnight?
7. New Year's Eve, when navigation peaks at several times normal: what breaks first?
8. When the navigation support service is down, does guidance continue on the phone with the last known route?
9. A transit agency changes its feed format: how many agencies break at once, and how are half-valid timetables handled?
10. How long from a business owner's edit to it being live for everyone, and how does that differ for a chain with ten
    thousand branches?

None of the ten new questions reaches any of these ten: they are questions about this product's semantics — offline,
privacy, correctness, staleness, peak — not about counts of copies. The job-unwatched question is the closest any gets
(adjacent to #3 and #6).

## Rough edges

- Standing batch pipelines sit between the two compute blocks: the tile builds and imagery runs fit the job, but the
  predictor stayed a service because it is a standing fleet — if it is actually a run that ends, the drawing cannot say
  so, and the two kinds ask different questions.
- Moving the picture stores to fileStore removed them from the read-traffic question: the rule counts readers of
  databases only, so the photo and panorama serving paths — among the heaviest read paths in the system — lost their
  scale question when they got the right block.
- Live traffic is still drawn as a database because nothing else fits, and still inherits database questions that do not
  fit it.
- The offline behaviour of the phone still has no place except a note; the client block is asked nothing.
- Groups are boxes around compute, not regions of the world.
- Marking a question as noise still needs the exact edge id from the review output, not from while drawing.

## Before and after

First drawing, as reviewed then: 13 questions, 4 cards, 3 noise. First drawing as reviewed now (before redrawing): 23
questions (High 1, Consider 20, Info 2), 7 cards, and all 3 old noise marks still matched. Second drawing: 19 questions
(High 0, Consider 19, Info 0), 7 cards, 2 noise.

Gone:

- The phone's instance-death question — the first report's worst noise — matches nothing: the app is a client now.
- The base-map read-traffic question — the second noise mark — matches nothing: the tile builders are a job now, and the
  rule does not count job readers. Here the question's leaving is right (its only reader was a batch pipeline).
- Two edges between the predictor and live traffic just to say both directions: one read-write edge says it.
- The picture stores were databases with the wrong questions; they are file stores now, and `rebuildable` carries what
  the first drawing could only note about tiles.

Remain:

- Live traffic is still a database and still inherits database questions (the restore-after-a-mistake ask is noise again,
  under a new rule).
- Offline behaviour, geography, the drifting feed schema, the fleet as hardware, coverage numbers, anonymization: all
  still notes and labels.
- Groups are still boxes, not regions; noise-marking still needs ids from the review output.

New:

- The High channel is now completely silent (0 High; the only High of the first review was the noise about the phone).
  Severity still follows the shape of the defaults, not the stakes.
- The four new questions that fire are the noticing questions (jobs unwatched) and the loss/correctness questions (pings
  dropped, edits retried) — the first tool questions that land inside the first report's missing family, though none
  reaches the ten missing questions themselves.
- The fileStore conversion has a cost the tool did not announce: stores that become file stores leave the read-traffic
  rule's vocabulary, so the photo and panorama serving paths lost their Info scale questions.
- The job block leaves standing pipelines in a gap: the predictor's kind — and so which questions it gets — depends on
  whether it is a fleet or a run, and the drawing cannot say which.

## What would help most

1. **A word for ephemeral and lossy.** Let a store say its values expire by design and let a stream or queue say loss is
   acceptable. It would retire the live-traffic wrongness that has now cost a noise mark under two different rules, and
   let the drawing hold the pings answer ("dropped, on purpose") instead of only prompting it.
2. **A question for the client block.** The block correctly stopped asking about instance death, and correctly asks
   nothing about datacentre concerns — but the most-asked question about this product (what works offline, how stale may
   what it shows be) now has no asker at all. A client property like "keeps local data" with a rule would give the
   product question a home.
3. **A read-traffic question that follows the block kinds.** The rule counts readers of databases only: converting a
   store to a file store — the right block — silently drops its scale question, and job readers were already invisible.
   The heaviest serving paths in this system should not lose their question for being stored as what they are.

## After the tool changed again

The tool changed once more from what the twenty second drawings showed. This drawing was re-reviewed and judged only
where the questions are new or changed.

The review's line as it reads now: Questions: 18 (High 0, Consider 15, Info 3), shown as 7 cards. Marked noise by the
drawer: 1. Nothing sits on top of anything else, and no mark matched nothing.

Each new or changed question, judged:

- *"What happens at ten times read traffic?"* (Info) — of: **Tile pyramid** — new: the rule now counts stores of files,
  and asks gently where every reading service has a cache beside it, saying that nothing shows which of its reads the
  cache takes. Kept. This is the heaviest read path in the system coming back into the review, and it is the exact
  question this report's rough edge said had been lost: the tool fixed it.
- *"What happens at ten times read traffic?"* (Info) — of: **Place photos** — new, same rule. Kept: photo serving at ten
  times is a real scale question, and the honest answer (most reads should never reach the origin) is one the review
  should confirm.
- *"What happens at ten times read traffic?"* (Info) — of: **Panoramas** — new, same rule. Kept, same reason.
- *"How is this database brought back after a mistake?"* — changed behaviour: a store that can be made again is no
  longer asked, once `stateful: false` says so. Four stores in this drawing truly are made again — the place search
  index, the address index, the transit schedules and live traffic, all of which the notes already claimed as derived —
  so the property went on all four, and the question now asks none of them. Three of those questions I had kept at the
  second drawing (the rebuild path of a derived store is a real question), and the rule's suggestion — take backups —
  never fit them; retiring the wrongly-premised question is the better trade, but it should be said plainly: nothing in
  the drawing is now asked how long a rebuild takes, or whether it can be partial, and a person at the review would
  still ask that.
- The noise mark on live traffic under this rule matched nothing after the property was set — the question it marked is
  no longer asked — so the mark was removed. It is not a retreat: the drawing now carries in a property what the mark
  argued in words, which is the better way to say it.
- *"What happens when this stream stalls?"* — new rule, **not asked** of the pings line, correctly: neither end of it is
  a service or a job (a phone and a queue), so their own wait is theirs. No timeout was set on the stream, because the
  design has no time after which the ping flow is treated as lost — silence is not distinguished from loss — and none
  was invented to meet the rule.
- The change that stops asking a job's line firmly at timeout 0: no job line here is at 0, so nothing to judge.
- The change that asks a one-instance queue-fed worker at Consider: no service here runs one instance, so nothing to
  judge.
- The Consider read-traffic card (place records, search index, address index, live traffic, transit schedules) is
  unchanged in its targets; the rule's reason now speaks of "a store" rather than a database, which fits.

What changed in the drawing: `stateful: false` on the place search index, the address index, the transit schedules and
live traffic — the four stores built from other data that the notes already said could be built again — and nothing
else. No stream timeout was set (above). The removed noise mark is under `changes`, with the reason.

The three changes asked for most, checked against this round:

1. **A word for ephemeral and lossy** — partly met. The ephemeral half is now sayable: `stateful: false` carried the
   live-traffic claim that had cost a noise mark under two different rules, and the wrongly-premised backup question
   retired with it. The lossy half is not: nothing says a stream or queue may drop what it cannot take, so the pings
   design still lives in words.
2. **A question for the client block** (what works offline, how stale what it shows may be) — not met. The client is
   still asked nothing.
3. **A read-traffic question that follows the block kinds** — partly met. File stores are now counted, and the tile,
   photo and panorama serving paths got their questions back (the exact rough edge, fixed); job readers are still
   invisible, so a store whose only reader is a pipeline — the base map, here — is still never asked.
