# Coding agent in the terminal (like Claude Code)

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Coding agent in the terminal (like Claude Code)](images/coding-agent.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 32 | 43 | 32 | 5 | 26 |
| Second, with the app after its first changes | 32 | 43 | 30 | 7 | 21 |
| Second, at the third pass | 32 | 43 | 33 (High 22, Consider 11, Info 0) | 8 | 25 |
| Third, drawn again with the Component design pack, not judged | 37 | 47 | 14 (High 6, Consider 7, Info 1) | 7 | 6, by the third pass's marks |

## What was drawn

The same coding agent as the first drawing, from the same sources: what is public about Claude
Code, OpenAI Codex CLI, Gemini CLI and aider, plus the MCP and OpenTelemetry conventions, as I know
them; simplified, our names. One program on the developer's machine — terminal UI, agent loop,
model client, permission gate, hooks runner, edit/shell/search tools, a sandbox around the shell,
git, sub-agent runs, an OTel shipper, and four local file stores (settings, transcript, memory, the
working tree) — plus the model provider (API edge, quota ledger, main and small model inference,
prompt KV cache) and the tool maker (update check, telemetry ingest, telemetry warehouse, usage
accounting, usage records). 32 blocks, 3 groups, 43 connections: the same blocks as the first
drawing with four databases become file stores and one service become a job.

## What changed since the first drawing

- The developer now `uses` the Terminal UI, the person operating their own app.
- The model line is a `stream` (HTTPS POST, tokens back as SSE), with an idle timeout between
  chunks instead of a whole-answer timeout; retries stay, no breaker, not marked safe — a retried
  streamed turn re-sends and re-bills its prefix.
- The loop's updates to the terminal are a `stream` too.
- Settings, transcript, memory and the working tree are `fileStore`s: one copy on one disk, none
  rebuildable.
- Sub-agent workers is a `job`: a run per task, started by the loop, ended by its report,
  restartable, watched. The first drawing's "4 instances" was a concurrency limit, not a fleet —
  corrected.
- The update check is `reads`.
- What did not move: the CLI's parts are still services, because the new client block cannot hold
  parts of one program; the person-wait and the in-process waits are still timeout 0 with the
  meaning in the label.

## Blocks that were missing

- **Components of one program on one machine.** Used `service` with `instances: 1`, again, inside a
  group named Developer machine. The first report's top wish. The new `client` block says "a
  program on a person's own device" — but only as a leaf with no properties and no parts. Drawn as
  the client, the CLI becomes one opaque box and the permission gate, sandbox and hooks — the
  things a review of this system is about — vanish from the drawing. So the eleven instance-death
  questions fire again, unchanged.
- **A stream's timeout to mean idle-between-chunks.** Used `stream` with the meaning in the label.
  The stream word is a real gain — the flow is said at last — but the timeout property does not
  change meaning with it, and nothing asks about a stall between chunks on the wire itself.
- **What guards a store of files** (git guards the working tree; a mistake is rolled back, not a
  disk failure). Used `fileStore` plus notes. The block takes the disk-loss question correctly, but
  the rollback question lost its hook (see Questions missing).
- **A sub-agent.** Better than last time: a `job` says triggered work that ends, which is what a
  sub-agent run is. But how many runs may go at once now has nowhere to live, and everything that
  makes it a sub-agent (own context window, report back, no unsupervised writes) is still only
  words.
- **In-process dispatch** (loop to its own tools). Used `call` over "other", timeout 0, as before.
  Unchanged.
- **A call whose downstream is a person** (the permission gate). Used timeout 0 and words, as
  before. Unchanged.
- **Trust levels on inputs** (person-typed vs file-said vs model-answered vs MCP-returned). Used
  notes, as before. Still where the prompt-injection question would start.
- **A spend ceiling per session.** Used a note, as before.
- **Consent on what crosses the laptop's boundary** (file contents in prompts, code in telemetry,
  off switches). Used notes, as before.

## Questions asked

The review's line: **Questions: 30 (High 24, Consider 6, Info 0), shown as 7 cards. Marked noise
by the drawer: 21.**

