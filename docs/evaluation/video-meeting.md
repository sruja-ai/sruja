# Video meetings (like Zoom)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Video meetings (like Zoom)](images/video-meeting.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 38 | 43 | 5 | 2 | 0 |
| Second, with the app after its first changes | 38 | 45 | 10 | 6 | 0 |
| Second, at the third pass | 38 | 45 | 10 (High 0, Consider 10, Info 0) | 6 | 0 |

## What was drawn

The same system as the first drawing, redrawn with the tool at the third pass: two people; the four
programs they use on their own devices (desktop and mobile app, web page, room device, account
portal page) as client blocks with `uses` lines; a nearest cloud site holding the signalling load
balancer, TURN and STUN servers and a TCP tunnel; one meeting server per meeting holding it in
memory with a standby in another site; media routers that forward everyone's sound and picture over
UDP streams; a cross-site bridge to media routers in other sites; a meeting session cache, a
presence cache, meeting, account, chat and recording records; the recording pipeline (queue,
standing transcoder pool, recording records, a file store of finished recordings); the usage
pipeline (one worker taking from a queue of usage events into a warehouse); and five external
systems: identity, telephony, push, email, payments. 38 blocks, 1 group, 45 connections.

Drawn from my own knowledge of what Zoom says publicly about its real-time cloud (people reach the
nearest site; one meeting server per meeting; media routers forward rather than mix), simplified,
and guessed where nothing is public. The blocks and scope are the first drawing's; nothing was
added or dropped.

## What changed since the first drawing

- The four programs on people's own devices are `client` blocks now, each with a `uses` line from
  the person. The first drawing drew all four as services with one instance.
- The web client and the room device gain the `uses` lines they lacked (in the first drawing
  nothing reached them).
- Sound and picture travel on `stream` lines over `udp`, instead of `sends` over "something else"
  with the words written on the line. The TCP tunnel stays a stream over "something else", because
  TCP is not one of the ways offered.
- The recordings are a `fileStore` with three copies now, not a database.
- The meeting server's call to the scheduling service is a `read` now — it fetches the meeting's
  schedule. The first drawing drew it as a `call`.
- The sign-in redirect to the identity provider and the transcoder's write of a rendition are marked
  `safe: true` — an authorize request asked again asks the same question again; a rendition is PUT
  whole under one key, so a repeat writes the same bytes.
- The transcoder stays a service on purpose: it is a standing pool of workers taking from a queue,
  not a run that starts and ends, so the job block does not fit it.
- Presence stays without a time to live, as drawn first: the meeting server publishes presence to
  that store, and how a stale entry goes away is a question a reviewer would want asked.

No property was changed to make a question go away; the two `safe: true` marks and the one `read`
are corrections of what the connections truly do, and each is listed above.

## Blocks that were missing

None. Every block the first drawing wished for exists now: the client block took the four programs
on people's devices, the file store took the recordings, and the stream took the media. The five
wishes below are about what no block can still say, not about a block that is absent.

## Questions asked

Questions: 10 (High 0, Consider 10, Info 0), shown as 6 cards. Marked noise by the drawer: 0.

I would keep all 10; none are noise; none are wrong. Every one of them is a question a person at
the review of this system would want asked of the thing it is asked of: what happens to the state
of a meeting server or media router when an instance dies; ten-times read traffic on meeting,
account and chat records; how stale presence entries go away; the one usage worker stopping or a
message in its queue failing for ever; a notification going out twice. This is the honest result of
the changes: the first drawing's noise was four fleet questions about phones, browser pages, a room
device and a portal page, and the client block took exactly that away. No mark was needed, so none
matched nothing.

Since none were noise, the three weakest kept questions, quoted with their rule and target:

1. "What happens when the data behind this cache changes?" — `core-cache-no-expiry`, of the
   **Presence cache**. The wording assumes a cache in front of a database, and there is no database
   behind presence: the meeting server publishes presence to that store. The concern behind the
   question is still the right one — with no time to live, an entry for a dropped participant is
   served until something removes it — so it stays, but a person would phrase it as "how does stale
   presence go away?", not this.
2. "What happens if this goes through twice?" — `core-retry-not-idempotent`, of the notification
   service's call to the **Push notification service**. A repeated push is a visible duplicate on a
   phone, not a double charge; the question's own words ("a payment is taken twice or an order is
   placed twice") overstate it. Fair as a prompt at Consider strength, but it is the weakest of the
   ten.
3. "What happens to its state when an instance dies?" — `core-stateful-service`, of the **Meeting
   server**, at Consider strength. The question is wanted, and for this block it is the most
   important question in the system — a meeting lives in that server's memory — but a person would
   put it at the top of the agenda, and the tool's strongest word for it is "Consider". Wrong
   strength, right question.

Also worth saying: High is 0. The tool's only firm questions are about a single-instance service and
a single-replica database, and this system plausibly has neither, so nothing in the review is asked
firmly, even though the loss of a meeting server mid-meeting is the system's sharpest risk.

## The new questions

The ten questions added since the first drawing, and whether this drawing wanted them:

