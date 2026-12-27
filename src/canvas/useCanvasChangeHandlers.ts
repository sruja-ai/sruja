import type { EdgeChangeset, NodeChangeset } from '@xyflow/react'
import { useCallback } from 'react'
import type { Move, Size } from '../model/ops.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { DiagramFlowNode, LinkFlowEdge } from './toFlow.ts'
import { requestRemoval } from './remove.ts'

/** The changes of the canvas library, handed over to the diagram store: what moved, was resized, was picked or is gone. */
export function useCanvasChangeHandlers() {
  const onNodesChange = useCallback((changes: NodeChangeset<DiagramFlowNode>) => {
    const diagram = useDiagram.getState()
    const ui = useUi.getState()
    const wasGesturing = diagram.gesture !== null
    const moves: Move[] = []
    const resizes: { id: string; size: Size }[] = []
    const removals: string[] = []
    let moveEnded = false

    for (const change of changes) {
      switch (change.type) {
        case 'select':
          ui.setSelected('nodes', change.id, change.selected)
          break
        case 'position':
          if (change.position) moves.push({ id: change.id, ...change.position })
          if (!change.dragging) moveEnded = true
          break
        case 'dimensions':
          if (change.resizing && change.dimensions?.width !== undefined && change.dimensions.height !== undefined) {
            resizes.push({ id: change.id, size: { w: change.dimensions.width, h: change.dimensions.height } })
          }
          break
        case 'remove':
          removals.push(change.id)
          break
      }
    }

    if (moves.length > 0) diagram.gestureMove(moves)
    for (const { id, size } of resizes) diagram.gestureResize(id, size)
    if (removals.length > 0) requestRemoval(removals, [])
    // A move that is not part of a drag or a resize (a nudge with the arrow keys) is one step on its own.
    if (moveEnded && !wasGesturing) diagram.endGesture()
  }, [])

  const onEdgesChange = useCallback((changes: EdgeChangeset<LinkFlowEdge>) => {
    const ui = useUi.getState()
    const removals: string[] = []
    for (const change of changes) {
      if (change.type === 'select') ui.setSelected('edges', change.id, change.selected)
      if (change.type === 'remove') removals.push(change.id)
    }
    if (removals.length > 0) useDiagram.getState().removeElements([], removals)
  }, [])

  return { onNodesChange, onEdgesChange }
}