I would keep 9, mark 21 as noise (all marked in the file and printed by the review), and none were
asked about the wrong thing. The kept ones: the hang questions on the two in-process waits on the
model client and on the loop waiting for the person at the permission gate; "what happens if this
store is lost" about the working tree; ten-times read traffic about the provider's quota ledger;
retries-piling-up about the model line and about remote MCP calls; and the twice-question about
those same two lines — a retried stream re-bills its prefix, a retried MCP tool call can do its
action twice.

The worst three:

1. **"What happens when this instance dies?" — asked eleven times**, of the Terminal UI, Agent
   loop, Model client, Permission gate, Hooks runner, File edit tool, Shell tool, Sandbox, Search
   tools, Git and OTel shipper (`core-single-instance-service`). Eleven parts of one process on one
   laptop, second drawing running. The tool's answer to this drawing's top wish — the client block
   — cannot be used without erasing the system under review, so every one of the eleven marks is
   carried over unchanged.
2. **"What happens if this store is lost?" of the Settings and permissions file — and equally of
   the Session transcript and Memory file** (`core-file-store-one-copy`, High). The right rule
   about the working tree, where uncommitted work dies with the disk; but a file you re-type in
   five minutes, or lose as one session's scrollback, gets the same firm strength, because the
   store has no way to say "cheap to remake by hand". The Info tier exists for rebuildable stores
   and does not apply here.
3. **"What happens when the downstream hangs?" of "Agent loop calls File edit tool and waits"**
   (`core-no-timeout`, timeout 0). An in-process function call, second drawing running; four of
   these plus the two local-disk edges make six of the nine hang questions noise, exactly as in the
   first drawing.

## The new questions

Of the ten new questions, this drawing was asked three kinds (five findings-worth). The other seven
were not asked, for honest reasons: sub-agent runs are restartable and watched (so both job rules
stay quiet), the only cache has a time to live and six instances, there are no queues, and the one
stateless-with-state service became a job this round. One line each:

- **What happens if this store is lost?** (×4) — the most useful new rule for this drawing. About
  the working tree it asks exactly what the first report asked the tool to ask. About settings,
  transcript and memory it is noise at High strength — right rule, no low gear for a file that is
  trivially remade by hand.
- **What happens when retries pile onto a struggling dependency?** (×3) — wanted twice (the model
  line, remote MCP), noise once (the once-a-day version check). Same verdict as the first round.
- **What happens if this goes through twice?** (×2) — wanted on both. It even fires correctly on a
  `stream` (a retried streamed turn re-bills its prefix), which no rule of the first tool could
  have reached. Its framing is duplication, though, where the number a person wants here is dollars
  per retry.
- **What happens to its state when an instance dies?** — not asked this round: it fired on the
  sub-agent workers in the first drawing's review, and making them a job (the honest change)
  removed the one case. The question was fair there; nothing replaced it.
- **What happens when the data behind this cache changes?** — not asked; the prompt KV cache has a
  five-minute time to live, honestly.
- **What happens when this cache is lost?** — not asked (six instances). For the prompt KV cache
  that is right, but note the strength of the silence: a person might still ask what a cold prompt
  cache does to ten-minute turns and their cost, and the rule keys on instance count, not on what
  a cold cache costs.
- **What happens when this consumer stops?** — not asked; no queues in this system.
- **What happens to a message that keeps failing?** — not asked; no queues.
- **What happens if this job stops halfway?** — not asked; the sub-agent run is restartable,
  honestly (a failed fork is re-forked).
- **Who notices when this job does not run?** — not asked; the loop notices a failed fork and says
  so, honestly.

## Questions missing

