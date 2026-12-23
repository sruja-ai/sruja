import { useCallback, useEffect, useRef } from 'react'
import type { Viewport } from '@xyflow/react'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { isPassingMove } from './passingMove.ts'

type MoveEvent = MouseEvent | TouchEvent | null

/**
 * A move of the view that has ended is kept as the diagram's view. One made by hand also ends the view following
 * the whole diagram: a drag and a turn of the wheel bring an event of their own, where a move made by code brings
 * none. While a talk is on the camera is the talk's: where it goes is neither, and the view is put back when the
 * talk ends. A move made only to look at something (passingMove.ts) is not kept either.
 *
 * The canvas library reports a viewport only when a move ends, and it ends a turn of the wheel some 200 ms after
 * the last turn. A move still going when the canvas unmounts (the overview opened inside that time) is kept in the
 * unmount cleanup, or the drawing would come back at the view before the last move that did end. Whether the view
 * then goes on following the whole diagram is decided again as the canvas next mounts (`followFromOpening`), so a
 * move made by hand needs nothing more said for it here.
 *
 * A canvas that has unmounted says nothing more. The library removes only one of its listeners as the canvas goes,
 * and still reports the end of that move, late. That report is dropped here: kept, it would write a view into
 * whichever diagram is open at that moment, which may be another one.
 */
export function useKeptView(leaveWhole: () => void, onViewportChange: (viewport: Viewport) => void) {
  // The viewport as it stood in the move going on, if one is; nothing between moves.
  const move = useRef<Viewport | null>(null)
  // Whether the canvas is on show.
  const live = useRef(true)
  // What keeps a view, as last given to the canvas. Its identity changes with every drawing of the page, and it is
  // read when the canvas goes away.
  const given = useRef({ onViewportChange })
  useEffect(() => {
    given.current = { onViewportChange }
  })

  // The diagram the canvas was opened on. A canvas taken away because another diagram was opened has nothing to
  // say about that other one's view.
  const openedOn = useRef('')
  useEffect(() => {
    live.current = true
    openedOn.current = useDiagrams.getState().id
  }, [])
  useEffect(() => {
    return () => {
      live.current = false
      const last = move.current
      if (last === null || useUi.getState().presenting !== null || useDiagrams.getState().id !== openedOn.current) return
      const kept = useDiagrams.getState().viewport
      if (kept !== null && kept.x === last.x && kept.y === last.y && kept.zoom === last.zoom) return
      given.current.onViewportChange(last)
    }
  }, [])

  /** The view as it moves: remembered, and that is all. */
  const moving = useCallback(
    (next: Viewport) => {
      if (!live.current) return
      if (isPassingMove()) return
      move.current = next
    },
    [],
  )

  /** A move ended. One the library reports after the canvas has gone is dropped: it was kept as the canvas went. */
  const onMoveEnd = useCallback(
    (event: MoveEvent, next: Viewport) => {
      if (!live.current) return
      move.current = null
      if (useUi.getState().presenting !== null) return
      if (event !== null) leaveWhole()
      // A move made to look, stopped by hand, comes with an event: it is the person's own, and kept.
      else if (isPassingMove()) return
      onViewportChange(next)
    },
    [leaveWhole, onViewportChange],
  )

  return { moving, onMoveEnd }
}
