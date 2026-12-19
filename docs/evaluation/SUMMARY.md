# What drawing real systems showed

Twenty real systems were drawn with the app to find what it could not say, where it asked
something wrong or useless, and where it asked nothing where a person at a design review would
have asked. What they showed was used to change the app, and the same systems were drawn again to
see what the changes did. This page says how it was done and what came of it. Each system has its
own page, listed below.

What the review can now prove rather than only ask is scored against a labelled corpus in
[invariants.md](invariants.md), with the drawings that now block a headless check. Before the
classification every finding was advisory, so none blocked; no drawing gained or lost a question,
since the classification is recorded on each finding and the one rule that reads evidence asks
nothing of a drawing that has none.

## How it was done

- **By agents, at the builder's request.** Each system was drawn by an agent from a short
  description, through the app's own code: a block starts with the properties it gets from the
  palette, the file is checked the way it is when opened, the same rules are asked, and the same
  check says what sits on top of what. In the first drawings, nineteen systems were drawn by agents
  and one (video meetings) by the builder. In the second, ten agents drew two each. The builder
  wrote the brief and the script, and is not a neutral judge of the result.
- **Three passes.** Drawn once, with the app as it stood. The builder read the reports, changed
  the app, and had the same systems drawn again with what was new. That second round
  showed faults of its own, so the app was changed once more, and each drawing was then judged a
  third time, only on the questions that were new or had changed. For twelve systems that was the
  agent that had drawn it; for eight, a different agent that kept the first judge's marks.
- **A question that is noise counts against the app.** Each drawer went through every question and
  marked those a person at the review would not want asked, about that thing, with the reason.
  A mark that matched no question is reported by the script, so a count could not quietly drift.
- **A rule was changed only where at least two drawings named the fault**, with one exception,
  said below where it is met. Each change was measured against all twenty before it was made.
- **None of these is a company's real design.** They are drawn from what is public, simplified, and
  guessed where nothing is public. They are named after well-known products only to say what kind
  of system they are.
- **A second reader reviewed the code and the documentation** of the first changes, and what it
  found was fixed before the second round's changes were made.

Not done: someone who did not build the app, and is a person, drawing systems with it in the
browser. Only one small diagram was drawn by hand in the app itself, to see what drawing is like.
Everything here was drawn from the command line. What it takes to try it on other engineers is in
[outside-testing.md](outside-testing.md).

## The twenty systems

Each is linked to its page. The numbers are what the review asked of each drawing: how many
questions, and how many of those the drawer marked as noise. The last two columns are the second
drawing, judged twice. Blocks is its size.

