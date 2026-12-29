import type { Connection, OnConnect, OnConnectEnd, ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useRef } from 'react'
import type { Point } from '../model/ops.ts'
import { canJoin, rectOf } from '../model/groups.ts'
import type { AnchorSide } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { positionToSide } from './manualRouting.ts'
import { port } from './routeHelpers.ts'

const HANDLE_SIDES: ReadonlyMap<string, AnchorSide> = new Map([
  ['src-top', 'top'],
  ['src-right', 'right'],
  ['src-bottom', 'bottom'],
  ['src-left', 'left'],
])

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
    if (dropping.current) return
    const diagram = useDiagram.getState()
    const chosenSide = connection.sourceHandle ? HANDLE_SIDES.get(connection.sourceHandle) : undefined
    let initialLayout: import('../model/types.ts').EdgeLayout | undefined
    if (chosenSide) {
      const model = diagram.model
      const fromBox = rectOf(model, connection.source)
      const toBox = rectOf(model, connection.target)
      const autoSide = positionToSide(port(fromBox, toBox).side)
      // Only pin the leaving side when the user intentionally dragged from a non-default port.
      if (chosenSide !== autoSide) initialLayout = { from: { side: chosenSide, offset: 0.5 } }
    }
    // Commit creation and optional port pinning in one atomic undo step.
    diagram.addConnection(connection.source, connection.target, initialLayout)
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
      const chosenSide = connection.fromHandle?.id ? HANDLE_SIDES.get(connection.fromHandle.id) : undefined
      useUi.getState().setQuickAdd({
        x: spot.x,
        y: spot.y,
        query: '',
        sketch: true,
        // Centred where it was let go.
        placeAt: flow.screenToFlowPosition(spot),
        connectFrom: connection.fromNode.id,
        ...(chosenSide ? { connectFromSide: chosenSide } : {}),
      })
    },
    [flow, dropping],
  )

  return { onConnect, isValidConnection, onConnectEnd, onConnectStart }
}
