# Scale measurements for #196

The baseline uses the core pack and synthetic services laid out in rows of 20. Each
service calls the next, with retries cycling from zero through three. Starting at
zero-based index 21, every third service also calls the service 21 positions earlier.
The 1,500-connection variant adds 174 calls to the service directly above, starting
at index 20 and advancing by five.

## Reproduce the measurements

Install Playwright Chromium with `npx playwright install chromium` if needed.
Run the commands separately on the same machine.

```sh
npm run bench
npm run bench -- --sizes 1000 --1500-edges
npm run bench:canvas
npm run bench:canvas -- --sizes 1000 --1500-edges
```

Each case runs once to warm up and ten times for measurement. Both scripts accept
`--samples`. With ten samples the nearest-rank median is the fifth sorted time and
p95 is the maximum. Use more samples before setting a threshold.

- **Full review** runs all core rules on the same graph.
- **History** times `sameDiagram` on equal content with a copied node array, as
  when a gesture ends where it began. This includes both serializations.
- **Canvas** mounts the production canvas alone in headless Chromium at 1440 × 900
  and 100% zoom. After all nodes and edges mount, it alternates the first label
  between `Service s1` and `Service A1`. Timing starts when the prepared model
  enters the store and ends at the first subsequent animation frame with the new
  label in the DOM. This includes frame scheduling and excludes initial load,
  review, badges and history. It approximates redraw latency without measuring
  physical display time.

## Baseline on 19 December 2026

Apple M5 Pro, macOS arm64, Node v26.11.0 and Chromium 160.0.8195.19, based on
`9560ea0`. Each pair is median / p95 in milliseconds.

| Blocks | Connections | Full review | History | Canvas rename |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 126 | 2.8 / 3.6 | 0.04 / 0.04 | 16.7 / 18.7 |
| 1,000 | 1,326 | 206.5 / 216.7 | 0.32 / 0.41 | 92.2 / 118.2 |
| 1,000 | 1,500 | 192.8 / 239.1 | 0.34 / 0.40 | 96.6 / 120.8 |
| 5,000 | 6,659 | 22484.5 / 25754.0 | 7.26 / 7.44 | 790.4 / 832.1 |

At 1,000 blocks and 1,500 connections, full review took about twice as long as
the canvas rename. At 5,000 blocks full review took over 22 seconds. History
comparison stayed below 8 ms across these cases. These independent measurements
cannot be added to predict end-to-end latency. Other local checks overlapped part
of the 5,000-block rule run. The canvas measurements followed the rule run.

## What the December 19 measurement found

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

## Remeasurement on 25 December 2026

At `a2767d8b`, [#240](https://github.com/sruja-ai/sruja/pull/240) already
shortens long retry explanations. Use the following measurements for current
planning. The earlier profile describes the old code.

I ran the four commands above with `--samples 20` on an Apple M5 Pro with
macOS arm64, Node v26.11.0 and Chromium 160.0.8195.19. Each pair gives
median / p95 in milliseconds after one warm-up. With 20 samples these are
the tenth and nineteenth sorted times.

| Blocks | Connections | Full review | History | Canvas rename |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 126 | 1.1 / 2.3 | 0.04 / 0.06 | 16.7 / 20.5 |
| 1,000 | 1,326 | 30.2 / 42.0 | 0.38 / 0.40 | 105.5 / 140.6 |
| 1,000 | 1,500 | 35.7 / 45.5 | 0.39 / 0.42 | 110.9 / 137.5 |
| 5,000 | 6,659 | 426.8 / 441.7 | 7.44 / 7.73 | 942.7 / 1072.8 |

### Local and graph-wide edits

Run each change from the same starting model. Time the history comparison
against that model and a full review of the edited drawing separately.
Construction of the edited model and rendering are outside both timers.
Resetting retries changes the questions too, so a broader edit can cost less.

```sh
npm run bench -- --edits --samples 20
npm run bench -- --edits --sizes 1000 --1500-edges --samples 20
```

| Blocks | Edges | Edit | Full review median / p95 (ms) | History comparison median / p95 (ms) |
| --- | --- | --- | --- | --- |
| 100 | 126 | Rename first service | 1.13 / 2.15 | 0.04 / 0.04 |
| 100 | 126 | Reset all retries | 0.99 / 1.30 | 0.04 / 0.04 |
| 1000 | 1326 | Rename first service | 32.34 / 44.41 | 0.37 / 0.39 |
| 1000 | 1326 | Reset all retries | 23.84 / 24.47 | 0.38 / 0.39 |
| 1000 | 1500 | Rename first service | 35.16 / 45.82 | 0.40 / 0.41 |
| 1000 | 1500 | Reset all retries | 28.39 / 42.66 | 0.40 / 0.42 |
| 5000 | 6659 | Rename first service | 433.76 / 539.26 | 7.51 / 7.64 |
| 5000 | 6659 | Reset all retries | 414.27 / 428.67 | 7.61 / 7.95 |

### Where to spend time next

Profile the canvas rename first. On the 1,500-connection case the median
redraw took three times as long as a full review. The same ordering held
at 5,000 blocks. These independent measurements do not establish total
input latency or isolate the effect of any single change since December 19.

For discussion on [#196](https://github.com/sruja-ai/sruja/issues/196),
try p95 targets of 50 ms for full review and 1 ms for history on the
1,000-block, 1,500-connection local edit on this hardware. Both review
runs came in below 50 ms. Repeat on representative machines before making
these CI limits. Keep 5,000 blocks separate and defer an incremental cache
until an agreed target is repeatedly exceeded.
