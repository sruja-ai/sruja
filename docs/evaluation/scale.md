# Scale: the baseline before incremental evaluation

Roadmap #196 asks for measurements first, and a numerical budget agreed before the rule engine is
made incremental. This page records the baseline; no budget has been agreed, and nothing has been
made incremental.

Reproduce it with:

```sh
npm run bench -- --sizes 100,1000,5000 --samples 5
npm run bench -- --by-rule --sizes 100,1000 --samples 2
```

The second form times each rule alone, so a cost is named rather than averaged into the whole run.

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

The retry-amplification rule had the same fault, and a worse one beside it: its walk was also
recursive, and after the walk it scanned every connection once per block. Both are fixed: the walk
keeps its own stack, and each block is read over only its own lines. A chain of 50,000 calls is now
walked in milliseconds, where 10,000 overflowed the stack, and a test holds it. What did not change
is the greater cost below, which is not the walk.

## Where the time goes

Measured on the same machine and drawing on 19 December 2026, each rule alone, two samples after
one warm-up, from `npm run bench -- --by-rule --sizes 1000 --samples 2`:

| Rule | Findings at 1,000 blocks | Median (ms) |
| --- | ---: | ---: |
| core-retry-amplification | 749 | 183 |
| core-timeout-budget | 832 | 40 |
| core-region-standby | 0 | 22 |
| core-dual-write | 0 | 7.0 |
| core-data-size-follows-rate | 0 | 6.5 |
| core-internal-reached-from-outside | 0 | 3.3 |
| core-client-reaches-store | 0 | 3.2 |
| every other rule | | under 2 |

At 5,000 blocks the order is the same and the gap is wider: retry-amplification takes about 30 s,
region-standby 0.85 s, timeout-budget 0.23 s, dual-write 0.17 s. The whole run is about 25 s, so one
rule is most of it.

Retry-amplification is not slow at walking any more. On the same drawing it takes 4 ms at 1,000
blocks and 9 ms at 5,000 when nothing retries, since then nothing is asked. The 183 ms and 30 s are
spent writing the explanation of each finding: every stacked call gets a sentence naming the whole
path that multiplies into it, and the paths grow with the drawing, so the words grow with its square.
That is a wording decision, not a cache: a shorter explanation, or one that names the nearest lines
and a count rather than the whole path, would cut it. It is left for a decision.

## What is not decided

- **A budget.** Until one is agreed, "incremental evaluation" has nothing to be measured against.
  The numbers above are the thing a budget would be set from.
- **The words of a retry finding.** They are most of the run at large sizes. Whether to shorten
  them is a product decision, and no cache would help while they are the cost.
- **Whether a cache is worth it.** #196 says to proceed only if full evaluation repeatedly exceeds
  the agreed budget. At 5,000 blocks it plainly would; at the sizes most drawings have (tens of
  blocks) it plainly would not.