- **What happens to its state when an instance dies?** (`core-stateful-service`) — asked of the
  meeting server and the media router. Wanted, twice; this is the question that reaches the
  meetings-in-memory fact the whole design rests on. Too gentle for the meeting server.
- **How is this database brought back after a mistake?** (`core-db-no-backup`) — not asked here:
  every database says backups. The first drawing's databases said it too, so the question has never
  had anywhere to land in this system; it is wanted in principle and waits for an honest drawing
  that stores something without backups.
- **What happens if this store is lost?** (`core-file-store-one-copy`) — not asked: the recordings
  have three copies. The block was the wanted one; the question would have been exactly right for
  the recordings had they stayed at one copy, and it is the question the first drawing's database
  block could never have asked about files.
- **What happens when the data behind this cache changes?** (`core-cache-no-expiry`) — asked of the
  presence cache. Wanted for the concern, wrong for the wording (see above): presence is published
  to that store, not cached from a database behind it.
- **What happens when this cache is lost?** (`core-cache-one-instance`) — not asked: both caches run
  more than one instance. A person would still ask what happens to the meetings whose session
  entries sit on a lost shard of the six-instance session cache, so the one-instance trigger is a
  narrow version of a real question.
- **What happens when this consumer stops?** (`core-queue-single-consumer`) — asked of the usage
  events queue. Wanted: the drawing's own note q2 is the answer to it ("a day of lag is fine;
  losing a day is not"), which is what a good question sounds like.
- **What happens to a message that keeps failing?** (`core-queue-no-dead-letter`) — asked of the
  usage events queue. Wanted: lost usage events are lost minutes billed to customers.
- **What happens if this job stops halfway?** (`core-job-not-restartable`) — not asked: no job is
  drawn. The per-run question was wanted — for the transcoder — but the transcoder is honestly a
  standing worker pool, and the job block does not fit it, so the question is unaskable here.
- **Who notices when this job does not run?** (`core-job-unwatched`) — not asked, for the same
  reason. The stuck-recording question a reviewer would ask is its cousin, and it goes unasked too.
- **What happens if this goes through twice?** (`core-retry-not-idempotent`) — asked of the email
  and push provider calls. Wanted, twice: these are the two connections in the drawing where a
  repeat is genuinely visible. The three places the first drawing earned the question dishonestly
  (a schedule lookup, an OAuth redirect, a file PUT) no longer earn it, because they are now drawn
  as what they are.

The two new variants of old questions never fired here: no service is left with one instance (so
the gentle "nothing in the diagram starts it" form never appears), and no service reads a database
and a cache at once (so the Info form of the read-traffic question never appears either).

## Questions missing

- When the meeting server holding a meeting dies mid-meeting, how long does the standby in the
  other site take to take over, what do the participants see meanwhile, and how much of the meeting
  is lost?
- How does a client choose its nearest site, and what happens when that site is lost or unreachable:
  do the meetings move, do the clients re-home, and how many meetings are disrupted at once?
- What is the largest meeting one media router forwards, and what happens in a five-hundred-person
  webinar: what saturates first, the router, the bridge, or the clients' connections?
- A transcode run that dies halfway leaves a partial rendition and a recording that says
  "processing" for ever: who notices, what redoes it, and what does the user see while it is stuck?
- When the payment provider is slow and the call times out after a charge went through, how does
  billing learn the result, and what stops a double charge or a missed one?
- Who can watch a recording, how long are recordings and chat messages kept, and how are they
  encrypted at rest?
- Meeting sessions run longer than the session cache's one-hour time to live: are entries refreshed
  while a meeting runs, and what happens to a live meeting whose session entry expires?
- The signalling socket is one long-lived connection: how fast do clients notice a half-open socket,
  and what does a person see while their client quietly reconnects?

The first drawing had no report and so no missing list of its own; these are asked fresh. The first
two are the questions the drawing's own note q1 points at, which the tool cannot reach.

## Rough edges

- A client block says nothing about itself: no properties, so nothing can say how many kinds of
  device run it, that the room device is shared hardware with its own admin account, or that the
  app holds an offline copy of anything. The whole client is its lines.
- The standby copy of each meeting is prose on a note; nothing pairs a block with its standby, so
  nothing can be asked about how leadership moves between sites.
- One stream line stands for the fan-out to everyone in the meeting, and a second line for the media
  coming back: two lines for one UDP flow, and no place for how many people either line serves.
- The transcoder gets no question at all: the per-run questions exist only for jobs, and an honest
  drawing of a worker pool is a service.
- The meeting server's fetch of the schedule had to be drawn as `reads` for the repeat question to
  go away; a drawer would naturally draw a plain call there first, and the tool would ask whether a
  lookup is harmful twice.

## Before and after