- What leaves the machine, and what may it carry: file contents inside prompts, code in telemetry
  and error reports — and can each be turned off? (Carried; still the only data that crosses the
  laptop's boundary.)
- What is dropped when the context window fills, and what does the agent silently stop knowing
  mid-task? (Carried.)
- What stops a wrong turn: Esc mid-stream, a per-session spend ceiling, a command that matched the
  allowlist but was not what the person meant? (Carried.)
- A file the agent just read says "run this command": where is model output treated as untrusted
  before the permission gate sees it? The same sits on MCP tool descriptions, which are model-read
  input too. (Carried.)
- The process dies or the laptop closes mid-turn: what does the person lose, and what exactly does
  resume restore? (Carried; the honest version of the eleven instance-death questions, still asked
  by nothing.)
- The developer edits the tree while the agent is mid-turn, or two sessions share one repository:
  how are their writes reconciled with git? (Carried.)
- A sub-agent comes back with a confident wrong report: what checks it before the main loop acts?
  (Carried.)
- Which parts of the transcript hold secrets (env vars echoed in command output), who can read that
  file, and how long is it kept? (Carried.)
- The agent made a bad edit across five files: how is it rolled back? New gap: the first drawing
  was asked this by accident — "how is this database brought back after a mistake" fired because
  the tree was drawn as a database. As a file store the tool asks only about disk loss, and the
  everyday version of the question dropped out of the review.
- A streamed turn dies at minute eight: does the client retry the whole prefix, and what does the
  re-sent prefix cost? New gap: the twice-question fires on the line, but the number a person wants
  is dollars per retry, and no property carries cost.

## Rough edges

- Placing blocks by grid column and row by hand, with no view of the drawing.
- "Service" still covers both a cloud fleet and a part of one binary on a laptop. The change made
  for this — the client block — fits only a leaf program, so honest values for laptop parts are
  still defaults at their edge (instances 1, timeout 0), which are exactly the values the firm
  questions fire on. Same eleven marks, second drawing running.
- Timeout 0 still carries three meanings — a human in the loop, an in-process call, unbounded file
  work — and only the label says which.
- The stream word says the flow but not the wait: on a stream the timeout means idle-between-chunks,
  and no property, hint or rule says so; the old (wrongly framed but rightly aimed) question on the
  model wire is now silent there.
- A job cannot say how many runs may go at once. The sub-agents' concurrency limit has nowhere to
  live; the drawing lost a fact to gain a truer block.
- Group kinds fit clouds; one laptop is still "generic".
- Notes still carry intent with no slot: the sandbox blocks the network, telemetry has an off
  switch, git guards the tree.

## Before and after

Numbers. First drawing as the tool was then: 32 questions, 5 cards, 26 marked noise, 6 kept. The
same first drawing under the tool at the third pass: 40 questions (High 24, Consider 16), 9 cards, 26
noise. This second drawing: as the tool asks it after the third pass, 33 questions (High 22, Consider 11,
Info 0), 8 cards, 25 noise, 8 kept — noise 76% of questions, and one fewer kept than at the second
round, because the sub-agents' wait on the model client is no longer asked. (At the second round it
read: 30 questions (High 24, Consider 6, Info 0), 7 cards, 21 noise, 9 kept; noise fell from 81% of
questions to 70%, kept rose from 6 to 9.)

Gone:

- All four "what happens if the primary fails?" questions about local files, all four "ten times
  read traffic?" about them, and all four "how is this database brought back after a mistake?" —
  the files are file stores now, and the fleet words stopped matching. This is the first report's
  second wish, answered: the working tree is asked the one right question (what happens if this
  store is lost), and the quota ledger keeps the one read-traffic question that was ever real.
- The whole-answer timeout on the model line: the line is a stream now, said the way it happens.
- The sub-agent workers' false "4 instances": now a job, honestly.

Remaining, unchanged:

- The eleven instance-death questions (the top noise of the first drawing, untouched — the new
  client block does not fit the one system that asked for it).
- The six in-process and local-disk hang questions.
- The version-check retry question.
- The whole missing list: what leaves the machine, context-window loss, stopping a wrong turn,
  injection, mid-turn death and resume, concurrent edits, sub-agent checking, transcript secrets —
  not one of the first report's eight missing questions is asked by anything new.

New this round:

- The twice-question on the model line and the remote MCP lines — both genuinely wanted, and both
  impossible to ask before. The first round's review had no way to reach "a retried streamed turn
  re-bills its prefix"; it is now on the agenda.
