import { dropNode } from '../model/groups.ts'
import { moveBlocks, resizeBlock, setEdgeLayout } from '../model/ops.ts'
import type { Move, Point, Size } from '../model/ops.ts'
import type { EdgeLayout, Model } from '../model/types.ts'
import { record, sameDiagram } from './history.ts'
import type { DiagramCore } from './store.ts'

/*
 * The gestures: drags, resizes and keyboard nudges. While one is under way the model
 * follows it with no step of its own; at the end the whole gesture becomes one undo step.
 */

export type GesturesSlice = {
  /** The model as it was before the gesture under way, if there is one. */
  gesture: Model | null
  nudgeBlocks: (moves: readonly Move[]) => void
  finishNudge: () => void
  /** Groups the moves or resizes between `beginGesture` and `endGesture` into one undo step. */
  beginGesture: () => void
  gestureMove: (moves: readonly Move[]) => void
  gestureResize: (id: string, size: Size) => void
  gestureEdgeLayout: (id: string, entry: EdgeLayout | null) => void
  /**
   * Puts a dragged block at a point on the canvas, in the group its middle lands in. Part of the
   * drag's undo step. With `withLayer`, the block also goes into the layer whose band it lands in,
   * or into none, as it is when the bands are showing.
   */
  gestureDrop: (id: string, at: Point, withLayer?: boolean) => void
  endGesture: () => void
}

export function createGesturesSlice(core: DiagramCore): GesturesSlice {
  let pending: { selection: string; gesture: Model; timer: ReturnType<typeof setTimeout> } | null = null

  function finishNudge() {
    if (!pending) return
    const { gesture, timer } = pending
    pending = null
    clearTimeout(timer)
    // An intervening edit or diagram switch may already have closed this gesture.
    if (core.state().gesture === gesture) core.state().endGesture()
  }

  return {
    gesture: null,
    finishNudge,
    // Repeated arrow presses on the same blocks are one undo step.
    nudgeBlocks: (moves) => {
      const selection = JSON.stringify(moves.map(move => move.id))
      clearTimeout(pending?.timer)
      if (pending?.selection !== selection || pending.gesture !== core.state().gesture) core.state().endGesture()
      core.state().gestureMove(moves)
      const { gesture } = core.state()
      pending = gesture && { selection, gesture, timer: setTimeout(finishNudge, 700) }
    },
    beginGesture: () => {
      finishNudge()
      if (!core.state().gesture) core.set({ gesture: core.state().model })
    },
    // While a drag is under way the model follows the pointer, but nothing is recorded yet.
    gestureMove: (moves) => {
      const state = core.state()
      core.set({ model: moveBlocks(state.model, moves), gesture: state.gesture ?? state.model })
    },
    gestureResize: (id, size) => {
      const state = core.state()
      core.set({ model: resizeBlock(state.model, id, size), gesture: state.gesture ?? state.model })
    },
    gestureEdgeLayout: (id, entry) => {
      const state = core.state()
      core.set({ model: setEdgeLayout(state.model, id, entry), gesture: state.gesture ?? state.model })
    },
    gestureDrop: (id, at, withLayer = false) => {
      const state = core.state()
      const moved = dropNode(state.model, id, at)
      core.set({ model: withLayer ? core.banded(moved, id) : moved, gesture: state.gesture ?? state.model })
    },
    // Nothing is recorded if the drag or resize ended where it started.
    endGesture: () => {
      const { gesture, model, history } = core.state()
      if (!gesture) return
      if (sameDiagram(gesture, model)) {
        core.set({ gesture: null })
        return
      }
      core.set({ gesture: null, history: record(history, gesture) })
      core.watch()?.recorded()
    },
  }
}