The first drawing, under the old tool: 5 questions (High 2, Consider 3), 2 cards, none marked noise
(it was drawn before the tool had the noise field) — and both High questions were about the two
"services" that were really programs on people's devices, so I judge 2 of the 5 noise. Reviewed by
the tool as it stands now without being redrawn: 17 questions (High 2, Consider 15), 8 cards. I
reviewed that question by question myself: 4 of the 17 were noise — every one of them a
`core-single-instance-service` question about a program on a person's device — and 2 more were
asked only because the drawing lacked the words for what the connections were (a schedule lookup
and an OAuth redirect, both drawn as plain calls, earning "what happens if this goes through
twice?").

Gone: all four fleet questions about a phone, a browser page, a room device and a portal page (the
client block removes the whole class — the single-instance rule cannot reach a client, so it cannot
fire wrongly on one); the repeat question on the schedule lookup and the OAuth redirect (drawn as a
read and as safe); the recordings living in a database block (now a file store, and the questions
fit); the media drawn as messages (now streams over UDP).

Remain: the cross-site story is still prose on a note; the signalling session's timeout still reads
as if it were the session's; the fan-out and every rate or size are still invisible; the transcoder's
per-run questions are still unaskable.

New: the questions that remain are all ones a reviewer would keep — 10 of 10, where before 4 of 17
were noise — but the review's High strength now has nothing at all to say about this system, and
the two questions a person would put first (a meeting server dies mid-meeting; a whole site is
lost) are reachable only through a Consider-strength state question and a note.

Numbers side by side: questions 5 (old tool, first drawing) → 17 (new tool, same drawing) → 10 (new
tool, new drawing; still 10 after the third pass — the four stream-stall questions it added were
answered by giving the streams the stall times the design truly has, see the last section); cards
2 → 8 → 6; High 2 → 2 → 0; noise (as I judge each) 2 → 4 → 0.

## What would help most

1. **A way to say that a block has a standby in another place, and a firm question about the move**
   — who takes over, how long, what is lost. The meeting server's standby is the load-bearing fact
   of this design, and the tool's closest approach is a Consider-strength question about state. The
   editor's first report asked for the same thing under the name "one active holder per key"; it is
   the same gap.
2. **A number anywhere: a rate on a line, a size on a store, a count on a fan-out.** "What happens
   at ten times read traffic?" is the tool's best capacity question and it is floating free of what
   it is ten times of; and a meeting of five hundred is indistinguishable from a call between two
   people.
3. **The job questions for standing worker pools, or a block between service and job.** The two
   questions a transcode fleet earns — a run stops halfway, who notices a stuck recording — are
   exactly the job's questions, and the honest block for the fleet is a service, which is asked
   nothing.

## After the tool changed again

The tool changed once more, from what the twenty second drawings showed, and this drawing was
judged again, only where the questions are new or changed. The review's line as it reads now:
**Questions: 10 (High 0, Consider 10, Info 0), shown as 6 cards. Marked noise by the drawer: 0.**
The same as at the second pass: the four new questions the tool now asks about streams were
answered by giving the streams the stall times the design truly has, and everything else stands.

Each new or changed question, kept or noise:

- **"What happens when this stream stalls?"** (`core-stream-stalls`, new) — asked at Consider of
  all four media streams while no stall time was set. Kept, all four: this is the media-side
  cousin of the half-open-socket question already in missing, and Consider while the time is
  undecided is the right strength for it. It is asked no longer, because the streams now carry the
  times the design truly has — a participant's incoming media silent for three seconds and the app
  says reconnecting and rejoins; a path that sends nothing at all for five seconds is given up on
  and the client moves to another. The question went away because the value was decided, not to
  dodge it; had any of the four truly had no such time, I would have wanted it asked there.
- **"What happens at ten times read traffic?"** (`core-db-no-cache`, changed: a store of files is
  asked as well as a database, and a cache beside the reading service no longer silences the
  store) — the same three targets at the same strength as before, kept, because no reader of a
  store in this drawing has a cache beside it. The change's effect here is honesty of route: the
  question now belongs to the store, not to whichever cacheless reader happened to exist, and the
  reason's words cover a store of files.
- The other three changes reach nothing in this drawing: no database in it can be made again (all
  five hold original data, so none gets `stateful: false`), no job is drawn (so the change to a
  job's line at timeout 0 is out of reach), and no service runs as one instance (so the change to
  a worker a queue hands to is out of reach too).

What changed in the drawing, and why: the four media streams got their `timeout` — the time after
which the system treats them as lost, which the tool can hold on a stream now and could not hold
anywhere before. The values are the design's own, guessed where nothing is public, and are said
under `changes`. No store got `stateful: false`, because none can be made again. The drawing had
no noise marks at the second pass, so none needed removing, and the review now asks nothing I
would not keep, so none were added.

The three changes asked for most, met or not:

1. **A way to pair a block with its standby in another place, with a firm question about the
   move** — not met. The meeting server's standby in another site is still prose on note q1.
2. **A number anywhere (a rate on a line, a size on a store, a count on a fan-out)** — not met. A
   time on a stream is the first number any line can carry, and it is welcome — it put the
   media's give-up times into the model — but a stall time is not a rate, a size or a count, and
   "ten times read traffic" is still floating free of what it is ten times of.
3. **The job's questions for standing worker pools, or a block between service and job** — not
   met. The change to a worker a queue hands to reaches only one-instance workers; the transcoder
   runs twenty instances and is still asked nothing about its runs.
