import { useMemo } from 'react'
import { overlappingIds, overlapsOf, separateOverlaps } from '../model/overlaps.ts'
import type { Overlap } from '../model/overlaps.ts'
import type { Model } from '../model/types.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * Blocks that sit on top of each other are worked out from the diagram and never stored. These
 * give the status line, the review and the canvas the same answer about the same diagram, and say
 * when a diagram that has just been opened has some.
 */

/** Every pair of blocks and groups that cover part of each other just now. */
export function useOverlaps(): Overlap[] {
  const model = useDiagram((state) => state.model)
  return useMemo(() => overlapsOf(model), [model])
}

/** Everything that covers part of something else just now. */
export function useOverlappingIds(): ReadonlySet<string> {
  const overlaps = useOverlaps()
  return useMemo(() => overlappingIds(overlaps), [overlaps])
}

/**
 * Moves the blocks apart, shows them if the move took any off screen, and says so with a way back.
 * `ids` are the blocks that sat on top of something, which are the ones that may have moved.
 */
export function moveApart(ids: readonly string[]): void {
  useDiagram.getState().separate()
  useUi.getState().setShowRequest(ids)
  useUi.getState().toast('info', 'The blocks were moved apart.', { action: { label: 'Undo', run: () => useDiagram.getState().undo() } })
}

/**
 * Says when a diagram that has just been opened has blocks on top of each other, and offers to
 * move them apart. Nothing is said when none of them can move, since there would be nothing to do.
 */
export function tellOverlapping(opened: Model): void {
  const ids = [...overlappingIds(overlapsOf(opened))]
  if (ids.length === 0 || separateOverlaps(opened) === opened) return
  useUi.getState().toast('info', `${ids.length} blocks sit on top of each other, so part of them is hidden.`, {
    action: { label: 'Move apart', run: () => moveApart(ids) },
  })
}