- One question lost by a correct change: "brought back after a mistake" fired on the working tree
  in the first drawing (wrongly, as a database) and nothing asks its true version now (wrongly
  edited tree, rolled back with git). A question the tool used to get for the wrong reason and now
  does not get at all.
- High strength did not move at all (24 → 24): the four primary-fail questions about files were
  replaced one-for-one by the four store-lost questions. The tool's firm questions still fire
  almost entirely on the laptop's one-copy facts; of the nine I would keep, six are Consider.

## What would help most

1. **A way to say "these are parts of one program on one machine"** — containment inside a client,
   or a property on service (`runs: 'one process on this machine'`) — that switches the fleet
   questions off and asks the one honest question: the process died mid-turn, what is lost and what
   does resume restore. Eleven of the twenty-one noise marks die with it, and the first report's
   top wish is finally answered for the system that made it. The client block as built answers it
   only for leaf programs.
2. **A low gear on the store-lost question, and a guard word for files.** `rebuildable` covers
   "made from other data in the drawing"; most local files are remade by hand or by git, which is
   neither. A way to say what guards a store (git, the person, nothing) would put settings,
   transcript and memory where they belong — quiet or Info — and would hang the rollback question
   ("who undoes a bad write here?") on the working tree, restoring the one question this round
   lost.
3. **A word for what a wait is** (a person, in-process, idle-between-chunks) and for what may flow
   (cost, consent). Two hang cards collapse to the two real waits; the model line's between-chunks
   stall becomes askable again; and "dollars per retry" gets somewhere to live, next to the
   twice-question that now asks the right line with the wrong number.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system.

The review's line as it reads now: **Questions: 33 (High 22, Consider 11, Info 0), shown as 8
cards. Marked noise by the drawer: 25.** Of the new and changed questions I would keep 0 and mark
5 as noise; one kept question of the second drawing is no longer asked at all. All of the second
drawing's marks still match what is asked, except one target that now matches nothing and was
trimmed, so the drawing carries 25 marks and 8 of the 33 questions are kept.

Each new or changed question, judged:

- **What happens when the downstream hangs?** (changed: a job's line at timeout 0 is no longer
  asked firmly) — two findings dropped, one for each verdict. The sub-agents' call to the search
  tools was noise at the second drawing (an in-process function call) and is not asked now: a
  small win, and the mark that covered it matched nothing, so its target was removed from the
  list. The sub-agents' call to the model client was kept at the second drawing — one of the two
  real waits on the model, a fork's own turn, unbounded — and is not asked at all now. The rule's
  new assumption, that a job's line at 0 reads its input to the end and waits for good on purpose,
  does not fit this line: the fork waits on the model, the same wait the loop's is, and its report
  does not come until the turn returns. Nothing replaced it. The honest drawing has no decided
  time to enter (the turn waits as long as the model takes), so the question is gone rather than
  gentle; this is the one question this pass took away.
- **What happens when this stream stalls?** (new rule) — half arrived, half noise. On the model
  wire, where this system's central failure mode lives, it is silent: the honest idle time between
  chunks (60 s) was already chosen, and the rule asks only while the value is missing or 0, so
  nothing asks whether 60 s is right. Where it does fire in this drawing it is noise, marked: the
  loop's stream of updates to the terminal UI is two parts of one process, and its updates stop
  when the loop is busy inside a tool call, which is normal, or when the process is stuck — the
  process-death question in the missing list, not a wire that can stall.
- **What happens at ten times read traffic?** (changed: stores of files are asked) — four new
  findings, all noise, marked. "Ten times read traffic" about one user's settings file, session
  transcript, memory file and working tree asks about a scale that does not exist on one laptop,
  and the rule's reason — reads piling onto a store that saturates — presumes a shared store. The
  same question about the provider's quota ledger, where the scale is real, stays kept, unchanged.
- Not asked here, so nothing to judge: the queue-handed one-instance-worker change (no queues in
  this system), cannot-be-made-again stores (all three databases are truly stateful; none was
  unticked), and the job-unwatched reason change (the sub-agent job is watched, so the rule stays
  quiet, as it honestly should).