The third pass is the last time the drawers judged these drawings. What has been added to the app
since, from a hands-on test, is [counted apart at the end of this page](#what-a-hands-on-test-added),
and the numbers on each system's own page are of that pass.

| System | Blocks | First drawing | Second drawing | Third pass |
| --- | --- | --- | --- | --- |
| [Assistant over company documents](assistant-over-documents.md) | 33 | 9, 3 noise | 13, 4 noise | 12, 2 noise |
| [Bank nightly batch](bank-nightly-batch.md) | 29 | 10, 10 noise | 11, 7 noise | 8, 4 noise |
| [Code hosting and CI](code-hosting-ci.md) | 34 | 16, 1 noise | 15, 0 noise | 19, 1 noise |
| [Coding agent in the terminal](coding-agent.md) | 32 | 32, 26 noise | 30, 21 noise | 33, 25 noise |
| [Collaborative document editor](collaborative-editor.md) | 27 | 10, 2 noise | 12, 0 noise | 13, 0 noise |
| [Fleet telemetry](fleet-telemetry.md) | 31 | 5, 1 noise | 9, 1 noise | 11, 2 noise |
| [Hospital appointments](hospital-appointments.md) | 37 | 54, 22 noise | 55, 13 noise | 55, 13 noise |
| [Maps and navigation](maps.md) | 32 | 13, 3 noise | 19, 2 noise | 18, 1 noise |
| [Phone messaging](messaging.md) | 30 | 7, 2 noise | 12, 0 noise | 13, 0 noise |
| [ML platform](ml-platform.md) | 26 | 4, 3 noise | 7, 3 noise | 8, 3 noise |
| [Multi-tenant SaaS](multi-tenant-saas.md) | 31 | 9, 4 noise | 12, 2 noise | 12, 2 noise |
| [Notification fan-out](notification-fanout.md) | 41 | 3, 1 noise | 8, 1 noise | 10, 1 noise |
| [Online store](online-store.md) | 45 | 8, 2 noise | 11, 2 noise | 12, 2 noise |
| [Order saga](order-saga.md) | 27 | 8, 4 noise | 15, 2 noise | 18, 2 noise |
| [Payments API platform](payments-api.md) | 35 | 21, 4 noise | 24, 2 noise | 25, 2 noise |
| [Ride hailing](ride-hailing.md) | 35 | 8, 5 noise | 8, 3 noise | 14, 4 noise |
| [Social feed](social-feed.md) | 38 | 10, 6 noise | 15, 4 noise | 14, 4 noise |
| [Video meetings](video-meeting.md) | 38 | 5, 0 noise | 10, 0 noise | 10, 0 noise |
| [Video platform](video-platform.md) | 38 | 12, 7 noise | 13, 6 noise | 14, 5 noise |
| [Web search](web-search.md) | 38 | 10, 4 noise | 9, 1 noise | 10, 2 noise |
| **All twenty** | | **254, 110 noise** | **308, 74 noise** | **329, 75 noise** |

| | Questions | High | Consider | Info | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- | --- |
| First drawings, app as it was | 254 | 72 | 182 | 0 | 74 | 110 (43%) |
| Second drawings, app after the first changes | 308 | 45 | 253 | 10 | 116 | 74 (24%) |
| The same drawings, third pass | 329 | 39 | 262 | 28 | 120 | 75 (23%) |

The first drawing of video meetings was the builder's own, and was not marked.

Two things are true at once in those numbers. The share of questions marked noise fell by half
between the first and the second drawings. It did not fall again in the third pass: the changes
made then removed seven questions, five of them marked noise, and added forty-eight, of which
nine were marked noise and thirty-nine kept.

The coding agent's drawing weighs on every total. It is one program on one person's machine, drawn
as thirty-two blocks because the permission gate, the sandbox and the tools are parts a review
should see; to the rules they are thirty-two services, and twenty-five of its thirty-three
questions are noise. Without it, the three passes read 222 questions and 84 marked noise (38%),
then 278 and 53 (19%), then 296 and 50 (17%).

Since the third pass the coding agent has been drawn again with the **Component design** pack, on
13 December: its parts are components and adapters now, and the review asks it 14 questions where
the third pass was asked 33, 6 of them carrying that pass's mark for noise where 25 did. Nobody
has judged that drawing; the numbers above are left as they were judged, and
[its own page](coding-agent.md) says what changed.

The pack has a sample of its own, [the inside of a booking service](booking-service.md): ten
blocks in its four layers, with a circle of dependencies and a layer reaching below it drawn wrong
on purpose. The review asks it three questions in two cards, both about those two and nothing
else. It is not one of the twenty, and nobody has judged it.

The drawings are in [`examples/`](../../examples/), each as the file the app keeps, and a test
opens every one. The picture on each page is the app's own export of the drawing.

## What the first drawings showed, and what was built

| Fault | Drawings | What was built |
| --- | --- | --- |
| No block for a program on the user's own device. A phone app or a browser page was a service, and was asked what happens when its instance dies. | 12 | A **client app** block, outside the system as a person is. Nothing is asked about it, and a line that starts at it is not asked about hanging. |
| Five properties were written on blocks and read by no question. A cache or a queue was asked nothing at all. | 9 | Ten new questions, listed below. |
| No block for a store of files. Recordings and artifacts were databases, and were asked about a primary. | 6 | A **file store** block: how many copies, and whether all of it can be made again. |
| No block for work that starts from a clock or a trigger and ends. A service nothing sends to was never asked about its one instance. | 8 | A **job** block: whether a run can start again, and whether someone is told. A service nothing calls is asked about one instance too. |
| Any cache beside a service silenced the question about read traffic, for every store that service read. | 8 | Asked again where the reader reads several stores. The second drawings showed this was not enough. |
| No word for a stream of sound, telemetry or tokens. | 7 | A connection can **stream**, and be carried by **UDP**. |
| No way to say a line is safe to repeat, so a retried payment or webhook could not be said to be harmless twice, and nothing asked about it either. | 5 | A connection can be said to be **safe to repeat**, and a retried line that is not is asked what happens if it goes through twice. |
| "What happens when the downstream hangs?" asked of a line that started outside the system. | 3 | Not asked of a line that starts at a person, an app on their device, a load balancer or a system run by someone else. |
| "Likely next" was offered only while a person was selected, and a line to a queue said it called. | by hand | Offered after every block, and the new line says what it does. |

Also from drawing by hand: the README's row for adding a block said something untrue, and a
person's line read "User calls Load balancer and waits". Both are fixed.

## What the second drawings showed, and what was built

| Fault | Drawings | What was built |
| --- | --- | --- |
| A cache beside the reader still silenced the question about read traffic. Twelve stores in seven drawings got no question; in eight of them the cache took none of their reads. | 7 | Every store a service reads is asked. Where each reader has a cache beside it, the question is Info and says that nothing shows which of its reads the cache takes. |
| A store of files was asked nothing about read traffic, so moving a store to the honest block removed a question the drawer wanted. | 6 | The rule asks of a store of files as of a database. |
| A store built from other data, such as a search index, was asked how it is restored. The property that says it can be made again was read by nothing, and its label gave nothing away. | 7 | The property is labelled "Cannot be made again". Such a store is not asked about backups, and with one replica it is asked at Consider, not High. |
| Nothing was asked of a stream, so a stream that stops sending had no question. | 3 | "What happens when this stream stalls?", of a stream with a service or a job at one end. |
| A job's line with no timeout on purpose was asked firmly about hanging. Four of the five such questions were noise. This is the one change made for a single drawing. | 1 | A job's line is asked gently while no timeout has been chosen, and not firmly at 0. |
| A worker that a queue hands to was asked firmly, with a reason about callers seeing errors. The decisions said it was asked gently. | second reader | A queue that hands to a service is not a caller. |

Making the pictures for these pages showed a fault in the app itself: in every SVG and PNG
exported with the key, each title of the key was written over the first row under it. It had been
so since the key was made. It is fixed.

## The questions added after the first drawings

Asked in the second drawings, at the third pass. "Noise" is how many the drawers marked.

| Question | Asked | In drawings | Noise |
| --- | --- | --- | --- |
| What happens to its state when an instance dies? | 18 | 10 | 0 |
| What happens if this goes through twice? | 55 | 18 | 4 |
| Who notices when this job does not run? | 7 | 6 | 0 |
| What happens when the data behind this cache changes? | 5 | 5 | 2 |
| What happens to a message that keeps failing? | 3 | 3 | 0 |
| What happens if this store is lost? | 6 | 2 | 3 |
| What happens if this job stops halfway? | 1 | 1 | 0 |
| What happens when this consumer stops? | 1 | 1 | 0 |
| What happens when this cache is lost? | 0 | 0 | 0 |
| How is this database brought back after a mistake? | 0 | 0 | 0 |

The last is asked of nothing now, where it was asked ten times in seven drawings in the second
round: every store in the twenty that can be made again says so now. The second drawings were
asked it of three that were noise.

The questions that were kept everywhere they were asked are the ones about a job nobody is told
about, a message that keeps failing and the state of a service that keeps state. The ones marked
noise are about things the drawing cannot describe: a cache that is written through rather than
read from, and files that belong to one person and have nothing to be ten times of.

## What the third pass showed

The changes made after the second drawings added forty-eight questions to the drawings as they
stood.

| Question | Added | Kept | Noise |
| --- | --- | --- | --- |
| What happens when this stream stalls? | 18, in 9 drawings | 16 | 2 |
| What happens at ten times read traffic? | 30, in 14 drawings | 23 | 7 |

The stalled-stream question did what a question is for. In five drawings the drawer then gave
fourteen streams the time after which the design treats a silent stream as lost, which the app can
now hold, and the question retired because the decision was made. It was noise where a stream is
not a wire anyone waits on: a build's log written to a file, and two parts of one program.

The read-traffic question was kept for the stores whose reads grow with user traffic, and marked
noise where they do not: packages read at the pace of a company's own rollouts, a warehouse read by
one job, a store read once to warm a counter, and one person's own files. The rule still decides
by whether a cache is beside the reader, not by what is read.

Eleven stores in eight drawings were said to be made again, now that the app can say it.

## The questions at the third pass

Across the twenty drawings. The healthcare pack's questions are asked of one drawing, the hospital.

| Question | Asked | In drawings | Noise |
| --- | --- | --- | --- |
| What happens at ten times read traffic? | 100 | 20 | 29 |
| What happens if this goes through twice? | 55 | 18 | 4 |
| What happens when retries pile onto a struggling dependency? | 41 | 19 | 11 |
| What happens when the downstream hangs? | 38 | 8 | 5 |
| What happens to its state when an instance dies? | 18 | 10 | 0 |
| What happens when this instance dies? | 12 | 2 | 11 |
| Who notices when this job does not run? | 7 | 6 | 0 |
| What happens if this store is lost? | 6 | 2 | 3 |
| What happens when this stream stalls? | 6 | 3 | 2 |
| What happens when the data behind this cache changes? | 5 | 5 | 2 |
| What happens to a message that keeps failing? | 3 | 3 | 0 |
| What happens if the primary fails? | 2 | 1 | 0 |
| What happens when this consumer stops? | 1 | 1 | 0 |
| What happens if this job stops halfway? | 1 | 1 | 0 |
| Healthcare and DPDP, the seven of its questions that were asked | 34 | 1 | 8 |

The question about read traffic is the most asked and the most marked noise. It decides by the
shape of the drawing, a service that reads a store with or without a cache beside it, and not by
what is read. The question about retries without a breaker was marked noise eleven times where a
retry cannot pile up: one file retried at a time, a schedule polled once a minute, a batch that
backs off.

## What a hands-on test added

After the third pass, a short hands-on test in one browser window found a drawing of eight blocks
and ten connections that asked nothing, though it had one load balancer on one instance, a client
app writing straight to a database, and three services calling in a circle. Seven rules were written
for what it showed, each in a pull request of its own, and the same twenty drawings were asked
again. That drawing is kept beside the tests, as `src/testing/trap.json`, and is asked all seven.

| Rule | Question | Asked | In drawings |
| --- | --- | --- | --- |
| Load balancer on one instance | What happens when this load balancer goes down? | 0 | 0 |
| Client reaches a store | What checks what this connection reads and writes here? | 0 | 0 |
| Calls in a circle | What happens when these calls go round in a circle? | 0 | 0 |
| Timeout budget | What happens if this call takes longer than its caller waits? | 44 | 14 |
| Retries stacked on retries | What happens when retries stack on retries? | 11 | 7 |
| Shared database | Which service owns this database? | 25 | 16 |
| Dual write | What happens if the write and the event disagree? | 19 | 13 |

The twenty drawings went from 329 questions to 428. None of the 99 new ones is High: 51 are Consider
and 48 Info. Three of the seven rules ask nothing of them, as they should: every load balancer there
has two or more instances, no client app or person reaches a database, and every circle goes
through a queue or a stream.

Two of the rules are not as the fix plan first worded them, because of what the drawings showed. A
client app is asked about a cache only where it writes to one: worded as any line to a store, the
rule asked six questions, and each was an app fetching pictures, tiles or packages from a cache
that is a CDN. A call that outlasts only the least patient of several callers is asked gently,
since a drawing does not say whose requests reach it.

No drawer has marked these, and the third pass has not been redone with them. The one who wrote the
rules read each new question, and doubts 20 of the 99. Eight it would call noise, seven of them in
two drawings whose own nature is at fault: the coding agent, which is one program on one machine,
and the ML platform, whose model servers load a model before they take traffic. Twelve are of low
value or doubtful: the second writer is a job keeping the same data in order, or a webhook is
retried on purpose. Whether to narrow those rules is left open; each rule's pull request says which
condition would come out.

## The rules of 14 December

The app was given the optional numbers of [spec 14](../spec/14-numbers.md), fields for who a block
lets in and whether a store holds one tenant or many, and nine rules that ask about what is given:
three about capacity, three about who may call what, and three about data held for tenants. The
twenty drawings and the trap were asked with them, the way the passes before were run; the record
is on [their own page](numbers-rules.md). The number rules ask nothing anywhere, since no drawing
gives a number, exactly as the specification expects. The follow-up rules ask about the door of the
system and about the stores several services write: between two and eight questions a drawing. One
fault was found in them and fixed: the question about a block whose access is unsaid was asked of
the person's own app, which is not a door of the system. After the fix nothing was found wrong.

## What remains

Each needs a decision before it is built. [The build status](../build-status.md) has the same list
with the older items.

- **Scale.** A full run of the rules takes about a quarter of a second at 1,000 blocks and about
  twenty-six seconds at 5,000, while the commit path stays under a millisecond per thousand. No
  budget is agreed, so nothing is cached yet; the measurements are in [scale.md](scale.md).
- **A decided value ends the conversation.** Most questions are asked only while a value is left
  undecided, so a drawing with plausible production values is asked nothing firmly: in the second
  drawings High fell from 72 to 45, and in sixteen of the twenty there is none. What follows the
  decision is asked by nothing.
- **A number has nowhere to go.** "Ten times read traffic" is asked without anything saying ten
  times what. A rate, a size, a count or a deadline has no place on a block or a line.
- **A job cannot say how many runs go at once**, and a standing worker that takes from a queue and
  runs to the end for each message is neither a service nor a job to the rules.
- **A store that can be made again** is no longer asked how it is restored, and nothing asks what
  making it again costs.
- **Access, tenancy, privacy and residency** are facts no rule can read, outside the one domain the
  healthcare pack covers. In the hospital drawing eight of the thirty-four questions that pack
  asked were marked noise: it asks storage questions of caches, queues and stateless blocks.
- **A client app has no properties**, so what works offline and how stale it may be cannot be said.
- **One thing in many parts**: an index in thousands of shards, one active holder per document,
  a standby in another site, copies that may lag.
- **A queue** cannot say its depth, its lag, its retention or its replay. **A cache** cannot say
  which reads it takes.
- **A chain of availability targets** — one block promising 99.99 and waiting on three that
  promise 99.99 — is left out of spec 14, and not built.
- **A store that only a job reads** is not asked about read traffic.
- Older items, still open: managed stores, timeouts offered on lines that send or take, the words
  on a line hidden behind a block, "takes" naming the head of its arrow, delivery guarantees.

## The limits of this evaluation

- Everyone who drew or judged works with the builder, and all are agents. No person who did not
  build the app has drawn with it.
- The drawings were made from the command line, through the app's code, and not by hand in the
  browser. They show what the app can say and what it asks; they say little about what drawing by
  hand is like, beyond one small diagram.
- The systems are simplified and partly guessed. A question that was noise in a drawing may be
  wanted in the real system, and the other way round.
- The builder chose which faults to fix, from the reports. The rule that a change had to be named
  by at least two drawings was followed, but the choice of what counts as the same fault was the
  builder's.
