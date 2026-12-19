import { useCallback, useEffect, useRef } from 'react'
import type { ReactFlowInstance, Viewport } from '@xyflow/react'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

type MoveEvent = MouseEvent | TouchEvent | null

/** The move of a view that is going on: where the view is, and whether it was made by hand. */
type Move = { viewport: Viewport; byHand: boolean }

/**
 * A move of the view that has ended is kept as the diagram's view. One made by hand also ends the view following
 * the whole diagram: a drag and a turn of the wheel bring an event of their own, where a move made by code brings
 * none. While a talk is on the camera is the talk's: where it goes is neither, and the view is put back when the
 * talk ends.
 *
 * The canvas library reports a viewport only when a move ends. A move still going when the canvas unmounts
 * (the overview opened during a wheel zoom, before the library ends the move) is kept in the unmount cleanup,
 * or the drawing would come back at the view before the last move that did end.
 */
export function useKeptView(flow: ReactFlowInstance, leaveWhole: () => void, onViewportChange: (viewport: Viewport) => void) {
  // The move going on, if one is; nothing between moves.
  const move = useRef<Move | null>(null)
  // What keeps a view and what ends the following, as last given to the canvas. Their identity changes with every
  // drawing of the page, and they are read when the canvas goes away.
  const given = useRef({ leaveWhole, onViewportChange })
  useEffect(() => {
    given.current = { leaveWhole, onViewportChange }
  })

  // The diagram the canvas was opened on. A canvas taken away because another diagram was opened has nothing to
  // say about that other one's view.
  const openedOn = useRef('')
  useEffect(() => {
    openedOn.current = useDiagrams.getState().id
  }, [])
  useEffect(() => {
    return () => {
      const last = move.current
      if (last === null || useUi.getState().presenting !== null || useDiagrams.getState().id !== openedOn.current) return
      const kept = useDiagrams.getState().viewport
      if (kept !== null && kept.x === last.viewport.x && kept.y === last.viewport.y && kept.zoom === last.viewport.zoom) return
      if (last.byHand) given.current.leaveWhole()
      given.current.onViewportChange(last.viewport)
    }
  }, [])

  /** The view as it moves: remembered, and that is all. */
  const moving = useCallback((next: Viewport) => {
    move.current = { viewport: next, byHand: move.current?.byHand ?? false }
  }, [])

  /** A move begun. One made by hand brings an event of its own; one made by code brings none. */
  const onMoveStart = useCallback(
    (event: MoveEvent) => {
      move.current = { viewport: flow.getViewport(), byHand: event !== null }
    },
    [flow],
  )

  /** A move ended. */
  const onMoveEnd = useCallback(
    (event: MoveEvent, next: Viewport) => {
      if (useUi.getState().presenting !== null) return
      if (event !== null) leaveWhole()
      onViewportChange(next)
      move.current = null
    },
    [leaveWhole, onViewportChange],
  )

  return { moving, onMoveStart, onMoveEnd }
}
