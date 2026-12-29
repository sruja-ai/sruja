import type { Connection, OnConnect, OnConnectEnd, ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useRef } from 'react'
import type { Point } from '../model/ops.ts'
import { canJoin } from '../model/groups.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** Where a mouse or touch event happened on the screen. */
function pointerOf(event: MouseEvent | TouchEvent): Point | null {
  const spot = 'changedTouches' in event ? event.changedTouches[0] : event
  return spot ? { x: spot.clientX, y: spot.clientY } : null
}

/** React Flow listens for both mouseup and touchend on every drag. Finish it synchronously
 * while suppressing both the cached connection and the empty-canvas picker. */
function useLinkCancellation() {
  const dropping = useRef(false)
  useEffect(() => {
    const drop = () => {
      dropping.current = true
      try {
        document.dispatchEvent(new Event('touchend'))
      } finally {
        dropping.current = false
      }
    }
    const cancel = () => {
      if (document.body.classList.contains('is-drawing-link')) drop()
    }
    // Capture before the canvas shortcuts clear the selection.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !document.body.classList.contains('is-drawing-link')) return
      event.preventDefault()
      event.stopPropagation()
      drop()
    }
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length < 2) return
      drop()
      // The second finger may land on a dot too, which would start a link of its own.
      if (event.target instanceof Element && event.target.closest('.block__connect')) event.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', cancel)
    document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
    document.addEventListener('touchcancel', drop, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', cancel)
      cancel()
      document.removeEventListener('touchstart', onTouchStart, true)
      document.removeEventListener('touchcancel', drop, true)
    }
  }, [])
  return dropping
}

/** What the link being dragged from a dot makes: the connection it lands on, and the block added when it lands on nothing. */
export function useLinkDragHandlers(flow: ReactFlowInstance) {
  const dropping = useLinkCancellation()
  const onConnect = useCallback<OnConnect>((connection: Connection) => {
    if (!dropping.current) useDiagram.getState().addConnection(connection.source, connection.target)
  }, [dropping])
  // A link dragged from a dot ends on something that can be joined. A note cannot be, and has no dot of its own to end on.
  const isValidConnection = useCallback((connection: { source: string; target: string }) => canJoin(useDiagram.getState().model, connection.source, connection.target), [])

  // While the link is drawn the body carries a class that makes every block's own contents step aside
  // for the invisible handle that fills it (nodes.css), so the whole block answers the pointer. It is
  // put on and taken off here by hand, at once: the canvas library judges a release by what its last
  // move saw, so a class that waited for a render could miss a fast flick of the pointer.
  const onConnectStart = useCallback(() => {
    document.body.classList.add('is-drawing-link')
  }, [])

  // A link dragged from a block and let go over empty canvas adds a block right there, joined to it.
  // (A click on the dot never gets here: without a drag the canvas library starts no link. The dot
  // handles its own click.)
  const onConnectEnd = useCallback<OnConnectEnd>(
    (event, connection) => {
      document.body.classList.remove('is-drawing-link')
      if (dropping.current) return
      // Let go over a block, the link either went to it or was given up. Only empty canvas opens the box.
      // The block it came from has no link target of its own while the link is being drawn, so the
      // canvas library does not report it: what is under the pointer is looked for by hand.
      const spot = pointerOf(event)
      const overBlock = spot ? document.elementFromPoint(spot.x, spot.y)?.closest('.react-flow__node') : null
      if (!spot || connection.toNode || !connection.fromNode || overBlock) return
      useUi.getState().setQuickAdd({
        x: spot.x,
        y: spot.y,
        query: '',
        sketch: true,
        // Centred where it was let go.
        placeAt: flow.screenToFlowPosition(spot),
        connectFrom: connection.fromNode.id,
      })
    },
    [flow, dropping],
  )

  return { onConnect, isValidConnection, onConnectEnd, onConnectStart }
}
