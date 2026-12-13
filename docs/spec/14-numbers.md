# 14. Numbers on blocks and connections

Proposed on 13 December 2026. Nothing here is built until the owner approves it.

From plan 2, task 2.6: "Optional fields: requests per second, data size, latency target,
availability target. Then update 'ten times read traffic' to use the number when given, and add a
question when a chain of latency targets exceeds the caller's target."

## What there is now

- A connection has a timeout, and a rule already compares it, with the call's retries, to what its
  caller waits. It looks at one call and its caller, and no further.
- "What happens at ten times read traffic?" is asked of a store that a service reads with no cache
  beside that service. It says "ten times" whatever the traffic is.
- Nothing on a block or a connection says how much it handles, how much it holds, how fast or how
  available it should be.
- None of the twenty examples has a number of any of these, so nothing can be asked of them until a
  person gives one.

## The design

**Four fields, each empty until it is given.** Each is a plain number in a fixed unit, which is said
in its label, so nothing but the number is stored.

| On | Field | Unit | Says |
| --- | --- | --- | --- |
| a block | Requests per second | a whole number | What reaches this block at the peak it is sized for |
| a block | Data size | GB | How much it holds |
| a connection | Latency target | ms | What this call takes at the 99th percentile, everything it waits for included |
| a block | Availability target | per cent, to three decimals | How much of the time it is up, over a year |

They sit in the inspector under a heading, **Numbers**, after the block's or the connection's own
fields. Nothing is written to the file until one is given, as with a connection that says it is safe
to repeat. The canvas is unchanged: no number is written on a block.

**"Ten times read traffic", with the number.** Where the store says how many requests a second reach
it, the question is asked with that number in it: "What happens at 12,000 reads a second?" for a
store that says 1,200. The strength is as it was. Without a number the question is as it was.

**A chain of latency targets.** A new question, asked of a connection that has a latency target,
when a path of calls behind it, each waiting for the next, already promise more in sum than it does:

> **Consider. What happens when the calls behind this take all they promise?**
> This connection is meant to answer in 800 ms. The calls behind it, one after the other, promise
> 250, 400 and 300 ms: 950 ms.
> Promise more here, or promise less on one of them, or stop waiting for one of them.

- Only a call that waits for an answer is followed. A message sent, or a stream, is not waited for.
- Only the targets that are given are added. What has none is not guessed, so a path is asked about
  only when the numbers known already exceed: it cannot be asked by mistake.
- A block with several calls out of it gives several paths. Each is followed on its own.
- Asked once for each connection with a target, naming the path that is longest.

## What the owner decides

1. **Where the fields sit**, as in the table. In particular that the latency target is a property of
   a connection, of what it promises whoever makes it, and not of a block.
2. **A chain of availability targets**, in the same rule: a block that promises 99.99 per cent and
   waits for one that promises 99.99 can keep its promise; one that waits for three cannot. Not in
   the plan, and the same walk along the calls.
3. **Whether a number shows on the canvas.** Proposed: no, and none in an exported picture.
4. **What asks about data size.** Proposed: nothing yet.

## Pull requests, one change each

1. The four fields: the inspector, `src/model/schema.json` with `npm run schema`, and
   [the diagram file](../diagram-file.md).
2. "Ten times read traffic" with the number.
3. The question about a chain of latency targets, and the availability chain if it is wanted.

## Done when

- A number given is kept through a save, a reload and a share link, and is not in the file until it
  is given.
- The twenty examples and the trap drawing are asked exactly what they were before, since they give
  no number.
- A drawing made for the check, with a chain that exceeds and one that does not, is asked about the
  first and not the second.
- Seen in a browser at 1440 by 900 and at 1920 by 1080, in the three themes.

## Left out

- Units other than these four. A number in another unit is changed before it is typed in.
- A sum of requests per second along a line, from what several clients send.
- Latency percentiles other than the 99th.
