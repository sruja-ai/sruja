# ML platform: train models on company data, serve them to products

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![ML platform: train models on company data, serve them to products](images/ml-platform.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 25 | 34 | 4 | 2 | 3 |
| Second, with the app after its first changes | 26 | 37 | 7 | 4 | 3 |
| Second, at the third pass | 26 | 37 | 8 (High 0, Consider 8, Info 0) | 4 | 3 |

## What was drawn

The same ML platform as the first time: product services ask a load balancer for predictions
(falling back to the last prediction or a heuristic) and send events to a raw-events queue;
ingestion pulls company data and snapshots it to object storage under the policy service's answer;
nightly feature pipelines rebuild petabyte tables while stream jobs write minutes-ago values of the
same definitions to an online store; training runs for hours on spot GPU machines with checkpoints;
a registry keeps every model with its lineage and hands finished runs to evaluation, which gates
promotion; model servers fetch the promoted weights, read one person's features in single-digit
milliseconds and log every answer; a quality monitor watches the log and pages. 26 blocks, 1 group,
37 connections. Same public sources and simplifications as the first drawing (Michelangelo, TFX,
Metaflow, Feast); nothing was searched on the web.

## What changed since the first drawing

- Training and the nightly feature rebuilds are `job` blocks now, restartable and watched — the
  first drawing drew both as services with instance counts because nothing else existed.
- Object storage is a `fileStore` inside the model of the system (three copies, nothing here
  rebuildable); the first drawing left the platform's heaviest bytes outside as an external system.
- The data scientist's browser is a `client`: the person uses it, it calls the notebooks.
- Two lines the first drawing lacked: registry -> evaluation (nothing triggered evaluation before),
  and model servers -> weights in the file store (undrawable while the store stood outside).
- `safe: true` on the training job's checkpoint uploads (versioned keys, written whole) and the
  model servers' call for the promoted model (a read by another name). Not safe: the page to
  on-call, where a retry can page twice.
- Two values corrected: the raw-events queue said `consumers: 2` while eight instances take from it
  (now 8); the prediction log said 2 while a three-instance monitor takes from it (now 3).
- Nothing streams and nothing travels on UDP here; no other value changed.

## Blocks that were missing

- A model bound to its lineage (data version, code version, metrics), readable from the served
  model. Still a registry database and a label.
- Feature parity said between two stores (offline tables and online store as two views of one
  definition; the drift is training-serving skew). Still two unrelated blocks and a note.
- The machine under a block: GPU or not, spot or reserved, taken away mid-run — and now also how
  many runs go at once. The job block says a run starts again (real progress), but it has no place
  for the machine, and it swallowed the first drawing's `instances: 20`: a job cannot say that
  twenty runs go at once, which is the platform's GPU bill.
- Traffic share on an edge (5% canary, shadow, 100%): still a label and a note.
- Person-level data said where it is: still a policy service, a consents database and a note.
- Volume on a connection; the model version on the serving call; the fallback said as behaviour on
  the serving path: all still labels, notes and timeouts doing duty they cannot name.

## Questions asked

The review's line: Questions: 7 (High 0, Consider 7, Info 0), shown as 4 cards. Marked noise by the
drawer: 3. No mark matched nothing.

I would keep 4; 3 were noise; none was asked about the wrong thing or for the wrong reason. The
worst three, which are the three noise marks:

- "What happens at ten times read traffic?" (core-db-no-cache) of **Model records and lineage** —
  a handful of metadata lookups per deploy and per evaluation; serving never touches the store,
  because each model is fetched once and held in memory. The heavy bytes are the weights in the
  file store, which the question does not know about.
- "What happens at ten times read traffic?" (core-db-no-cache) of **Consents and purposes** — a few
  policy checks per minute; the store's risk is whether a consent is right, not whether reads scale.
- "What happens when retries pile onto a struggling dependency?" (core-retry-without-breaker) of
  **the training job's checkpoint uploads (e22)** — bulk uploads retried by the storage client with
  backoff, each write keyed and written whole. The pile-on premise fits a request path serving many
  callers, not batch uploads; the real questions (how much of a run is lost while storage
  struggles; do checkpoints block the training loop) are asked by nothing.

Kept: "What happens to its state when an instance dies?" of the **Training orchestrator** (a
leader-elected pair — what happens to a launch in flight when the leader dies) and of the **Model
servers** (weights in memory, a replacement refetching before it takes traffic); "What happens at
ten times read traffic?" of the **Offline feature tables** (notebook and evaluation scans are the
platform's biggest IO, and ten times them is a real capacity question); and "What happens if this
goes through twice?" of the **page to on-call** (a retry can page twice at three in the morning).

Still true: 0 High. With honest values, nothing the tool can ask firmly is firm here — the one High
question the new tool has for this drawing (a file store with one copy) sleeps, because object
storage keeps three copies.

## The new questions

Five findings from three of the ten new questions were asked of this drawing:

- **"What happens to its state when an instance dies?"** (core-stateful-service) of the Training
  orchestrator — wanted. New coverage: the first drawing was asked nothing about the orchestrator.
- **The same, of the Model servers** — wanted, and the closest the tool comes to this platform's
  central serving question; but its wording is one instance dying, so it stops short of the real
  shape, thirty instances refetching weights at once (see missing).
- **"What happens if this goes through twice?"** (core-retry-not-idempotent) of the page to
  on-call — wanted, right strength. The property `safe` also worked as intended: the checkpoint
  uploads and the promoted-model call, which the first drawing's re-review was asked about twice
  over, are now truthfully silent.

The seven that stayed silent:

- **cache-no-expiry** — silent because both caches have TTLs. Right.
- **cache-one-instance** — silent because the online store runs six instances and the prediction
  cache three. This silence is the loudest miss of the changes: the question "what happens when
  this cache is lost?" is exactly the serving-path question, and its condition (one instance)
  means it can never be asked of the cache whose loss matters most here.
- **db-no-backup** — silent, all stores backed up. Right.
- **file-store-one-copy** — silent at three copies. Right, and the block's existence earned the
  two new lines the drawing could not make before.
- **job-not-restartable** and **job-unwatched** — silent because both jobs say restartable and
  watched. Right by design — these are the right questions for a job that cannot say so — but the
  deeper question (how much of a taken-away run is lost) is not asked of a restartable job either.
- **queue-no-dead-letter** and **queue-single-consumer** — silent (both queues have dead-letters
  and 8 and 3 consumers). Right.

## Questions missing

- What serves when the model server or the online feature store is unavailable, and how stale may
  the fallback be — still the first question of this review, still asked by nothing.
- How training-serving skew is detected and what alarms when the two views of a feature drift.
- Who approves a purpose for data about people, and what stops a notebook reading
  analytics-consented data into a training set.
- How a model is rolled back after promotion when live quality drops.
- A training run taken away halfway: who restarts it, from which checkpoint, how much is lost. The
  new job question steps aside once the job says restartable, and the numbers that matter (twenty
  minutes of work per take-away; how often machines vanish) are asked by nothing.
- Which hop owns the p99 prediction budget, and what happens when the feature read alone exceeds it.
- Who pays for the GPUs, and the fair-share rule between teams.
- Whether models trained on an old feature definition must retrain when the definition changes.
- The stream feature jobs falling behind: "minutes ago" becoming an hour.
- Who may open a notebook against which dataset, and what is logged about who read what about
  people.
- Thirty model servers restarting at once: does the weights fetch storm the file store, and what
  serves meanwhile. The state question asks about one instance dying, not all of them warming.
- The prediction log as the platform's most sensitive dataset: answers joined to people; a queue
  cannot say what its messages are or who may read them.

## Rough edges

- The two views of one feature definition are still two unrelated blocks.
- Timeouts still do double duty as batch-and-realtime markers (900000 against 15).
- Turning training into a job says it starts and ends but loses the instance count: "twenty runs at
  once" now lives nowhere on the canvas.
- The evaluation gate is still three services and a send; promote-or-refuse, the 5% step and the
  shadow run live in labels and a note.
- The prediction log is still indistinguishable from any other queue.
- A queue's `consumers` and the takers' `instances` had to be tied by hand again (8 = 4 + 4; 3 = 3).
- The file store's `copies` is a guess at a provider's behaviour: object storage promises
  durability, not a copy count.
- Placing 26 blocks on a grid by hand was most of the work; overlaps surface only at review time.

## Before and after

Numbers: first drawing under the old tool — 4 questions (0 High), 2 cards, 3 noise. First drawing
re-reviewed by the tool at the third pass — 10 questions (0 High, 10 Consider), 4 cards, 3 noise. Second
drawing — 7 questions (0 High, 7 Consider), 4 cards, 3 noise, of which I keep 4. After the tool
changed again — judged by another agent — 8 questions (0 High, 8 Consider), 4 cards, 3 noise; the
one new question is kept, so 5 of the 8 (see the last section).

Gone: caches drew no questions at all, now two exist (though both stay silent here, which is right
for expiry and wrong in effect for loss); the platform's heaviest bytes stood outside the system,
now a file store holds them with a High question ready if a copy count were ever one; training and
the nightly rebuilds were services pretending to be work that ends, now jobs whose two questions
are correctly answered by properties; the checkpoint uploads were asked about twice over by retry
questions, now `safe` absorbs the false one; the scientist's browser now has a place.

Remain: the two metadata stores still draw the read-traffic question (the same two noise marks as
the first report); skew, fallback, consent, rollback, GPU cost and the p99 budget are still asked
by nothing; the two views of one definition are still unrelatable; the queue's consumers and the
takers' instances are still tied by hand.

New: the state question reached two blocks nothing had reached, and one of them (the model servers)
is the doorway to the serving question this review exists for — but its one-instance wording stops
it at the threshold. A quiet side-effect worth knowing: making the batch readers jobs moved the
read-traffic question off training and onto notebooks and evaluation (the rule counts only service
readers), so the same question now fires for a partly different, unspoken reason.

## What would help most

1. **A cache question keyed to consequence, not to instance count** — "what serves when this cache
   is unavailable, and how stale may the answer be?" It would reach the online feature store, whose
   loss is this platform's central risk, that the one-instance condition can never touch.
2. **A way to bind things that must agree or be traceable** — offline and online views of one
   feature definition; a served model to the data and code that made it. Unchanged from the first
   report, because nothing in the changes touched it, and it is still the pair of questions this
   review exists for.
3. **A machine and a concurrency under a job** — GPU or spot, taken away mid-run, runs at once. The
   job block said what a run is; it cannot yet say what a run runs on, or how many run together,
   which is where this platform's money and its gamble live.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system: the drawing was put
through the review twice, once as the tool stood when it was drawn and once at the third pass, and only
the questions that are new or have changed were judged. All three of the first drawer's noise marks
still match a question, so none was removed.

The review's line as it reads now: **Questions: 8 (High 0, Consider 8, Info 0), shown as 4 cards.
Marked noise by the drawer: 3.** Of the questions that are new or changed, the one was kept and
none was marked noise; over the whole review that makes 5 kept of 8, with the drawer's 3 marks
standing.

Each of the five changes, and what it did here:

- **Ten times read traffic is now asked of every store a service reads, a store of files as well as
  a database.** One question is new, at Consider, and it is kept: of **Object storage: datasets,
  checkpoints, weights**. The report above set the registry store's read-traffic question aside
  with the reason that "the heavy bytes are the weights in the file store, which this question does
  not know about"; the question now knows, and ten times read traffic of the platform's biggest
  store is a real question here (notebook scans, the warm-up herd when many servers fetch weights
  at once, the cost of egress). One thing to have on record: the rule counts only service readers,
  so the firing rests on the notebooks' scratch reads — the heavy readers (the nightly pipelines
  and training, both jobs) are invisible to it, and the model servers' weight fetch, the trigger a
  reviewer would name first, is treated as cache-covered because the online store and the
  last-prediction cache happen to be joined to the serving service. The question is wanted; the
  reason the tool fires it is partly not the reason a person would give.