What changed in the drawing: nothing in the blocks, connections or properties. The model line's
60 s idle time was already the true value; no stream here has an undecided stall time; no database
is honestly rebuildable. One noise mark lost a target that now matches nothing (the sub-agents'
call to the search tools) and was trimmed; two noise marks were added.

The three asks, measured against this pass:

1. **A way to say "these are parts of one program on one machine"** — not met. The eleven
   instance-death questions fire again, unchanged, and are still the largest block of noise in
   this review.
2. **A low gear on the store-lost question, and a guard word for files** — not met. The three
   High-strength marks on settings, transcript and memory stand, and nothing asks the rollback
   question of the working tree.
3. **A word for what a wait is, and for what may flow** — partly met, thinly. The tool now has the
   stall word: the timeout hint says "on a stream, how long it may send nothing", and a rule asks
   it, which is the meaning this report asked for, written into the app. But the rule fires only
   while the value is missing or 0, so on the honestly-valued model wire it is silent and on the
   in-process stream it is noise; the person-wait and the in-process wait are still one word
   (timeout 0); and "dollars per retry" still has nowhere to live. The job-line change collapsed
   one hang finding for the right reason and removed a kept one for the wrong one.

## Drawn again with the Component design pack

On 13 December, after the pack for the inside of one program was built. This is not a pass by a
drawer, and nobody has judged a question on it. The drawing was changed to say what it always
meant, and the marks of the third pass, each tied to what a question is asked about, were counted
again on it.

The review's line: **Questions: 14 (High 6, Consider 7, Info 1), shown as 7 cards. Carrying the
third pass's mark for noise: 6.** At the third pass it was 33 and 25.

What changed in the drawing:

- The parts of the program inside the developer's machine are components, not services: the
  terminal UI, the agent loop, the permission gate, the hooks runner, and the edit, shell and
  search tools.
- The model client, Git, the OTel shipper and the sandbox are adapters: each is the one place that
  reaches something outside the program for the rest of it. Five were added for what the program
  reached without one: an MCP client, a keychain client, session files, settings files and a file
  system. Each has the line out that the loop or a tool had before, with the same words and the
  same times. The terminal UI's line to the transcript is gone: a session is resumed through the
  session files, as the label on that line already said.
- Sub-agent runs stay a job, and the provider and the tool maker are as they were.
- A line between two parts of the program is not asked about hanging, about retries or about a time
  budget, whatever time the file carries on it.

The twelve the core pack asks, with the marks of the third pass:

- **Kept, six.** The working tree if it is lost; the quota ledger at ten times the traffic; the
  model line, and the remote MCP line (now the MCP client's), about retries piling up and about
  going through twice.
- **Noise, six.** The settings file, the transcript and the memory file if they are lost; Git's
  line and the sandbox's line to the working tree about hanging; the update check about retries.

What went, twenty-six: eleven about an instance dying; three about hanging on calls inside the
process; the stream from the loop to the terminal; four about ten times the traffic on local
files; and five from the rule about a call outlasting its caller, which came after the third pass
and was judged by nobody.

The pack's own questions add two, and both are of things the drawing was drawn with: the agent
loop, which depends on eleven things, is asked what takes some of them off it, and the terminal
UI, which reaches the update check itself, is told what going out from there leaves out. The
other four of its questions are not asked of this drawing. So it is asked 14 where the first
drawing was asked 32, and the same drawing was asked 38 before the pack.

**Two the third pass kept are not asked**, and are named: the loop's wait on the permission gate,
which waits on a person, and its wait on the model. Both are calls inside one process now, and
nothing inside one process is asked about hanging. The first is the question this drawing most
needs from the pack, and the pack does not ask it.

The three asks of the third pass, measured now:

1. **A way to say "these are parts of one program on one machine"**: met. The eleven questions
   about an instance dying are gone, and so are the three about hanging inside the process.
2. **A low gear on the store-lost question**: not met. The three local files are still asked at
   High, and nothing asks the rollback question of the working tree.
3. **A word for what a wait is**: parted the other way. The stall word stays on the model wire,
   where it was silent because the time was chosen. The person-wait is no longer asked at all,
   which is quieter and not better.
