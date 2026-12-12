# Bank nightly batch

*Drawn by an agent from the command line, at the builder's request, and judged by the agent that drew it. It is drawn from what is public about such systems, simplified and guessed where nothing is public: it is not the company's real design. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the drawings were made and what they showed together.*

![Bank nightly batch](images/bank-nightly-batch.svg)

The picture is the app's own export of the drawing, with its key. Open it to read it at its full size.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| First, with the app as it was | 29 | 41 | 10 | 3 | 10 |
| Second, with the app after its first changes | 29 | 41 | 11 | 6 | 7 |
| Second, at the third pass | 29 | 41 | 8 (High 0, Consider 6, Info 2) | 5 | 4 |

## What was drawn

The same system as the first drawing, redrawn: a core banking system on a mainframe closes the books
and extracts the day's postings; files from other banks and the card scheme arrive over a managed
file transfer connection into a landing zone, some of them late, and each is copied and checked into
quarantine or onward before anything is done with it; a scheduler with two instances runs a fixed
order of jobs — posting (millions of rows), card settlement, interest, fees, direct debits,
statements, reconciliation — over a ledger, staging files and a reporting warehouse, with
close-of-day images kept so a bad run can be undone; breaks from reconciliation go to a queue that
investigations work; the regulator's return and management's morning pack must exist by six and
seven; alerting pages night operations when a step fails or a file is late.

29 blocks, 4 groups, 41 connections — the same shape as the first drawing. What changed is the
types: 10 of the 14 former services are jobs, 5 of the 8 former databases are file stores, and the
block types now carry what the labels used to carry (restartable, watched, copies, safe to repeat).

## What changed since the first drawing

- The landing zone, quarantine, close-of-day images, staging files and statements are `fileStore`
  blocks. Landing zone, quarantine and images: 2 copies, not made again. Staging and statements: 1
  working copy, made again (re-copied from the landing zone; statement job run again).
- The file check and the nine scheduled steps are `job` blocks, each saying starts again (rerun from
  where the job control records say it stopped) and watched (the scheduler tells alerting on a
  failed step or a late file). The first drawing's central wish — a step that can restart — is
  sayable at last.
- The jobs' instance numbers are gone with the service block; how many files a step works at once
  (four in the check, eight in posting) lives only in notes.
- `safe: true` on the scheduler's poll of the file transfer server (asking twice is one more ask).
  The transferred file is deliberately not marked safe: whether a retried transfer leaves a
  half-written first copy behind is a genuine open question in this design, and the review should
  ask it.
- Nothing in the night flows continuously and nobody uses a program on their own device here, so
  the stream line, UDP and the client block had nothing honest to describe.

## Blocks that were missing

