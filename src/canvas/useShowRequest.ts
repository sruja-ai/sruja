import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect } from 'react'
import { cameraTime } from '../state/playback.ts'
import { useUi } from '../state/ui.ts'
import { showMoved } from './focus.ts'

/**
 * Shows the blocks something asked to have in view, such as those moved off one another. A request is answered once: left
 * in the store, it would move the view of the next diagram, whose blocks can have the same ids. Also restores the edge
 * and zoom level when returning from View decision (#1125).
 */
export function useShowRequest(flow: ReactFlowInstance): void {
  const showRequest = useUi((state) => state.showRequest)
  const decisionEdgeReturn = useUi((state) => state.decisionEdgeReturn)
  useEffect(() => {
    if (!showRequest) return
    showMoved(flow, showRequest)
    useUi.getState().setShowRequest(null)
  }, [showRequest, flow])

  useEffect(() => {
    if (!decisionEdgeReturn?.requested) return
    const target = decisionEdgeReturn
    useUi.getState().setDecisionEdgeReturn(null)
    useUi.getState().select({ edges: [target.edgeId] }, { keepTab: true })
    void flow.setViewport(target.viewport, { duration: cameraTime(200) })
  }, [decisionEdgeReturn, flow])
}
