# Code hosting and CI (like GitHub)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Code hosting and CI (like GitHub)](images/code-hosting-ci.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 31 | 49 | 16 | 3 | 1 |
| Second, with the app after its first changes | 34 | 52 | 15 | 5 | 0 |
| Second, as the app asks now | 34 | 52 | 19 (High 0, Consider 18, Info 1) | 6 | 1 |

## What was drawn

The same GitHub-like system as the first time: a web front door (load balancer, web app, API) and a
separate git front door (HTTPS and SSH); repositories as packfiles on disk in three copies with one
primary, fanned out by a replication service; one Permissions service behind every way in, with a
one-minute decision cache; a push enqueues builds that run on a fleet of ephemeral virtual machines;
logs and artifacts kept 90 days; packages through a CDN in front of a registry; webhook events
delivered as signed POSTs; notifications by email. Drawn from my own knowledge of what is public
about GitHub's own writing on its architecture; simplified, and the names are ours. 34 blocks
(3 clients, 1 job, 4 file stores are new as blocks), 2 groups, 52 connections — three more
connections than the first drawing, because each of the developer's three programs is now drawn
separately from the person.

## What changed since the first drawing

- The developer's three programs are `client` blocks now — the browser page, the git command line,
  the package manager — each reached by a `uses` line from the developer. The first drawing had the
  person calling load balancers as if the person were a process.
- The build runners are a `job` now, not a service with 200 instances: work that starts from a
  trigger and ends. Restartable true (a failed run can be re-run from the beginning); watched true
  (a run that fails, or is killed by its queue lease, is reported to whoever pushed). Both job
  questions are therefore answered by the design, and neither is asked.
- The four stores of files are `fileStore` blocks now: the packfiles (3 copies, not rebuildable),
  the published packages (3 copies, not rebuildable), the build logs (2 copies — once the runner is
  gone a lost log cannot be made again), the artifacts (3 copies, and a re-run is not guaranteed to
  reproduce one).
- The runner's checkout of the exact commit is a `read` now, not a call: fetching a snapshot can be
  repeated harmlessly. The stampede question (retries, no breaker) still applies to it.
- The runner's log write is a `stream` now: lines flow to the store while the build runs.
- The inbound call from third-party apps carries no timeout and gets no question now: the changed
  hang rule does not ask about lines that start at a system run by someone else. The first
  drawing's only noise mark is answered.
- All of the first drawing's plausible values stand, including the split between timeouts decided
  before the review (the git path, the permission checks, the webhook POST) and left open for it.

## Blocks that were missing

From `wishes` — what the tool still cannot say, and what was used:

- **How the copies of the git store are kept equal** (replication that lags or does not; a push
  acknowledged before or after the copies have it). Used: a copy count and a hand-drawn replication
  service. The fileStore block says copies and rebuildable; it still says nothing about lag, which
  is exactly where pushed commits are lost.
- **An authorization model** (which principal may do what to which repository; how long a cached
  decision outlives a revocation). Used: a Permissions service, its decision cache, and words on
  edges. Nothing in the review asks about permission at all.
- **Retention on a store of files** (logs and artifacts kept 90 days, then gone). Used: `fileStore`
  with the 90 days in notes. The new block carries copies and rebuildable but no clock.
- **A delivery promise on a queue** (redelivery, retention, ordering: a webhook must reach a
  service that was down). Used: the dead-letter switch and words.
- **Tenant fairness on a shared queue** (whose build goes next when one organization floods it).
  Used: notes.
- **SSH and the git wire protocol as named carriers.** UDP was added to the protocols; ssh and the
  git protocol were not. Both still go over "something else".
- **A count on a job** (the build runners are hundreds of machines at peak). Used: the number in
  the name and a note. Drawing the fleet as a job said what a run is; the job block has no
  instances property, so it lost what the service block could say about how many run.

Two wishes of the first drawing are gone because the tool can now say them: the fleet of throwaway
machines (now a `job`, with the count caveat above) and the stores of files (now `fileStore`
blocks, with the retention caveat above).

