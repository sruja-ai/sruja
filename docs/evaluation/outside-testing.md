# Testing by engineers who did not build the app

The drawings in [the evaluation](SUMMARY.md) were made by agents at the owner's request, from the
command line, and one by the owner. No one else has drawn with the app. This page is what is needed
to change that: a task of 30 minutes, a short form, and notes for whoever runs the sessions.

The plan is [E.3 of the evaluation's specification](../spec/08-evaluation.md). Where that asks for
two systems from a one-line brief, this asks for one system of the engineer's own, in thirty
minutes. What they need decides the order of what is built next.

A drawing stays in the tester's browser unless they send it out. Sharing is live on https://app.sruja.ai:
**Share**, **Publish** and **Save to Google Drive…** each send a copy. An anonymous link is encrypted,
but anyone with the full link can open it. The share service can read a team link. The tasks below
need none of these. Ask testers not to share during a session, and never to draw patient data,
secrets or anything else confidential.

## Who does what

- **The owner** finds the engineers, is there for each session, keeps the sheets, and does not
  teach: the owner built the app, with agents, and is not a neutral judge of it.
- **The engineers** draw or import one system each and fill in the form.
- **The agent**, working for the owner, prepares the material, this page among it, and summarises
  the sheets when they arrive.

For the narrower [two-minute sketch trial](first-review.md), use its separate prompt and
worksheet. Keep those observations separate from imports and the longer task below.

## Before a session

1. Send only the invitation below a few days ahead. Keep the timed script private. Ask for five to ten
   engineers in all. Ask each for a system they may draw: one that is public, or old, or with its
   names changed.
2. Ask for a laptop or a desktop computer with Chrome or Edge, and the window as large as it goes.
   Firefox and Safari have not been tried, and nor have phones and tablets.
3. Have the form and the observation sheet below open, the form for the engineer and the sheet for
   you. Plan for 40 minutes: 30 for the task and 10 for the form.
4. Read the three rules at the start, and keep to them:
   - "I will not help in the first part, even if you ask. Where you get stuck is what I need."
   - "Say out loud what you are looking for, before you look for it."
   - "There is no right drawing. I am testing the app, not you."

## The invitation

> Could you spare 40 minutes to try a tool I am building? Sruja is for drawing a software system as
> blocks and connections, and it raises the questions a design review would ask about the drawing.
> I want to know what is hard to use and what it gets wrong. You would draw a system you know well,
> and read what it asks about it. What you draw stays in your browser unless you choose to share it
> or save it to Google Drive, and nothing here asks you to. Please choose a system you may draw, or
> change its names, and leave out anything confidential. You can bring a small, sanitized Mermaid
> flowchart or draw from scratch. Please wait until our session to open Sruja.

## The task

Read or show the engineer only the quoted prompts, one step at a time. Keep the headings,
timing instructions and observation notes private.

**1. Find a risk in your own system. 5 minutes.**

> Open https://app.sruja.ai. Draw a small part of your system or import your own flowchart.
> Find a question the app raises that matters to you. Point to what it concerns and explain
> why it matters. If nothing seems useful, tell me.

Start timing when they open Sruja. Give no hints and do not announce the two-minute mark.
Keep timing past it until the first useful explanation, even if it comes later in the session.
A sample diagram or a warning read aloud without an explanation does not count.

**2. Expand the drawing. 8 minutes.**

> A design review of the system is next week. Build up the picture you would put on the wall.
> Ten to twenty blocks is plenty. Say what you are looking for before you look for it.

**3. Walk someone through one request. 7 minutes.**

> Show the picture to the review the way you would stand at the wall: one request or one job, from
> where it starts to where it ends, one step at a time.

The name of the feature is not said: whether "Flows", "Record a scenario" and the play button are
found is part of what is being found out.

**4. Read the review. 8 minutes.**

> Read every question the app asks about your drawing. For each one, decide whether a reviewer at
> your review would ask it. Mark it in the form as you go, in its own words.

**5. Hand over the counts. 2 minutes.**

> At the foot of **Review**, open **What the review has asked, counted**. Press **Download the counts
> as a JSON file**, and send the file to me however you send files. The counts were made in your browser
> and sent nowhere else; the file is the only copy. Download before you reload or close the tab: how
> many questions a change settled is counted while the page is open, and a reload starts it again.

## The form

For the engineer to fill in. A line or two for each is enough.

1. **Your role.** What you work on, and for how long. No name is needed.
2. **The system you drew**, in a sentence, and how many blocks it has.
3. **Minutes until the drawing was worth showing.**
4. **Which questions were useful?** Up to five, in the words the app uses.
5. **Which were noise?** Up to five, with a few words on why.
6. **What did the review not ask** that a reviewer at your review would have?
7. **What could you not draw?** A block, a connection, something on a block, or a shape the diagram
   could not take.
8. **Where did you get stuck?** What you were looking for, where you looked, and what you expected.
9. **The walk-through.** Did it say what you wanted to say? What was missing?
10. **Did the review give you a useful insight?** Yes or no. If yes, what did you learn?
11. **Would you show this to your team? What would you change first?**

## The observation sheet

For whoever is there. Jot the time beside each line.

- The browser, window size, opening time and whether they drew or imported.
- Seconds from opening to the first finding they explained on their own system. Record whether
  it took at most 120 seconds. Mark an observed session with no explanation as a miss. Mark
  missing timing data as unknown.
- Did they reach the review and assess its questions without help by the end of step 4?
  Record yes or no separately from whether they found anything useful (form question 10).
- The time of the first block, and of a drawing worth showing.
- Each time they looked for something: what, where they looked, what they expected, how long, and
  whether they asked for help.
- Each click that surprised them, and each thing undone at once.
- The words they used for things, where the app says another: "box" for block, "arrow" for
  connection.
- What they never used: the search, "Likely next", groups, layers, the keyboard.

## What the counts say

Each tester's file holds, for every diagram they kept: how many questions were asked, how many were
put aside, and how many a change settled. What measures noise is the share that was put aside
against what was asked; what a change settled says whether the review was answered with the drawing
or only read. Two things to know when reading them:

- The counts are made in the tester's browser as they draw, so a session started before this page
  was put out counts from when the page was opened, and a tester who drew in two browsers keeps two
  files.
- A diagram replaced whole — an example opened in its place, a file read over it — counts its old
  questions as settled by a change. What was put aside against what was asked is not touched by
  that, which is why the noise share is read from those two.

## One week later

At the end of the session, ask permission for one follow-up. After seven full days the owner
asks consenting testers, "Did you use Sruja again in the seven days after our session?"
Record yes, no or unknown. Exclude pending follow-ups, declined contact and missing answers
from the return rate and report their counts separately.

## After the sessions

- For the [first review targets](../../CLAUDE.md#what-to-validate-next), report counts and
  denominators for explanations within two minutes, unaided reviews, useful insights and
  seven-day returns. List unknowns separately. Keep individual timings and answers private.

- Remove identifying details before giving notes to the agent. They are not put in this repository as they are: what a
  tester drew of a company's system is not public. The summary is, with anything a tester would not
  want public left out.
- Only anonymized totals and themes go into [the evaluation](SUMMARY.md): for each question, how many called it noise;
  the stumbles in order of how many met them; what could not be drawn; and what was wanted and was
  not there.
- A question marked noise by two or more testers is a candidate for a change, as in the evaluation.
  The change is measured against the twenty drawings before it is made.
- In private notes, put the counts beside each tester’s row: what was asked, what was put aside, what a
  change settled. The share put aside is what the app is measured on; the form's own five questions
  of noise say what to read first.
- What is built next is put in order again by what the testers needed.

## When the sheets are in

Copy this table into private notes. Fill in one row per tester there.

| Tester | Role | Blocks | Minutes to show | Questions read | Useful | Noise | Stuck on | Could not draw | Would show the team |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |
| 4 | | | | | | | | | |
| 5 | | | | | | | | | |

## System navigation task (spec 19)

On a system of at least three levels the tester has never seen, 15 minutes in all (done when four of five testers answer all five, unaided, inside the time; record the time to each answer and every wrong turn). The material is the payments platform the app ships for exactly this: open `?example=payments-platform` and leave it in front of the tester — a file of four diagrams, from the system in its surroundings down into the card network adapter, whose payment service says who owns it and where its runbook is, and whose diagrams were checked on four different days:

For the orders example:

1. Which store does checkout write to?
2. Who owns the payment service, and where is its runbook?
3. Follow an order from the user's tap to the confirmation email. Which steps do not wait for an answer?
4. Which diagram has not been checked for the longest?
5. Starting from the top, reach the database behind payments, then come back to the top, using only what is on screen.

### On the Samvit platform (Tanuh's internal pilot)

The first real round runs on Tanuh's own oral-screening platform, mapped three levels deep and kept as a private team link (it is not in this repository). Each question tests the same skill as the one above it in the orders set:

1. When a screening reaches the high-risk service, which store is the case written to first?
2. Which team owns the high-risk scorer, and where is its runbook?
3. Follow one oral screening from the health worker's phone to its high-risk score. Which steps do not wait for an answer?
4. Which diagram has not been checked for the longest?
5. Starting from the top, reach the part of the phone app that runs the AI model, then come back to the top, using only what is on screen.

The answers are kept beside the map, not here. Testers come from inside Tanuh but outside the Samvit team, so knowing the system cannot stand in for finding the way. The person running the round records the time to each answer and every wrong turn in the table below, one row per tester.

| Tester | Q1 | Q2 | Q3 | Q4 | Q5 | Wrong turns | Unaided? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |

## Watching (spec 20)

Measured on the same pilot, from the first publish of a team link:

- **Team links published more than once.** If owners never publish an update, watching has nothing to say.
- **Watchers per team link**, beyond the owner.
- **Notices opened:** links followed from a chat post or the Watching list, against notices sent.
- **Unsubscribes, and chat channels switched off.** More than one in ten means the notices are noise.

After two weeks, ask each pilot team: did anyone learn of a change to a system they depend on from Sruja, before it surprised them?