- **A store that can be made again (the database property relabelled "Cannot be made again").**
  One value changed: **Offline feature tables** now say `stateful: false`. The ticked value was
  chosen when the property only meant "keeps state", which was true; under the new label it
  asserts something the design does not — the nightly pipelines rebuild the tables from the raw
  snapshots kept in the object store, so a loss costs the time to make them again (days of
  recompute), not the data, which is the rule's own meaning for a make-again store. The change
  moves no question (the store has backups and four replicas), so it is said for honesty, not to
  invite or to silence anything. The other three databases stay cannot-be-made-again: consents and
  lineage are source-of-truth, and the quality metrics cannot be recomputed because the raw
  predictions are consumed and gone with the queue.
- **"What happens when this stream stalls?"** — never asked here, and rightly: nothing streams.
- **A job's line is no longer asked firmly at timeout 0.** Changes nothing here: both jobs' lines
  carry timeouts (600000; 900000 and 120000), so the question was silent before and stays silent.
- **A one-instance worker fed by a queue is now asked gently.** Never fires: no service in this
  drawing runs one instance.

What was changed in the drawing and why: the offline feature tables' `stateful` is now false, as
above, with one entry added under `changes`. Nothing else was touched, and no value was chosen to
invite or to silence a question.

Whether the three changes the report above asked for most are met:

1. **A cache question keyed to consequence, not to instance count** — partly met, and not in the
   part that matters most here. The read-traffic change now asks at Info what a cache beside a
   reader takes; but the question about a lost cache is still keyed to one instance, so the online
   feature store (six instances) — whose loss is this platform's central serving risk — is still
   asked nothing.
2. **A way to bind things that must agree or be traceable** — not met. Nothing in this round's
   changes touches lineage, or the two views of one feature definition.
3. **A machine and a concurrency under a job** — not met. The job block gained nothing about the
   machine or how many runs go at once; "twenty runs at once" still lives nowhere on the canvas.
