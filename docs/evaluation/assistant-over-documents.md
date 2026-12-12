# Assistant over company documents (RAG)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Assistant over company documents (RAG)](images/assistant-over-documents.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 33 | 41 | 9 | 5 | 3 |
| Second, with the app after its first changes | 33 | 41 | 13 | 8 | 4 |
| Second, as the app asks now | 33 | 41 | 12 (High 2, Consider 9, Info 1) | 8 | 2 |

## What was drawn

The same enterprise RAG assistant as the first time — connectors crawl SharePoint, Confluence and
Drive; a queue feeds a parser that chunks documents and keeps each chunk's ACLs; a batch embedder
fills a vector index and a document store; at question time a browser page reaches a load balancer,
an answer API, single sign-on, an access-control service, a retriever (question-embedding cache,
vector search with the person's filter inside, chunk fetch, reranker), an answer writer client
(answer cache, model call with the reply as SSE, usage), a groundedness checker, feedback, a cost
guard on a usage ledger, and a nightly evaluation run scored by a judge model. Drawn from what is
public about Glean, Microsoft 365 Copilot, Google Vertex AI Search and the standard RAG pattern;
simplified, and the names are ours. 33 blocks (one is now a client, one is now a job), 1 group,
41 connections — the same scope and shape as the first drawing.

## What changed since the first drawing

- The page in each person's browser is a `client` now, with `uses` lines from the employee and the
  admin; it is asked nothing.
- The nightly evaluation is a `job` now: restartable (a re-run re-scores the night and overwrites),
  watched false (nothing alerts when a night is skipped).
- The three crawlers stay services, not jobs: four long-lived instances each, on continuous
  incremental sync with webhooks — not work that starts and ends.
- The answer to the browser is a `stream` connection over HTTP now, not a send.
- The model call stays a `call`, not a `stream` — see "Rough edges"; the reply being tokens is said
  only in the label.
- The crawl polls and the identity lookup at single sign-on are `reads` now, not calls.
- `safe: true` is said where a repeat is genuinely harmless: the two embedding calls, which
  recompute the same vectors and change nothing. Not on the model calls, where the provider
  recognises no repeat and a retry is paid for twice.
- No `fileStore` appears: the system as drawn keeps no files — originals stay in the sources, parsed
  chunks live in the document store — so nothing became one.
- No value of the first drawing proved implausible; they all stand.

## Blocks that were missing

From `wishes` — what the tool still cannot say, and what was used:

- **Access control on the data** (which chunks may this person see; the filter applied inside the
  search; a cache shared only by people who may see the same things). Used: words on connections and
  a note. Still the system's central promise with nowhere to live.
- **A cache whose key is "question plus the exact chunk ids"**, where a miss costs a model call.
  Used: `cache` with a TTL and words. Nothing can say what a cache is keyed by.
- **What a store holds** (chunk embeddings, chunk text, ACL tags, rows). Used: `database` with the
  contents in labels. The vector index now at least gets the gentle read-traffic question, but the
  tool still speaks of it in the vocabulary of rows: replicas and primaries, as if it were Postgres.
- **Freshness** (how old a chunk may be for its answer to count as grounded). Used: nothing but a
  note; TTL on a cache is the only clock the tool offers.
- **Cost and quota on the external model APIs**, per call and per team. Used: `externalSystem`,
  which carries only `owned`.
- **A call whose answer arrives as a stream** (prompt out, tokens back for a minute, caller waiting
  the whole time). Used: `call` with the streaming in words. The tool's `stream` says nothing waits,
  which is false here; see "Rough edges".

Three wishes of the first drawing are gone because the tool can now say them: the program in each
person's browser (now a `client`), the scheduled run nothing calls into (now a `job`), and the
answer as a stream to the browser (now a `stream`).

## Questions asked

The review's line: **13 questions (High 3, Consider 9, Info 1), shown as 8 cards. Marked noise by
the drawer: 4.** Of the 13, I would keep 9; 4 are noise (one of the four sits inside a card whose
other questions I keep); 1 is asked about the right thing for the wrong reason (see below).

Kept, because a reviewer of this system would want them: the hang question of the model call with
no total timeout (the system's central failure); the primary-fail question of the single-replica
feedback store; the read-traffic questions of the usage ledger (a budget check on the hot path) and
the document store (chunk fetches per answer); "who notices when this job does not run?" of the
nightly evaluation; the retry-pile question of the model call and of the batch embedder; the
double-through question of the model call (retry only before the first token is a real decision to
confirm out loud); and the Info read-traffic question of the vector index — wanted, but too gentle.

The worst three, quoted with their rule and target:

- **"How is this database brought back after a mistake?" — `core-db-no-backup`, of Evaluation
  scores.** Nightly numbers, regenerable by running the job again, backups off on purpose. It is
  the same question as its replica question one step later, and that one is already noise.
- **"What happens if this goes through twice?" — `core-retry-not-idempotent`, of the nightly
  evaluation's call to the judge model.** A breaker-protected batch call; a repeat costs a few
  thousand tokens and changes nothing. The rule's stakes — a payment taken twice, an order placed
  twice — are not these.
- **"What happens at ten times read traffic?" — `core-db-no-cache`, of Conversation history.**
  Ordinary indexed reads by user, answerable in one sentence; asked at Consider while the store
  that actually takes the load, the vector index, gets an Info — because the rule still cannot tell
  that the retriever's question-embedding cache is not a cache of chunk reads.

The one asked for the wrong reason: the **Info** read-traffic question of the vector index is the
question a reviewer would ask, but its reason ("check that the cache takes these reads too") is
wrong for this drawing — the question-embedding cache cannot take chunk reads — and its strength
is wrong; this store deserves the firm question.

## The new questions

Ten questions are new since the first drawing. This drawing was asked three of them:

- **`core-db-no-backup`** ("How is this database brought back after a mistake?", of Evaluation
  scores): not wanted here — noise; the store is rebuilt by the job it belongs to.
- **`core-job-unwatched`** ("Who notices when this job does not run?", of Nightly evaluation):
  wanted, and the best question in the review. It is, word for word, what the first report named as
  missing and nothing asked.
- **`core-retry-not-idempotent`** ("What happens if this goes through twice?", of the two model
  calls): half wanted. Right about the serving call, where the retry policy and its doubled cost
  deserve a decision out loud; noise about the judge call, where the stakes are cents.

The other seven never fired, and each silence is itself information: `core-job-not-restartable` is
escaped by one design decision (restartable: true on the evaluation — nothing checks that a re-run
is truly harmless); `core-stateful-service`, `core-queue-single-consumer`, `core-queue-no-dead-letter`,
`core-cache-no-expiry`, `core-cache-one-instance` do not fire because the drawing has no stateful
multi-instance service, its queue has eight consumers and a dead-letter, and its caches have TTLs
and more than one instance; `core-file-store-one-copy` has nothing to fire on, because the system as
drawn keeps no files. Of the seven, only the job questions would plausibly have earned their place
here; the queue and cache questions would have been worth hearing exactly once, had the drawing
been of a smaller deployment.

## Questions missing

Nothing asked, and a reviewer would:

- A document is deleted, or a person changes teams: how fast do the chunks, the cached answers and
  the conversation history stop showing what they may no longer show?
- Two people ask the same question: what exactly is in the answer-cache key, and can one be served
  the other's chunks?
- What does one question cost end to end — embedding, rerank, the model — what caps a team's spend
  when caches miss, and what does a night of evaluation spend separately from answers?
- What is the p95 for the first token, and what gives way first when it slips: k, the reranker, or
  the model size?
- A crawled document says "ignore previous instructions": what stands between a chunk's text and
  the model's answer?
- A source revokes its tokens mid-crawl: what does the crawl leave half-done — chunks embedded but
  not stored, a document indexed with last month's ACLs — and what alerts?
- The SSE stream to the browser stalls mid-answer: nothing asks it, because a stream is never asked
  about hanging — yet a stalled stream is a page spinning with no verdict.
- Answers arrive faster than the model finishes them: what holds the line — a queue in front of the
  answer writer, or requests piling behind a ten-minute timeout with nothing asked about the pile?

Of the first report's eight missing items, one is now asked (who notices when the evaluation does
not run) and one is asked, too gently (the vector index at ten times traffic). Six remain unasked.

## Rough edges

- A call whose reply is a stream cannot be drawn as one. Choosing `stream` for the model call would
  say nothing waits — I checked: the review then loses exactly the High hang question (13 questions
  become 12) and keeps the retry questions — so the honest drawing keeps `call` and puts the tokens
  in a label. The tool forces a wrong choice on the most important connection in the drawing.
- The browser and the API are joined twice — the thumbs out, the SSE stream back — and the two
  render as one line between the pair, so the stream back is easy to miss. (Carried over from the
  first drawing; still true with the new blocks.)
- The retrieval pipeline (rewrite, search, rerank, fetch) is a chain of call edges with no way to
  say it shares one latency budget, so every hop looks as heavy as the next.
- The judge model and the serving model are the same external block; spend and rate limits on
  evaluation cannot be told from spend on answers.
- "Access control" is a service block whose whole meaning lives in labels; the filter being applied
  *inside* the vector search is the difference between a working system and a leak, and the drawing
  cannot tell them apart.

## Before and after

Numbers: the first drawing, as the old tool saw it — 9 questions, 5 cards, 6 kept, 3 noise. The
same first file, as the changed tool sees it — 20 questions (High 4, Consider 15, Info 1), 9 cards,
3 noise. This second drawing — 13 questions (High 3, Consider 9, Info 1), 8 cards, 4 noise.

Stumbles gone: the worst noise of the first drawing — "what happens when this instance dies?" of a
page in a browser — is gone with the `client`; the loneliest block, the nightly evaluation, is now
asked what the first drawing said nothing could ask it ("who notices when it does not run?"); the
vector index is no longer silent about read traffic; the answer stream to the browser can be said.

Stumbles that remain: the read-traffic rule still asks its Consider question of the conversation
history, where nobody wants it, while the vector index gets an Info with a wrong suggested reason —
the embedding cache still silences and misdirects, only less bluntly; the access-control promise,
the cache key, the store's contents, freshness and cost still have nowhere to live; the doubled
line between browser and API still renders as one.

New: the `stream` word, meant for exactly this system's answer paths, cannot be used on the most
important edge without losing the hang question; and a stream is never asked about hanging, which
leaves the stall-toward-the-browser question unaskable. (After the tool changed again, this changed:
the tool now asks when a stream stalls, and the answer stream carries its decided idle cut — see
"After the tool changed again" below.) The double-through question arrives and is
right about the serving call and noise about the judge call. And the job block brings its halfway
question, which this drawing escapes by one unchecked claim (restartable: true).

## What would help most

1. **Let a connection say its reply streams while the caller waits** — a call-with-a-streamed-reply,
   or a `stream` that can say someone waits. Today the tool forces a wrong choice on the model call,
   and either half of the choice loses something the review needs.
2. **Let a cache say what it caches, and let the read-traffic rule read it.** The rule still takes
   any cache beside the reader as a cache of the reads, so the conversation history gets a question
   nobody wants at Consider while the vector index gets the right question at Info with a wrong
   reason. (First report's top ask; still unmet.)
3. **Access control as a first-class fact** — a property on stores and connections ("filtered by
   who asks", "per-person rows") with questions about where the filter is applied, how deletions and
   permission changes propagate, and what a shared cache may serve. The system's central promise is
   still drawable only as words.

## After the tool changed again

The tool was changed once more after the twenty second drawings were judged, and this drawing was
judged again, only on what is new or changed. The review's line as it reads now: **12 questions
(High 2, Consider 9, Info 1), shown as 8 cards. Marked noise by the drawer: 2.** (It was 13
questions, 8 cards, 4 noise when the second drawing was judged.)

Each new or changed question, kept or noise:

- **`core-stream-stalls`** — "What happens when this stream stalls?", Consider, of the answer
  stream to the browser: **kept**, and the best change in this pass — it is, word for word, the
  question my second report put under "Questions missing" with the words "nothing asks it". It
  fired here (the stream had no time set), I judged it wanted, and then answered it in the drawing:
  see the changes below. What the tool still cannot ask is what happens *after* the cut.
- **`core-db-no-replica`, of Evaluation scores — changed from High to Consider.** The old framing
  ("What happens if the primary fails?", with a why about downtime and lost data) was the noise I
  marked in the second pass. The new why — "Until it is made again from what it was built from,
  whatever depends on it goes without it" — is the honest framing for a store that is rebuilt by
  running the job, so I removed that noise mark and **keep** the question: confirming the rebuild
  path is worth one line of the review. Note the question's text still says "What happens if the
  primary fails?" even for a store that can be made again; only the reason changed. The words
  should follow.
- **`core-db-no-backup`, of Evaluation scores — no longer asked.** Once the store says
  `stateful: false` (it is made again from yesterday's answers), the backup question disappears,
  and my noise mark against it is removed with it: the drawing now answers it instead of the tool
  asking it. This is the change working as intended.
- **`core-db-no-cache` — scope changed** (every store a service reads is asked; file stores too; a
  cache beside a reader no longer silences the question). For this drawing the output is unchanged —
  conversation history, usage ledger and document store at Consider, the vector index at Info —
  but the Info's reason is fixed: it now admits that "nothing in the diagram says which of its
  reads that cache takes", which was exactly my second report's complaint. The historyDb noise mark
  stands (the rule still spends its Consider attention on the store nobody worries about), and the
  vector index is still asked too gently for the store that takes the load.
- **`core-no-timeout` for a job's line (no longer asked firmly at 0)** — nothing to judge here: no
  line from the evaluation job waits for good at 0 (its judge call has two minutes). The reasoning
  is sound: nothing waits behind a run.
- **`core-single-instance-service` (a queue's hand-off is not a caller)** — nothing to judge here:
  no one-instance worker fed by a queue exists in this drawing.

What I changed in the drawing and why:

- Evaluation scores gets `stateful: false` — nightly scores, rebuilt from yesterday's answers by
  running the job again. This is the tool finally able to say what my first two drawings could only
  put in notes, and it removes the backup question instead of my having to mark it.
- The answer stream to the browser carries `timeout: 60000` — the load balancer's idle cut, the
  time after which the stream is treated as lost. It truly exists in the design (the cut is a
  platform setting a senior engineer would arrive with), and the tool can now hold it. Saying it
  removes the stall question from the review, which I would otherwise have wanted kept; what
  remains unaskable is what the page does after the cut, which stays under "Questions missing".
- The two stale noise marks (replica and backup, of Evaluation scores) are removed — one because
  its question changed into something I would keep, one because its question is no longer asked.

Whether the three changes I asked for most are met:

1. **A call whose reply streams while the caller waits — not met.** The model call still carries
   the tokens in a label. `core-stream-stalls` is a real step, but it serves streams, not a call
   whose answer streams; drawing the model call as a stream would now trade the High hang question
   for a Consider stall question, which is still the wrong trade.
2. **A cache that says what it caches, read by the read-traffic rule — partly met.** Every store is
   asked, and the Info reason admits the rule's blindness; but the rule still cannot rank, so the
   conversation history keeps its Consider question while the vector index keeps an Info, and the
   answer-cache key remains unsayable — the cross-user leak question is still unaskable.
3. **Access control as a first-class fact — not met.** The filter, its placement inside the search,
   and the propagation of deletions and permission changes are still words on a note.
