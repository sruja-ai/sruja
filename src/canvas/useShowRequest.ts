import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect } from 'react'
import { narrowWindow } from '../state/layout.ts'
import { cameraTime } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useDecisionPopover } from './decisionPopoverState.ts'
import { showMoved } from './focus.ts'

/**
 * Shows the blocks something asked to have in view, such as those moved off one another. A request is answered once: left
 * in the store, it would move the view of the next diagram, whose blocks can have the same ids. Also restores the edge
 * and zoom level when returning from View decision (#1125).
 */
export function useShowRequest(flow: ReactFlowInstance): void {
  const showRequest = useUi((state) => state.showRequest)
  const decisionEdgeReturn = useDecisionPopover((state) => state.edgeReturn)
  const edges = useDiagram((state) => state.model.edges)
  useEffect(() => {
    if (!showRequest) return
    showMoved(flow, showRequest)
    useUi.getState().setShowRequest(null)
  }, [showRequest, flow])

  // Invalidate the saved return as soon as the original edge disappears so a reused ID can never hijack it.
  useEffect(() => {
    if (!decisionEdgeReturn) return
    const stillThere = edges.some((edge) => edge.id === decisionEdgeReturn.edgeId && edge.from === decisionEdgeReturn.from && edge.to === decisionEdgeReturn.to)
    if (!stillThere) useDecisionPopover.getState().setReturn(null)
  }, [decisionEdgeReturn, edges])

  useEffect(() => {
    if (!decisionEdgeReturn?.requested) return
    const target = decisionEdgeReturn
    useDecisionPopover.getState().setReturn(null)
    if (!useDiagram.getState().model.edges.some((edge) => edge.id === target.edgeId && edge.from === target.from && edge.to === target.to)) return
    useUi.getState().select({ edges: [target.edgeId] }, { keepTab: true })
    if (narrowWindow()) useUi.setState({ panelOpen: false })
    void flow.setViewport(target.viewport, { duration: cameraTime(200) })
  }, [decisionEdgeReturn, flow])
}
