# 09. Tidy diagram

Proposed on 13 December 2026, and built on 14 December 2026. What was built, and what was decided
for the owner, are in [What was built](#what-was-built). The third pull request is delivered as the
owner's first way — the lines keep their look, and the words on them are placed again over the new
places. The second way, right angles along the library's routes, is still the owner's to judge, on
pictures of the examples.

From plan 2, task 2.1: "A 'Tidy diagram' action under More and in the selection bar. Left-to-right
by default, top-to-bottom as an option. Locked blocks stay put. Groups and layer bands are
respected. One undo step. Lines are routed around blocks, with readable labels. Compare elkjs and
dagre on bundle size and results on the 20 examples. Owner decides the dependency."

It goes against a non-goal in [the specification's README](README.md), "no auto-layout", which was
written so that nothing moves a person's blocks without being asked. This keeps to that: nothing is
tidied until the person asks for it, and one undo step puts everything back.

## What there is now

- Lining up, spreading out and stacking, in `src/model/arrange.ts`. Each works on what is selected
  and leaves a locked block where it is. None of them looks at the connections.
- Twenty examples, placed one block at a time by the agents that drew them. Measured as straight
  lines between the centres of the blocks, 1,199 pairs of lines cross in them, and together they
  cover 7,045 units of ten thousand square.

## The two libraries, measured on 13 December

Blocks only, on the twenty examples, left to right. Groups and notes were left where they are.

| | dagre 3.1.5 | elkjs 0.12.2 |
| --- | --- | --- |
| Download, as it ships | 49 KB, 17 KB gzipped | 1,610 KB, 467 KB gzipped |
| Pairs of lines that cross, over the twenty | 607 | 371 |
| Area covered, over the twenty | 9,647 | 7,187 |
| Time on the online store, 45 blocks | 12 ms | 58 ms |
| Time on a drawing of 1,000 blocks | 884 ms | 817 ms |
| Blocks inside groups | Not laid out | Laid out, groups inside groups too |
| A route for each line, around the blocks | No | Yes, right angles and bend points |
| A place for the words on a line | No | Yes |

The app's own scripts are 948 KB as built, 299 KB gzipped. Either library would be fetched the
first time Tidy is used and never with the first page, so the first load does not change.

## The design

**Where.** **Tidy diagram** under More, and a **Tidy** button in the selection bar when two or more
blocks are selected.

**A sheet before anything moves.** It says the direction, left to right or top to bottom, with left
to right chosen; what will move, such as "27 blocks in 3 groups" or "5 of the blocks selected"; and
that locked blocks and notes stay where they are. **Tidy** is the button that moves anything.

**What moves.**

- Blocks that are not locked. A locked block stays where it is and the others are placed around it.
- A group keeps what is inside it, and takes its size from that, with the space it has today. A
  group inside a group is laid out the same way.
- A layer is given to the layout as a group drawn round its blocks, so a block stays in its band.
  The band then follows its blocks, as it does now.
- A note stays where it is. It is words put beside something by hand.

**A selection.** With blocks selected, only those are laid out, each kept in its group and in its
band. Everything else stands still, and the lines to it stay joined.

**Undo.** One step puts back every place that changed.

**The library** runs in a web worker, so the page answers while a large drawing is laid out. It is
fetched the first time Tidy is used. The item says so for that moment.

## What the owner decides

1. **The dependency.** elkjs is recommended. It lays out blocks inside groups, which dagre cannot,
   so groups would have to be taken apart and put back together around dagre. It gives each line a
   route and each line's words a place. On the twenty examples its drawings have 39 per cent fewer
   crossing lines and cover a quarter less, about what the examples cover as drawn. It costs
   467 KB against 17 KB, fetched once and only for whoever tidies.
2. **How lines look after a tidy.** Today a line is a smooth curve, or straight, curved or angled
   where the person chose. Two ways:
   - **As now.** Lines keep their look between the new places. The library only says where the words
     on a line go, so they sit on fewer lines and blocks.
   - **Right angles.** Each line follows the route the library gives, around the blocks, until one
     of its blocks is moved. Then that line is drawn as it was.

   The second is what the plan asks for, and it changes how a tidied diagram looks. It is
   recommended, in a pull request of its own after the blocks, with a picture of each example for
   the owner to judge.
3. **The twenty pictures** that go with the pull request. Committed under `docs/images/tidy/`, about
   2 MB for twenty at laptop size, or delivered outside the repository.

## Pull requests, one change each

1. The layout itself, as a function with no button yet: a drawing in, places out, the library
   fetched when the function is first called. A test for each example: nothing sits on top of
   anything (`overlapsOf` finds none), a locked block is where it was, and every block is still in
   its group and its band.
2. The action under More and in the selection bar, the sheet, and the one undo step. The non-goal
   in the specification's README is replaced, and a decision is written.
3. Lines and their words, as decided above.

## Done when

- Every example tidies with nothing on top of anything else, and a picture of each is with the pull
  request.
- Ctrl/Cmd+Z after a tidy puts every block back where it was.
- A block locked before a tidy is in the same place after it.
- Seen in a browser at 1440 by 900 and at 1920 by 1080, on the twenty examples and on a drawing of
  1,000 blocks, with the page answering while it is laid out.

## Left out

- Tidying that starts by itself, when a block is dropped or a file is opened. It is the non-goal.
- Moving notes. Keeping a note beside the block it was put beside is a guess the app should not
  make.
- Ports: saying which side of a block a line leaves and arrives.

## What was built

Built on 14 December 2026, as [the decisions record](../decisions.md) carries:

- The owner's decisions 1 and 2 were taken as recommended: elkjs for the dependency, and the lines
  keep their look (the second way is still proposed, and is the third pull request).
- The layout itself (`src/model/tidy.ts`): a drawing in, places out, elk fetched the first time the
  function is called — its own 1.4 MB chunk, and nothing of it in the first page load. A test for
  each example asks for no overlaps, a locked block where it was, and every block in its group and
  its band.
- The action under More and in the selection bar, the sheet, and the one undo step.
- Where the build reads the proposal differently: a layer is not given to the layout as a group.
  The bands follow their blocks already, so laying the parent hierarchy out is enough, and a layer
  would double every group. A block stays in its band all the same, which the acceptance test asks.
- Also read differently: elk runs on the page, not in a worker of the app's own. The library's
  bundled build lays a thousand blocks out in under a second, the fetch is the once-only cost, and
  the worker wiring is left for drawings bigger than that.
- The twenty pictures were not committed with the build; the tests carry the measures instead.
- The third pull request, delivered the same day as the first way the owner took: after a tidy the
  lines keep the look they had, drawn between the new places, and the words on them are worked out
  again from the new places, so they sit on fewer lines and blocks than before. Nothing new was
  needed for it — the places are the only thing the tidy changes, and the lines and their words are
  worked out from the places each time the drawing is shown. What is still open is the second way,
  right angles along the routes the library gives: it changes how every tidied diagram looks, and
  the proposal asks for pictures of the examples for the owner to judge before it is built.