## Questions asked

The review's line: **15 questions (High 0, Consider 15, Info 0), shown as 5 cards. Marked noise by
the drawer: 0.** I walked every one: **15 kept, 0 noise,
0 wrong.** This is the honest count: every question the review asks of this drawing is one a
reviewer would want asked, about that thing.

Kept: the eight open-timeout hang questions (the metadata reads by Permissions, the web app and the
API; search and its index; artifact upload; the log and artifact reads) — each is a decision the
review genuinely has to make; the restore-after-a-mistake question of the code search index (the
answer — "we reindex, search is degraded for hours" — is worth hearing out loud); the read-traffic
questions of the repository metadata and the search index; the checkout stampede and the concurrent
artifact uploads (retries with no breaker); and the twice-questions of the artifact upload and the
notification email (duplicate emails on retry are the classic case).

The worst three, quoted with their rule and target — though none is noise, the three weakest are:

- **"What happens when the downstream hangs?" — `core-no-timeout`, of "Web application reads from
  Build logs by file".** The weakest kind of keep: showing a log when the file store is slow is a
  mild question beside the others, and it sits at the same Consider strength as the metadata reads,
  which matter enormously. The rule cannot rank.
- **"What happens if this goes through twice?" — `core-retry-not-idempotent`, of "Notifications
  calls Email provider over HTTP and waits".** Wanted, but the system's real duplicate-delivery
  question is about webhooks, which this edge does not carry, and the queue redelivery that matters
  is invisible to a connection rule.
- **"How is this database brought back after a mistake?" — `core-db-no-backup`, of Code search
  index.** Asked of the right block, but its premise (a bad write reaches every copy) matters less
  here than the rebuild time the question never mentions; the index is the one store in the drawing
  that is deliberately allowed to be rebuildable, and the rule asks it as if backups were the only
  possible answer.

## The new questions

Ten questions are new since the first drawing. This drawing was asked two of them:

- **`core-db-no-backup`** ("How is this database brought back after a mistake?", of Code search
  index): wanted. The reindex story is a real review topic, and nothing asked it before.
- **`core-retry-not-idempotent`** ("What happens if this goes through twice?", of the artifact
  upload and the email send): wanted, on both targets. The duplicate email is textbook; the
  duplicate artifact upload is subtler and worth a decision.

The other eight never fired, and two silences are the finding of this drawing:

- **`core-job-not-restartable` and `core-job-unwatched` do not fire on the build runners** — the
  system's most failure-prone work — because an honest CI design is exactly what the flags look
  for: builds can be re-run, and failures are reported. I checked the counterfactual: with the
  flags off, both fire (15 questions become 17, 5 cards become 7). The questions exist and are well
  aimed at neglected batch work; but the halfway questions a CI reviewer actually asks — does the
  queue lease hand the build to another runner, can the same build run twice, who cleans up the
  lost runner, can a re-run publish an artifact twice — sit outside both, and nothing asks them.
- `core-stateful-service`, `core-file-store-one-copy`, `core-cache-no-expiry`,
  `core-cache-one-instance`, `core-queue-single-consumer`, `core-queue-no-dead-letter` do not fire
  because the drawing has no stateful multi-instance service, every file store has at least two
  copies, all caches carry TTLs and several instances, and both queues have many consumers and
  dead-letters. These silences are correct: there is nothing to ask.

## Questions missing

Nothing asked, and a reviewer would:

- A push lands on the primary copy and the primary dies before the other copies catch up: is that
  push lost, how far behind can a copy be, and what does the person pushing see?
- Are ssh, https, the API, deploy keys and bot tokens all checked against the same rules — and when
  access is revoked, how long can the cached decision let it through, and what happens to pushes
  already in flight?
- Untrusted pull-request code runs on our runners: what can it reach, and how is a forked build
  kept from printing a base repository's secret into its log?
- A runner dies halfway through a build: does the lease hand the build to another runner, can the
  same build then run twice, who cleans up the lost runner's files, and can a re-run publish an
  artifact twice?
