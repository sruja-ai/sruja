# Scale: the baseline before incremental evaluation

Roadmap #196 asks for measurements first, and a numerical budget agreed before the rule engine is
made incremental. This page records the baseline; no budget has been agreed, and nothing has been
made incremental.

Reproduce it with:

```sh
npm run bench -- --sizes 100,1000,5000 --samples 5
```

The drawing is synthetic: services in rows, each joined to the one before it and, every third block,
back to the head of the row above, with timeouts and retries. Rule evaluation is timed on its own,
and the commit path's comparison (`sameDiagram`) apart from it. Rendering is not measured here: it
needs a browser, and `npm run smoke:perf` is where its margins are recorded.

## What was measured

On 18 December 2026, on an Apple M5 Pro (darwin/arm64), Node v26.11.0, one warm-up run and then
five samples (three at 5,000 blocks):

| Blocks | Connections | Full rule run, median (ms) | p95 (ms) | Commit comparison, median (ms) |
| --- | --- | --- | --- | --- |
| 100 | 126 | 3.4 | 3.6 | 0.04 |
| 1,000 | 1,326 | 216 | 230 | 0.8 |
| 5,000 | 6,659 | 26,200 | 27,200 | 6.7 |

These are one machine's numbers, not a budget. The shape matters more than the last digit: the rule
run grows about sixty times from 1,000 to 5,000 blocks, while the commit comparison stays under a
millisecond per thousand blocks. In this drawing, rule evaluation is the cost, not the commit path.

## What the measurement found

At 5,000 blocks the run first crashed with "Maximum call stack size exceeded": the call-loop rule
walked the drawing with a recursive depth-first search, and a chain of 5,000 calls is deeper than
the call stack. Its walk is now kept on a stack of its own, and a test reads a circle of 10,000
blocks. No other rule was changed.

## What is not decided

- **A budget.** Until one is agreed, "incremental evaluation" has nothing to be measured against.
  The numbers above are the thing a budget would be set from.
- **Where the time goes.** The next step is to time the rules one by one on the same drawings, so a
  cache would be aimed at the rule that costs, not at the engine as a whole.
- **Whether a cache is worth it.** #196 says to proceed only if full evaluation repeatedly exceeds
  the agreed budget. At 5,000 blocks it plainly would; at the sizes most drawings have (tens of
  blocks) it plainly would not.