Eight places where nothing came near what was meant (full list in the drawing's `wishes`). Two of
the first drawing's nine wishes are answered — the store of files, and the restartable step — and
are gone from this list:

1. **A deadline on work.** The return by six, the pack by seven, the run done before opening. Still
   labels and notes; `timeout` is the only time a connection can carry, and it means something else.
2. **An order on jobs.** Posting before interest, nothing before its file has passed the check, what
   may run in parallel. Ten identical lines from the scheduler; the dependency graph, the heart of a
   batch design, is in no place at all.
3. **How far back a rerun can go, and what it must undo first.** A store of images and words. The
   jobs now say they start again, but nothing carries what a restart must undo first.
4. **A late file.** A feed expected at 23:00 that arrives at 4am, and what the run does while it
   waits. Still a note and words on a line.
5. **The scheduler as a first-class thing.** Cut-offs per feed, the order, the calendar that knows a
   holiday is not a business day. Still a stateful service, asked about instance death and kept
   state.
6. **Duration.** Four hours on a normal night; nothing carries how long a step or the run takes, so
   nothing can ask whether the night still fits in the window.
7. **Retention.** How long landing files, statements, quarantine and images are kept, which in a
   bank is a requirement. Still sayable nowhere at all.
8. **How many files a job works at once.** New since the first drawing: the job block has two
   booleans and no count. The first drawing's instance numbers read oddly as server counts, but they
   were at least visible; their replacement is not sayable anywhere the review reads.

## Questions asked

The review asked **11 questions** (High 3, Consider 6, Info 2), shown as 6 cards; **7 marked as
noise**. I would keep **4**, mark **7** as noise, and all 7 noise marks are questions asked for the
wrong reason. Worst three:

1. **"What happens when the downstream hangs?"** (High) — of *"Posting job reads from Staging files
   by file"* (`core-no-timeout`, timeout 0 on purpose; equally of the card settlement job's read and
   the statement job's full scan of the ledger). A nightly step reading its own input to the end is
   not a request waiting on a dependency; nothing piles up behind it because nothing else is
   waiting. The question worth asking is the step's deadline and who notices it slip. All three High
   questions in the review are this one, misfired.
2. **"What happens at ten times read traffic?"** — of the *Job control records* and the *Ledger*
   (`core-db-no-cache`). The scheduler is the only reader of the control records and the only
   non-batch reader of the ledger; ten times read traffic cannot happen to a run that reads what it
   reads, once, and no cache belongs in a posting run. The real scaling question is the clock: does
   the run still finish by six when the bank grows.
3. **"What happens when retries pile onto a struggling dependency?"** — of *"File transfer server
   writes to Landing zone by file"* (`core-retry-without-breaker`; equally of the scheduler's poll).
   A transfer is retried one file at a time and a schedule polls once a minute; retries cannot pile
   up as load in either. The question worth asking about the transfer — is the half-written first
   copy cleaned up — is asked next door, by the goes-through-twice question.

The 4 I kept are: "What happens if this goes through twice?" on the transferred file (the first
bank question in two rounds that a reviewer would actually want); the state question on the Job
scheduler (a pair where one holds the night's plan is a real conversation); and the two Info
questions on the single-copy staging files and statements (right strength: losing them costs the
night time, not the data).

## The new questions

Ten questions are new since the first drawing. Three of them were asked of this drawing (one of
them twice); the other seven did not fire, because honest values answer them. One line each:

1. **What happens to its state when an instance dies?** (Job scheduler) — wanted. The honest
   question about a scheduler pair where one holds the night's order and cut-offs.
2. **How is this database brought back after a mistake?** — not asked: all three databases declare
   backups. Had one not, the question would be the right one for a ledger.
3. **What happens if this store is lost?** (Staging files, Statements, both Info) — wanted, twice.
   The right question at the right strength for single working copies that can be made again: losing
   them costs the night's time, and the card says exactly that.
4. **What happens when the data behind this cache changes?** — not asked: no cache exists here, and
   none belongs.
5. **What happens when this cache is lost?** — not asked, for the same reason.
6. **What happens when this consumer stops?** — not asked: the breaks queue has four consumers. But
   consumer count is the wrong axis for this queue anyway; the questions a reviewer wants are the
   break threshold and who works the queue in the morning.
7. **What happens to a message that keeps failing?** — not asked: the queue declares a dead-letter,
   which silences everything else about it, including who looks there.
8. **What happens if this job stops halfway?** — not asked: all ten jobs say they start again. The
   checkbox answers the tool's question and closes the real one: nothing asks what a restart must
   undo, or whether a rerun of the direct debits job would submit a payment twice.
9. **Who notices when this job does not run?** — not asked: all ten say watched, and here the
   drawing genuinely has alerting. Still nothing asks who, or how fast.
10. **What happens if this goes through twice?** (the transferred card file) — wanted, and the
    round's star: it asks the exact question the first report said was missing (is the first partial
    copy cleaned up, or does the check stage see the file twice?). Where the drawer honestly does
    not know, the question arrives; where the connection is a poll, saying safe silences it rightly.

## Questions missing

What a reviewer would ask that nothing asked (full list in the drawing's `missing`):

1. The posting job stops at two in the morning: the drawing now says the step restarts and is
   watched, but nothing asks what a restart must undo first, or how late is too late for six
   o'clock.
2. What is the order the jobs must run in, and what may run in parallel? Still nowhere to draw the
   dependency graph.
3. How far back can a rerun go, and what does undoing cost?
4. The card scheme's file has not arrived by its cut-off: wait, run without cards, or fail, and who
   decides at 2am?
5. Reconciliation breaks: how many are normal, what threshold stops the run, who works the queue in
   the morning.
6. The direct debits job says it starts again: what makes a rerun not submit a payment twice? The
   checkbox says restartable; nothing asks what "does nothing twice" means for a payment that has
   already left the bank.
7. Retention: how long files, statements, quarantine and images are kept.
8. Does the regulator's return carry a control total that reconciles to the ledger it was built
   from?
9. The run takes four hours on a normal night: what happens on the night it takes seven?
10. The mainframe team changes the extract's record layout once a year: what does the batch do on
    that night?

## Rough edges

- Ten jobs hang off the scheduler as identical "sends" lines; the order between the jobs, which is
  the design, is invisible on the canvas. Unchanged from the first drawing.
- The job's two booleans carry the night's most important claims — a rerun is safe, someone is
  woken — as checkboxes, and nothing behind them is sayable or asked. A rerun that double-submits
  payments coexists happily with "starts again".
- A job cannot say how many files it works at once; the first drawing's instance numbers were the
  wrong shape (server counts for a run), and what replaced them is silence.
- A person (night operations) still needs a service (the investigations console) to work a queue of
  breaks, because a user block cannot take from a queue.
- Of the group kinds offered (zone, project, network, team), none means "a step of the run" or
  "owned by the operations desk".

## Before and after

First drawing, as reviewed then: **10 questions** (3 High, 7 Consider), **3 cards**, **10 marked
noise, 0 kept** — every question the tool then knew misfired against a batch system. The same first
drawing re-reviewed by the tool at the third pass: **13 questions** (High 3, Consider 10), **5 cards**,
the same 10 old misfires plus two goes-through-twice questions and the scheduler state question.
This second drawing: **11 questions** (High 3, Consider 6, Info 2), **6 cards, 7 marked noise, 4
kept**. (After the tool changed again, as the drawing stands now: **8 questions — High 0, Consider
6, Info 2 — 5 cards, 4 marked noise, 4 kept**; see the last section.)

Stumbles gone:

- Five "ten times read traffic" findings became two. Three file stores left the database questions
  entirely, and the warehouse went silent because its only readers are jobs — the rule counting
  services only is, for once, the right reading for a batch system.
- No "primary fails over" question hangs over a landing zone or close-of-day images any more; the
  file store block took the first report's oldest wish and emptied it of wrong questions.
- The restartability wish is sayable: ten steps each declare that they start again and are watched,
  which the first drawing could not say in any place the review read.
- The partial-copy question the first report asked for is now asked, by the goes-through-twice
  rule, about the one connection where it is genuinely open.

Stumbles remaining (all re-marked noise, same reasons as the first report):

- The three High questions are still the misfired hang question on batch reads that run to the end
  on purpose — the review's entire top-severity layer is wrong for this system.
- Ten times read traffic on the ledger and job control records; the retry-storm premise on the
  transfer and the poll.
- Deadline, order, duration, retention and the late file are still unsayable, so the questions a
  bank reviewer would actually open the meeting with are still all under `missing`.

New since the change:

- The job questions are silenced by honest checkboxes and nothing replaces them: "starts again"
  answers "what if it stops halfway?" and closes "what must a restart undo?" — the direct-debits
  double-payment risk sits behind a true boolean, unasked.
- The job questions' silence is one checkbox away from noise: a drawer who leaves the defaults gets
  both questions asked of every job; a drawer who knows gets none. Neither drawing is asked the
  question in between.
- Job parallelism became unsayable (the count the first drawing carried badly is now carried not at
  all), and the two Info store questions arrive at exactly the right strength.

## What would help most

1. **A deadline or duration on work, with a question built on it.** "What happens when this is still
   running at its deadline?" would replace all three misfired High questions with the one sentence
   that governs the whole night, and would finally make six o'clock sayable.
2. **An ordering idea: "this only after that."** Per job or per stage, with the cut-off per feed
   beside it. It is the heart of a batch design, and with it the restart-and-undo question could be
   asked where it matters (posting before interest, nothing before its file passes the check).
3. **Follow-up questions behind the checkboxes.** When a job says starts again, ask what a restart
   must undo and whether a rerun can do nothing twice; when it says watched, ask who and how fast.
   The honest answers should open the deeper question, not close the conversation — and a count of
   files-at-once on a job would bring back the number the service block used to carry badly.

## After the tool changed again

This pass was judged by a different agent than the one that drew the system.

The review line as it reads now: **8 questions** (High 0, Consider 6, Info 2), shown as **5 cards**;
**4 marked as noise**, 4 kept, and no mark matches nothing.

The new and changed questions, one line each:

- **What happens when the downstream hangs?** (High) — no longer asked of a job's line whose timeout
  is 0. The three High questions — the posting and card-settlement jobs reading their staging files,
  the statement job scanning the ledger — are gone, and the gentle version does not replace them:
  the zeros on those lines are decisions, not omissions. **This is the change this report asked for
  above all others**: the review's entire High layer was this one misfire. The mark that held it
  (`core-no-timeout`, all targets) now matches nothing and is removed. The change is right — a
  nightly step reading its own input to the end is not a request waiting on a dependency — but it
  removes the wrong questions without asking the right one. What should stand in their place, "what
  happens when this step is still running at its deadline?", is asked by nothing. The High layer is
  now empty where it was wrong.
- The other four changes reach nothing in this drawing. There is no stream to stall. No
  one-instance worker is handed work by a queue. The ten-times question still reaches no file store
  here because its readers are jobs — which, as this report found, is for once the right reading for
  a batch system. And the made-again database change touches nothing: the three databases stand as
  the drawer set them, all backed up. The relabelled property would now let a drawer answer for the
  Reporting warehouse, whose note says it is rebuilt from the closed ledger every night; but with
  backups declared and two replicas the review would say nothing different either way, so the value
  was left as it was.
- The questions that did not change keep the drawer's marks unchanged: ten times read traffic on
  Job control records and Ledger (noise, twice), the retry-storm premise on the transfer and the
  poll (noise, twice). Kept unchanged: the scheduler's state question, the goes-through-twice
  question on the transferred file — still the star — and the two Info questions on the single-copy
  staging files and statements.

What changed in the drawing: nothing but the removal of the one mark that no longer matched
anything. No property was touched — no stream exists to carry a stall time, and no database here is
truthfully declared made-again under the new label in a way the review would read differently.

Whether the three asks are met:

1. **A deadline or duration on work, with a question built on it**: **not met.** The misfired High
   questions are gone, which is a removal and not the replacement; six o'clock and the four-hour
   night are still sayable nowhere.
2. **An ordering idea, "this only after that"**: **not met.** The ten jobs still hang off the
   scheduler as identical sends lines.
3. **Follow-up questions behind the checkboxes**: **not met.** "Starts again" still closes what a
   restart must undo — the direct-debits double-payment risk still sits behind a true boolean — and
   "watched" still closes who and how fast; a job still cannot say how many files it works at once.
   This pass made the tool quieter about jobs, not deeper.

What the tool still gets wrong here, in one sentence: it now says nothing at all about the ten jobs
that are the night — the two questions it knows are answered by checkboxes, the three it should ask
(deadline, order, undo) have nowhere to attach, and silence has replaced misfiring.
