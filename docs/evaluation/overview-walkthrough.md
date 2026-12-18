# The overview, walked by a newcomer

The overview (roadmap #204) claims that someone who has never seen the system can say what it
does, who uses it and what it depends on, then follow a real journey to the part responsible and
its owner — without choosing a job title or learning the diagram's own words first. The automated
checks (`npm run smoke:overview`) hold the mechanics: that the sheet opens, walks and closes
without breaking anything. What they cannot hold is whether a person actually finds their answer.
That is what this walkthrough asks, of five people reading as five audiences.

This page is the script to run a session with, and the blank record of the sessions held so far:
**none have been held yet.** Every result below is pending until a real participant has walked it
and their notes are written here. Nothing on this page is a simulated or imagined result.

## Running a session

You need one person and one machine with a recent build (`npm run build`, then serve `dist/`, or
`npm run dev`). Ask them to think aloud; write down what they say without helping. Help only when
they ask for it, and write down that you did. Twenty minutes is enough.

Start each task from a fresh browser profile, opening exactly the address given. Do not explain
the interface before the first task.

## The tasks, and what an answer looks like

### 1 · Executive — `?example=payments-platform&d=pay-components&b=chargeApi`

"Tell me what this system is for, who uses it, and one thing outside itself it depends on. You may
not open anything except the button called System overview."

An answer is: a purpose in their own words (if the purpose is not written, they should say it is
not written — that is an answer, not a failure), Shopper as a user, and one outside system from
the map.

Write down: what they said the system was for; whether they found the purpose or said it was
missing; the dependency they named; whether anything on the first screen confused them.

### 2 · Product — same address

"Someone taps Buy now on a shop's website. Follow what happens until the shopper gets their
email, and tell me the steps it takes."

An answer is: opening the journey from **How it works**, and naming the path to the email — the
queue at the end is the point most people miss, so note whether they see it.

Write down: how they got to the journey; the steps they could name; whether the step count and
the ending matched what they then saw in the Flows tab; anything they expected the map to tell
them and it did not.

### 3 · Architect — same address

"Start from the part of the system on screen. Take me up to the whole system, then back down to
the same part, one level at a time."

An answer is: the overview's diagram folds (or the breadcrumbs) used to reach level 1, then back
through containers to the parts, ending at Charge API selected.

Write down: which way they went (sheet or breadcrumbs); whether Back behaved as they expected;
whether the level names meant anything to them.

### 4 · Developer — `?example=payments-platform`

"A payment has been charged twice. Find the part of the system most likely responsible and show
me exactly which connection carries the charge."

An answer is: reaching the containers, into the payment service, to Charge API or its neighbours,
with a named connection and what it carries.

Write down: the route they took; whether the map, the diagrams folds or the canvas served them;
the connection they named; whether anything claimed more than the drawing could know.

### 5 · SRE — `?example=hospital-appointments`

"This system has no overview written for it. Tell me who owns what here, what deserves a look
before an incident, and where you would verify one of those things."

An answer is: the ownership fold (most parts have no owner recorded — saying so is an answer), a
question from **Who owns it, and what deserves a look** with its severity, and a runbook or doc
link opened, or the honest absence of one.

Write down: whether they found an owner or said none was recorded; the question they picked and
whether its reason made sense; whether the link they followed was the right one; whether they
mistook anything for a health report or an incident record.

## The record

| # | Audience | Date | Time to first correct answer | Where they hesitated | What they misunderstood | Help needed | Notes |
|---|----------|------|------------------------------|----------------------|-------------------------|-------------|-------|
| 1 | Executive | _pending_ | | | | | |
| 2 | Product | _pending_ | | | | | |
| 3 | Architect | _pending_ | | | | | |
| 4 | Developer | _pending_ | | | | | |
| 5 | SRE | _pending_ | | | | | |

No sessions have been held. When one is, replace its row and add what it showed below, dated.
Keep the human findings apart from the automated ones: this page records people, not the smoke.

## What the automated checks already hold

`npm run smoke:overview` (builds, then walks the build in Chromium) holds the mechanics this
walkthrough relies on: the small first screen from a block three levels down; L1 → L2 → L3 →
block with Back behind it; the model byte for byte after opening, dismissing and walking; the
derived summary and both traced patient ways for the hospital; keyboard open and focus return;
the width of a phone; the dark theme; and an empty drawing read honestly. The five-reader
questions above are the part only people can answer.
