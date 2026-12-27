# Animation and scenarios

Animated scenarios are the feature to lead with: draw once, press play, then ask "what if this fails?" and watch the answer.

This file extends `03-flows-and-presentation.md`. Playing, recording, variants with a base flow,
what-if presets and the follow camera are built, as [03](03-flows-and-presentation.md) describes.
The parts built on 14 December 2026 are in [What was built](#what-was-built). Research checked on
5 December 2026.

## Why it matters

- It explains order and cause, which a static diagram leaves to the reader.
- It is the part people are likely to share, so it can bring new users.
- It joins the two halves of the product: a rule finding becomes a failure you can watch.

Animation alone is not unique. The difference to aim for is authoring that takes minutes, one-click what-if variants, a link to review questions, and files that live in git.

## What others do

| Tool | What it does | Take from it |
| --- | --- | --- |
| [IcePanel Flows](https://docs.icepanel.io/visual-storytelling/flows) | Step types including introduction, message, process, alternate and parallel paths, links to other flows and conclusion. Play mode with arrow keys. Copies as text, PlantUML or Mermaid | Step types, intro and conclusion, paths |
| [IcePanel camera behaviour](https://icepanel.io/blog/reimagining-uml-sequence-diagrams-in-icepanel) | Re-centres and zooms to the active elements, with a pulsing line for direction | Follow camera |
| [System Design Simulator](https://www.systemdesignsimulator.in/) | Traces one request hop by hop, saved scenarios, forced node failure | Named scenarios, click a block to fail it |
| [SysSimulator](https://syssimulator.com/simulator) | In-browser traffic and chaos simulation | Not our direction: we script stories and do not simulate |

## Principles

1. **Scripted, not simulated.** The author states what happens. The tool never predicts latency or load. This keeps the "no simulation" non-goal.
2. **Every motion means something.** No decorative movement.
3. **Play in one click.** No setup between drawing and playing.
4. **The diagram stays still.** Blocks do not move during playback. Only state, focus and camera change.
5. **Readable when paused.** Any single frame, with its caption, makes sense on its own.

## Motion vocabulary

Use shape, line style or icon as well as colour.

| Event | On screen |
| --- | --- |
| Request | Solid dot travels source to target |
| Response | Hollow dot travels back |
| Async message | Envelope travels, sender does not wait |
| Queued | Counter on the queue goes up |
| Processing | Soft pulse on the block |
| Parallel calls | Several dots leave together |
| Cache hit / miss | Tick and return, or cross and continue to the database |
| Slow call | Dot slows and a clock appears |
| Timeout | Dot stops, clock fills, caller shows a warning icon |
| Retry | Dot repeats with an attempt number |
| Block down | Greyed block with a cross; dots stop at its edge |
| Circuit breaker open | Break mark on the edge; dot turns back at once |
| Fallback | Alternate edge lights up |

## Playing a scenario

- One large Play button on the canvas whenever a flow exists.
- Space plays or pauses. Left and right arrows step. Escape exits.
- A step bar to jump to any step, with speed 0.5x, 1x and 2x.
- Captions in large text, with an optional actor such as "Patient".
- Follow camera zooms to the active blocks, and can be turned off.
- Intro and conclusion frames show the whole diagram.
- Manual stepping is the default for presenting. Auto-play and loop are optional.
- A link can open at a given scenario and step.

## Creating a scenario

Goal: a five-step scenario in under two minutes (the target in file 03).

1. Press Record.
2. Click the starting block, then each next block. The edge is picked automatically; ask only if there are several.
3. Each click adds a step with a draft caption such as "Web calls Booking". Edit if wanted.
4. Press Stop, then Play.

Also useful: insert a step in the middle, preview one step, and offer to add the return path.

## What-if scenarios

During editing, right-click a block or edge and choose **What if this fails?** Then pick one:

| Preset | Applies to |
| --- | --- |
| Is down | Block |
| Is slow | Block or edge |
| Call times out | Edge |
| Cache misses | Cache |
| Messages pile up | Queue |
| Traffic is 10 times higher (marker only, no numbers computed) | Entry point |

The tool creates a variant that keeps the steps up to the failure, adds a draft failure step, and stops. The author then writes what happens next. The tool does not guess it.

A scenario switcher flips between "Happy path" and its variants while keeping the camera still, so the difference is obvious. Where a finding relates to the failed item, show its question as a card, for example "What happens when the downstream hangs?"

## Data model proposal

File 03 defines a variant as a copy of a flow. A copy drifts when the original changes. Proposed instead: a variant names its base flow and the step where it branches.

```json
{
  "flows": [
    {
      "id": "book",
      "name": "Book an appointment",
      "steps": [
        { "id": "s1", "type": "message", "edge": "e1", "caption": "The app sends the booking." },
        { "id": "s2", "type": "message", "edge": "e2", "caption": "Booking saves the slot." }
      ]
    },
    {
      "id": "book-db-down",
      "name": "Database is down",
      "base": "book",
      "branchAfter": "s1",
      "steps": [
        { "id": "f1", "type": "timeout", "edge": "e2", "failedNodes": ["db"], "caption": "The save times out." }
      ]
    }
  ]
}
```

- `type`: intro, message, response, process, timeout, retry, fallback, note, conclusion.
- A step can hold `parallel`, a list of messages that play together.
- If `branchAfter` points to a deleted step, warn in the editor and still load the file.
- `edge` and `type` add to the `highlightNodes` and `highlightEdges` fields in file 03. Pick one shape before building.

## Technical approach

- Keep a pure function: model, flow, step and progress in; visual state out. No React imports, so tests and exports can reuse it.
- Move dots with a custom React Flow edge. React Flow shows both [SVG animateMotion and the Web Animations API](https://reactflow.dev/examples/edges/animating-edges). Try the Web Animations API first, for pause and speed control.
- Animate only active edges. One team reported [high CPU use from many dashed-line animations](https://liambx.com/blog/tuning-edge-animations-reactflow-optimal-performance).
- Playback state stays out of undo history.
- Test on a projector-sized screen and a modest laptop.

## Accessibility

- Anything that starts moving by itself, lasts over five seconds and sits beside other content needs a way to [pause, stop or hide it](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide). Always show Pause.
- Respect reduced motion: replace travel and camera movement with highlights.
- Do not flash. Do not rely on colour alone.
- Provide a text transcript of every scenario, and announce each caption to screen readers.

## Build order

**For the talk**

1. Step through with highlight, dimming, captions and keyboard control.
2. Request and response dots.
3. Record mode.
4. A failed-block state, with one hand-made failure variant.

**Next**

5. Variants with a base flow, and the scenario switcher.
6. What-if presets.
7. Timeout, retry, parallel, queue and cache motions.
8. Follow camera and links to a step.
9. Standalone HTML export.

**Later**

10. Video or GIF export.
11. Presenter notes, branching choices during playback, embeds.

## Acceptance criteria

- A first-time user plays the sample scenario without instructions.
- A five-step scenario takes under two minutes to record.
- A failure variant takes under one minute from a working flow.
- Editing the base flow updates the shared steps in its variants.
- Reduced motion shows every state without travelling or camera movement.
- Playback stays smooth on a diagram with 50 blocks. Set the exact frame-rate target after the first prototype.

## Open questions

- Is branching during playback needed, or is switching scenarios enough?
- Should captions be drafted automatically, or left blank?
- Which export matters first: standalone HTML or video?

## What was built

Built on 14 December 2026, the parts of the motion vocabulary and the what-if presets that were
still missing:

- **Three more motions, from the vocabulary table.** A step that times out stops its dot part of
  the way along the connection, with a clock that fills above the words. A step that tries again
  repeats, and says **again** under the words. A fallback through a connection with a circuit
  breaker sends the dot out and back at once, with the break marked beside the words. All three
  hang where the words on the connection are, which is the middle of the line, and they stay under
  reduced motion: the clock simply does not fill, since nothing else about them moves.
- **The four missing what-if drafts.** Beside *the call times out* and *the block is down*, the
  editor of a variant now drafts, where they fit the step: **the call is slow**; **the cache has
  nothing for it**, found beside either end of the call; **messages pile up on the queue**, where
  the step hands work to one; and **ten times the traffic**, where the flow starts, a marker only
  with no numbers worked out, as the proposal says. A draft is offered only where it fits, and
  what happens next is still left for the author to write.
- **Left out, and why.** The counter on a queue and the cache's tick and cross need a step that
  says the count or the hit and miss, which a step has no place to say yet; the slow call rides
  the timeout motion until a step kind of its own is agreed. They come back when the file has a
  place for them.

**Play and Pause, built on 27 December 2026.** The talk can now advance by itself. Space, or **Play**
on the bar, starts it; **Pause**, a hidden tab, or any step taken by hand stops it; at the end of the
flow it stops, and Play then starts it again from the first step. How long a step stays is the longer
of its caption read at 2.5 words a second and the dot's one run along its connection (1.6 s), within
0.8 s and 6 s: the examples' captions run to a median of ten words, so a shorter cap would have cut
most of them short. Nothing waits for an animation to end, so notes and reduced motion advance the
same way, and nothing in the file changed. The captions of the scenario are also exposed as a
transcript. This settles the open question below for the first of the two exports: the talk plays in
the app before any file is made from it.