- One organization floods the build queue: do other organizations starve, and what limits apply?
- Logs and artifacts are deleted after 90 days: what happens to links and API references to them,
  and who is told?
- A packfile corrupts: when is the store checked, and what does recovery from the other copies look
  like?
- A webhook consumer was down for an hour: does it get every event, once, in order?
- A package version is yanked or removed for leaking a secret: how long does the CDN keep serving
  it, and what does the next install get?

Of the first report's eight missing items, none is now asked by the tool. Two moved closer: the
build-as-a-unit-of-work question now has a block to live on (the job), but the honest CI values
silence it; and the store-of-files questions exist for copies but not for lag, retention or
corruption.

## Rough edges

- The job block said what a run is and lost what the service block knew: a fleet has no count, so
  "how many builds at once" is words in a name, and no question can attach to it.
- A stream connection reads as having no sender-side policy at all: the runner's log stream lost
  its timeout in the redrawing, because a stream is not asked about waiting and the property has
  nowhere meaningful to sit on it.
- SSH and the git wire protocol still have no name among the carriers; the git command line and the
  SSH door go over "something else".
- Deploy keys and bot tokens end up as words on edges into Permissions; a principal that is not a
  person or an outside company has no block of its own.
- Retention and the push-acknowledgement window are in notes; nothing reads them.
- The two front-door groups force blank cells around them; the layout has deliberate holes.
- Fifty-two connections is past the edge of what one drawing holds; the four permission checks are
  the same sentence four times.
- Deciding the timeout empties the review: the whole git path, the permission checks and the
  webhook POST produce no questions because their timeouts were decided before the review. A
  drawing made after the review would have almost nothing left to show.

## Before and after

Numbers: the first drawing, as the old tool saw it — 16 questions, 3 cards, 1 marked noise, all at
Consider. The same first file, as the changed tool sees it — 19 questions (all Consider), 5 cards,
and the old noise mark now matches nothing: the inbound-call question it complained about is no
longer asked. This second drawing — 15 questions (all Consider), 5 cards, 0 noise, 15 kept,
0 wrong.

Stumbles gone: the inbound-call noise is gone (the rule now knows a line from a system run by
someone else is not our outbound dependency); the person is no longer drawn calling load balancers
as if a person were a process; the stores of files are no longer databases asked about primaries;
the fleet of throwaway machines has a block whose questions are about its runs.

Stumbles that remain: everything still sits at Consider — the system's most dangerous questions
(push loss on replication, revoked-but-cached permissions, untrusted code on runners) are not in
the rule set, so the review's whole output stays at the gentlest strength while the stakes sit at
the highest; deciding the timeouts still empties the review of the most load-bearing path; the
queue, the permission model and retention remain wordless.

New: drawing the git store truthfully as a fileStore removed the ten-times read-traffic question
the first report valued — a fileStore has no read-traffic question, only a question about single
copies; that is a regression bought with honesty. (After the tool changed again, this was undone: the
changed rule asks the read-traffic question of file stores too, and the git store is asked again —
see "After the tool changed again" below.) The two job questions arrive but are silenced by
an honest CI design, leaving the halfway residue unasked. The twice-question arrives and lands on
the two edges where repetition genuinely matters. And the log stream, newly drawn as what it is,
loses its timeout to a rule that treats every stream as fire-and-forget.

## What would help most

1. **Let a store of files say how its copies relate, and let it be asked about reads.** Lag, the
   moment a write is acknowledged, and corruption-recovery are where this system loses pushed
   commits; and the read-traffic question the first report valued disappeared when the store became
   a fileStore. Copies and rebuildable are a start, not the thing.
2. **Ask about permission wherever access is checked, and let a cache or queue carry staleness and
   delivery promises.** One change covering principals, revocation windows and redelivery would
   raise the questions this system lives or dies by; none of them is askable today.
3. **Give the job (or a fleet variant of it) a count and halfway questions that survive re-runnability** —
   lease handoff, double-run, cleanup — so the build, the thing that actually fails here, is asked
   about even when it is watched and can be started again.

