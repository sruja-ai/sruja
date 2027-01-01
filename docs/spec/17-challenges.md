# Challenges

Proposed on 14 December 2026, and built the same day. What was built, and the three places where
what was built reads the proposal differently, are in [the decisions](../decisions.md#challenges).

## Why

Sruja's rules already ask the questions a senior reviewer would ask. Someone learning software architecture can use
them the other way round: start from a small system with a known weakness, change the design until the questions it
was asked about stop, and read why that change matters. A challenge is that, written down: a starting diagram, a few
goals, hints, and a short debrief. It teaches by drawing, with the review as the opponent.

## What a challenge is

- **A starting diagram**, drawn with core alone, small enough to read at a glance (three to six blocks).
- **A brief**: two or three sentences on the situation, such as "Launch is on Friday and the shop runs as one copy".
- **What you learn**: one to three named ideas, such as "redundancy" or "timeouts".
- **Goals**, two to four, each with a line of its own in the checklist. A goal is one of:
  - **Quiet**: a rule of core raises nothing about this diagram. A question put aside does not count as answered.
  - **Has a block**: at least N blocks of a type, optionally matching a condition written as the rules write them.
  - **Has a connection**: at least one connection from a block of one type to a block of another, optionally matching a
    condition. This keeps the thing the challenge is about in the drawing: a challenge about safe retries cannot be
    cleared by taking the retries away, or the connection away.
- **Hints**, one to three, shown one at a time when asked for.
- **A debrief**, shown when every goal is met: what the change does in a real system, and what it costs.

## How it is used

- Under **Library → Examples**, **Challenges** lists them in order, each with what it teaches and a mark once it has been cleared.
- Opening one works as opening an example: in place of an empty, unnamed diagram, otherwise as a new diagram beside
  the rest. The diagram carries the challenge's id in its file, under `challenge`, so it survives a reload, a download and
  a share link.
- While a diagram carries a known challenge, the right-hand panel has a **Challenge** tab, opened first, showing the
  brief, the goals with **Done** or **Not yet** beside each, the hints and, once every goal is met, **Challenge
  cleared**, the debrief and a button for the next challenge. The tab's badge counts the goals not yet met.
- The first time every goal of a challenge is met, a toast says so and the browser remembers it as cleared, with the
  other preferences. Undoing afterwards shows the goals as not met again but does not forget that it was cleared.
- A diagram whose `challenge` names one this version does not know is an ordinary diagram: no tab, and the key is
  kept in the file as it is.

## The first five

| Id | Name | Teaches | Goals (besides keeping its blocks and connections) |
| --- | --- | --- | --- |
| `one-of-everything` | One of everything | Redundancy, timeouts | Quiet: `core-load-balancer-one-instance`, `core-single-instance-service`, `core-no-timeout` |
| `ten-times-the-reads` | Ten times the reads | Caching, expiry | Quiet: `core-db-no-cache`, `core-cache-no-expiry`, `core-cache-one-instance`; has a cache read by a service |
| `charged-twice` | Charged twice | Idempotency, circuit breakers | Quiet: `core-no-timeout`, `core-retry-not-idempotent`, `core-retry-without-breaker`; the call to the payment provider still retries |
| `the-queue-that-stops` | The queue that stops | Dead-letter queues, consumers | Quiet: `core-queue-no-dead-letter`, `core-queue-single-consumer`; a service still takes from the queue |
| `a-bad-night` | A bad night for the database | Replicas, backups | Quiet: `core-db-no-replica`, `core-db-no-backup`; the database is still written by a service |

## Words

The brief's rule holds here too: no screen says a design is compliant, or that it passes or fails. A challenge is
**cleared**, and a goal is **Done** or **Not yet**.

## Not in this proposal

Scores, timers, levels that unlock, incidents played as a flow partway through a challenge, challenges written in
the app or loaded from a file, and challenges for packs other than core. Each could follow once people have used the
first five; [the evaluation](08-evaluation.md) is how to find out whether they help.
