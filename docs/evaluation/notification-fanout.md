# Notification fan-out for several product teams

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Notification fan-out for several product teams](images/notification-fanout.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 38 | 43 | 3 | 2 | 1 |
| Second, with the app after its first changes | 41 | 46 | 8 | 4 | 1 |
| Second, at the third pass | 41 | 46 | 10 (High 0, Consider 8, Info 2) | 5 | 1 |

## What was drawn

The same shared notification platform as the first time: three producer backends send events to one
intake API; intake de-duplicates against a store of seen ids; a decision service reads profiles,
preferences and daily-cap counters; quiet hours wait in a delayed queue until the person's own
morning; templates are rendered per person and language; per-channel queues feed senders that call
push, email and text providers (one a standby); providers post receipts to webhooks, which land in a
delivery-records store, pruned nightly by a retention sweep, and roll up to a warehouse. 41 blocks,
5 groups, 46 connections. Everything was drawn from the same public sources and the same
simplifications as the first drawing; nothing was searched on the web.

## What changed since the first drawing

- The people who receive notifications have a `client` block now (the phone a push lands on); the
  user `uses` it and the three providers `sends` to it. The first drawing had only a `user` block.
- The content team's browser page is a `client` too, calling the template admin; a line from a
  client is rightly not asked about hanging.
- The nightly receipt-retention sweep is a `job` now. The first drawing had no way to draw
  clock-driven work and left it out.
- `safe: true` on two connections where repeating is truly harmless (the preference lookup, the
  receipt worker's writes, which skip a seen receipt id). The four provider sends stay unsafe: a
  repeated push, email or text is a real duplicate, and the question should stand.
- No other value changed. Nothing in this system streams or travels on UDP, so those new words went
  unused, honestly.

## Blocks that were missing

- A queue that holds a message until a chosen clock time (morning in one person's time zone). Still
  used a queue plus a service that takes from it and puts it back: the loop the reader misreads.
- A limit on a line or queue (five per person per day, per-team quota, provider throttle). Still a
  cache of counters and words on a line.
- Two lines that are alternatives (primary text provider and its standby). Still two identical
  lines with the condition in a label.
- The promise "the same notification is never delivered twice", said once for the whole path. Partly
  helped now: `safe` says one line is harmless twice. But the promise spans intake, the dedup cache
  and every channel, and no block, line or property can carry a promise made across five of them.
- A message as a payload on a line; volumes on lines and queues; a deadline per message; which
  product team an event belongs to. All still labels and notes, as before.
- How long data is kept (receipts ninety days, dedup keys two days, opt-outs forever). Used the
  retention job's label and `ttlSeconds`; a lifetime is a promise about data, and the property was
  made for cache expiry.

## Questions asked

The review's line: Questions: 8 (High 0, Consider 8, Info 0), shown as 4 cards. Marked noise by the
drawer: 1. No mark matched nothing.

I would keep 7; 1 was noise; none was asked about the wrong thing or for the wrong reason. The only
noise, and the worst of what was asked (there was only one):

- "What happens at ten times read traffic?" (core-db-no-cache) of **Delivery records** — written
  millions of times a day, read rarely, for support lookups. Read traffic is the wrong axis; the
  real questions are write throughput, growth, and whether the retention sweep keeps up.

Kept, because a person at the review would want them: ten-times read traffic of **Templates** (read
on every render, exactly during a burst); "what happens to a message that keeps failing?" of
**Notification metrics** (deliberately lossy; the question makes the drawer say so); "what happens
when retries pile onto a struggling dependency?" of the receipt worker's writes; and "what happens
if this goes through twice?" on all four provider sends — a repeated send is a duplicate push, a
second email, a second billed text, which is this system's classic failure.

Still true from the first drawing: 0 High questions. Every timeout is set, every service has
redundancy, every store has replicas and backups — an honest drawing of a mature platform asks no
firm question at all, and the risks that fill a real review of this system (burst, provider outage,
dedup loss, quiet hours) are still asked by nothing.

## The new questions

Two of the ten new questions were asked of this drawing:

- **"What happens to a message that keeps failing?"** (core-queue-no-dead-letter) of Notification
  metrics — wanted here. The queue is lossy on purpose; the question makes that a stated decision.
- **"What happens if this goes through twice?"** (core-retry-not-idempotent) on the four provider
  sends — wanted, and the best new question for this system. It is asked at the right strength
  (Consider): the answer is a design statement, not an outage.

The eight that stayed silent, and whether the silence is right:

- **cache-no-expiry** and **cache-one-instance** — silent because every cache has a TTL and six
  instances. Correct for the preference cache; wrong in effect for the seen-event cache, whose loss
  of one hour of keys is a real duplicate-delivery incident, and which the instance-count condition
  never reaches (see missing).
- **db-no-backup** — silent because every database has backups. Right.
- **file-store-one-copy** — silent because this system has no file store in its core path. Right
  (none was invented).
- **job-not-restartable** and **job-unwatched** — silent because the one job is restartable and
  watched. Right; and these are the right questions to have ready for a job that is not.
- **queue-single-consumer** — silent because every queue has two or more consumers. Right.
- **stateful-service** — silent because every service is stateless (state lives in stores and
  queues). Right.

One misfire worth recording from the re-run of the *first* drawing: core-retry-not-idempotent asked
six times there, including about the receipt worker's writes that a label already said were deduped
— the question could not read the label, and `safe` did not exist yet. In the second drawing the
property absorbs that, which is the change working as intended.

## Questions missing

- Two million events in a minute (a team replaying a day): which queue fills first, what is shed,
  who is told? The two new queue questions ask about a queue's shape (one consumer, no dead-letter);
  none asks about depth, limit, or what a burst does.
- If the seen-event cache loses an hour of keys, do people get the same message twice? The new
  cache-loss question is asked only of a one-instance cache; this one runs six and can still lose an
  hour of keys. The condition counts copies, not consequences.
- The text provider down for an hour: do messages in its queue expire, retry forever, or move to the
  standby, and does the standby reach the same people? Nothing asks what waits behind a queue.
- Whether profile and preference lookups are cached: the cap-counter cache still clears the profile
  store by accident (the rule was not changed), though it caches nothing about profiles.
- Quiet hours: where "morning" is decided, and the person whose profile has no time zone.
- A template edit with a mistake goes to millions in minutes: testing, rollout, rollback.
- The daily cap across channels or per channel, and midnight in each time zone.
- Per-team delivery rates, cost and quotas.
- Ordering: "delivered" overtaking "delayed" for one person.
- An opt-out as a legal promise: how long kept, how an erasure request travels.
- A push to an uninstalled app fails forever against a stale device handle; nothing ties the device
  handles in profiles to the permanent failures the receipts report.
- Delivery records are written millions of times a day: is one store enough, and does the sweep keep
  up? The right axis for the store the read question got wrong.

## Rough edges

- The delayed queue is still a loop on the canvas.
- A queue's `consumers` and the taker's `instances` are still two numbers for one thing.
- The standby text-provider line is still indistinguishable from the primary.
- The hardest questions still live in notes, which nothing reads.
- `ttlSeconds` still carries three meanings (two-day dedup window, daily cap, five-minute cache).
- `safe` is yes or no; for the provider lines the honest state is "safe only if we pass the
  provider's message id" — the half-condition is back in a label.
- Placing 41 blocks on a grid by hand was most of the work; overlaps appear only at review time.

## Before and after

Numbers: first drawing under the old tool — 3 questions (0 High), 2 cards, 1 noise. First drawing
re-reviewed by the tool at the third pass — 10 questions (0 High, 10 Consider), 4 cards, 1 noise. Second
drawing — 8 questions (0 High, 8 Consider), 4 cards, 1 noise, of which I keep 7. After the tool
changed again — judged by another agent — 10 questions (0 High, 8 Consider, 2 Info), 5 cards,
1 noise; both of the new questions are kept, so 9 of the 10 (see the last section).

Gone since the first drawing: the receiver's device had no place to be (now a `client`, asked
nothing, which is right); clock-driven work could not be drawn (now a `job` with its two questions
ready); a line could not say a repeat is harmless (`safe` absorbed the double-ask about the receipt
writes); caches drew no questions at all (now two exist, and stay silent where the values are good).

Remain: nothing asks about a queue's depth, limit or burst; the db-no-cache rule still wrongly
clears the profile store via the unrelated cap-counter cache; the delayed queue, standby lines,
ttlSeconds' three meanings and the note-borne questions are all as they were.

New: the duplicate-delivery question now exists and lands exactly where this system's risk is — four
provider sends — though it came from a property (`safe`) that cannot hold a half-true. Still 0 High:
the tool's firmest questions are all about missing redundancy and missing timeouts, and a mature
honest drawing has neither, so the review of this platform still opens with nothing firm to ask.

## What would help most

1. **A burst question for queues.** Depth, limit, what sheds when a queue fills — the two new queue
   questions ask about a queue's shape, and the risk that fills this system's real reviews (a
   two-million-event replay) still produces nothing.
2. **A cache question keyed to consequence, not shape.** "What does losing this cache do downstream?"
   would reach the seen-event cache (six instances, one lost hour = a duplicate notification to
   millions) that the one-instance condition never touches; and the db-no-cache rule needs to know
   what a cache is in front of, which it still does not.
3. **Time that is not a timeout.** A queue that waits for a clock time, a deadline per message, a
   retention window on a store: quiet hours are core behaviour of this system and still live only in
   a loop, a label and three notes.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system: the drawing was put
through the review twice, once as the tool stood when it was drawn and once at the third pass, and only
the questions that are new or have changed were judged. Every mark the first drawer made still
matches a question, so none was removed; the one noise mark, on Delivery records, stands.

The review's line as it reads now: **Questions: 10 (High 0, Consider 8, Info 2), shown as 5 cards.
Marked noise by the drawer: 1.** Of the questions that are new or changed, both were kept and none
was marked noise; over the whole review that makes 9 kept of 10.

Each of the five changes, and what it did here:

- **Ten times read traffic is now asked of every store a service reads, and a cache beside the
  reader no longer silences the question.** Two questions are new, both at Info, and both are kept.
  - Of **People profiles** — kept. The deciding service reads a profile for every fan-out job, and
    the only cache beside it is the daily-cap counters, which hold nothing about profiles: exactly
    the case the question's own reason names ("a cache beside a service is often there for
    something else"). This reaches the accident the report above set under missing ("nothing asked
    whether profile and preference lookups are cached"): the store is no longer cleared in silence,
    it is asked at Info, and the honest answer is that the cache beside the deciding service takes
    none of these reads.
  - Of **Preference records** — kept. The preference cache really is beside the preference service,
    but the drawing cannot say it fronts these reads, and its five-minute TTL means a burst of
    first-time recipients reaches the store. Right strength: a prompt to state what the cache
    takes, not a claim of trouble.
  - The two Consider firings (Templates, Delivery records) are asked as before, because their
    readers have no cache beside them at all; Templates stays kept, and the noise mark on Delivery
    records stands for the same reason as before.
- **A store that can be made again (the database property relabelled "Cannot be made again").**
  Asked nothing new here, and no value changed: all five databases hold source-of-truth data. The
  nearest case was considered and refused: the warehouse's aggregates older than ninety days cannot
  be made again once the receipts expire, and the metrics queue they also flow from is lossy on
  purpose.
- **"What happens when this stream stalls?"** — never asked here, and rightly: nothing in this
  system streams.
- **A job's line is no longer asked firmly at timeout 0.** Changes nothing here: the retention
  job's one line carries a timeout of 5000, so the question was silent before and stays silent.
- **A one-instance worker fed by a queue is now asked gently.** Never fires here: every service in
  this drawing runs two or more instances.

What was changed in the drawing: nothing. No store here can truly be made again, and nothing
streams, so the new values had nothing honest to say; no value was chosen to invite or to silence
a question.

Whether the three changes the report above asked for most are met:

1. **A burst question for queues** — not met. Nothing in this round touches queue depth, limits or
   what a burst sheds; the two-million-event replay still draws nothing.
2. **A cache question keyed to consequence, and a read-traffic rule that knows what a cache
   fronts** — partly met. The rule no longer takes a cache beside a reader for an answer, and asks
   at Info exactly what the cache takes; that is half of the ask, and it lands on the precise
   accident named above. But the question about a lost cache is still keyed to one instance, so
   the seen-event cache (six instances; one lost hour is a duplicate notification to millions) is
   still asked nothing, and the rule still cannot see which reads a cache actually takes.
3. **Time that is not a timeout** — not met. The new stream question is about streams, and this
   system has none; the delayed queue, the per-message deadline and the ninety-day retention
   window still live in a loop, a label and ttlSeconds.
