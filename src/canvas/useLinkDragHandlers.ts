import type { Connection, OnConnect, OnConnectEnd, ReactFlowInstance } from '@xyflow/react'
import { useCallback } from 'react'
import type { Point } from '../model/ops.ts'
import { canJoin } from '../model/groups.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** Where a mouse or touch event happened on the screen. */
function pointerOf(event: MouseEvent | TouchEvent): Point | null {
  const spot = 'changedTouches' in event ? event.changedTouches[0] : event
  return spot ? { x: spot.clientX, y: spot.clientY } : null
}

/** What the link being dragged from a dot makes: the connection it lands on, and the block added when it lands on nothing. */
export function useLinkDragHandlers(flow: ReactFlowInstance) {
  const onConnect = useCallback<OnConnect>((connection: Connection) => {
    useDiagram.getState().addConnection(connection.source, connection.target)
  }, [])
  // A link dragged from a dot ends on something that can be joined. A note cannot be, and has no dot of its own to end on.
  const isValidConnection = useCallback((connection: { source: string; target: string }) => canJoin(useDiagram.getState().model, connection.source, connection.target), [])

  // A link dragged from a block and let go over empty canvas adds a block right there, joined to it.
  // (A click on the dot never gets here: without a drag the canvas library starts no link. The dot
  // handles its own click.)
  const onConnectEnd = useCallback<OnConnectEnd>(
    (event, connection) => {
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
        // Centred where it was let go.
        placeAt: flow.screenToFlowPosition(spot),
        connectFrom: connection.fromNode.id,
      })
    },
    [flow],
  )

  return { onConnect, isValidConnection, onConnectEnd }
}