## After the tool changed again

The tool was changed once more after the twenty second drawings were judged, and this drawing was
judged again, only on what is new or changed. The review's line as it reads now: **19 questions
(High 0, Consider 18, Info 1), shown as 6 cards. Marked noise by the drawer: 1.** (It was 15
questions, 5 cards, 0 noise when the second drawing was judged.)

Each new or changed question, kept or noise:

- **`core-db-no-cache` — scope changed** (every store a service reads is asked, file stores as well
  as databases, and a cache beside a reader no longer silences the question): the question my second
  report called a regression bought with honesty is back. The git repositories are asked at Consider
  again — the API reads packfiles with no cache beside it, and the runners' hot-repository cache no
  longer counts as a cache of those reads — and that is the single best outcome of this pass for
  this system. **Kept**: the git store (clone and raw-file spikes were the first report's own
  example of a fair question), the build logs and artifacts (now asked, at Consider), and the
  repository metadata and search index as before.
- **`core-db-no-cache`, Info, of Packages** — **kept**, and here the gentle strength is right: the
  package CDN genuinely sits beside the registry and takes these reads, so the origin store earns
  the Info, not the Consider. This is the rule working exactly as the change intended.
- **`core-stream-stalls`** — "What happens when this stream stalls?", Consider, of the runner's log
  stream: **noise**, the only new question marked. A build log legitimately goes quiet — a step with
  nothing to print sends nothing for minutes — so silence is not evidence of a stall, and nothing
  waits on this stream "for good": the person watches a page that also shows the run's status, and
  the queue lease, not the log flow, is the liveness signal. The rule's suggestion, to choose a time
  after which silence means lost, would kill healthy builds. The rule cannot tell a stream that may
  pause from one whose silence means breakage; the answer stream in the other drawing is the kind it
  was written for, and this is not.
- **`core-db-no-backup`, of Code search index — no longer asked.** The index now says
  `stateful: false` (it is rebuilt from the repositories), which is the truth, and the backup
  question disappears. I had kept that question in the second pass — the reindex story, how long
  search is degraded, is a real review topic — so this is a small loss to record: saying a store can
  be made again silences the only question about how long making it takes, and replicas 2 means the
  new "going without it" question does not fire either. The rebuild time is again words in a note.
- **`core-no-timeout` for a job's line (no longer asked firmly at 0)** — nothing to judge here: no
  line from the build job has timeout 0 (its artifact upload is unset, so it stays Consider, as
  before). The reasoning is sound: nothing waits behind a run.
- **`core-single-instance-service` (a queue's hand-off is not a caller)** — nothing to judge here:
  no one-instance worker fed by a queue exists in this drawing.

What I changed in the drawing and why:

- The code search index gets `stateful: false` — it is rebuilt from the repositories, which the
  first drawing said in a note and the tool can now hold as a property. This removes the backup
  question honestly; I did not leave the property out to keep a question.
- No idle time is put on the runner's log stream: a quiet build step means no time after which
  silence means lost truly exists, and inventing one would be choosing a value to make the stall
  question go away. The question is asked and marked noise instead.
- The noise mark on the log stream is the drawing's first; nothing was removed, because no earlier
  mark became stale — this drawing had no marks to begin with.

Whether the three changes I asked for most are met:

1. **A store of files that says how its copies relate, asked about reads — partly met.** The reads
   half is met, and it matters: the git store is asked about ten-times traffic again, at the strength
   the first report called fair. The copies half is not: lag, the moment a write is acknowledged,
   and corruption recovery are still notes — push loss, this system's most feared failure, remains
   unaskable.
2. **Permission asked wherever access is checked, with staleness and delivery promises — not met.**
   The one-minute decision cache and the webhook queue are as silent as they were in both earlier
   passes.
3. **A count on the job fleet, and halfway questions that survive re-runnability — not met.** The
   job block gained no count, and the lease-handoff, double-run and cleanup questions still have no
   rule to live on.
