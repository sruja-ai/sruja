import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect } from 'react'
import { useUi } from '../state/ui.ts'
import { showMoved } from './focus.ts'

/**
 * Shows the blocks something asked to have in view, such as those moved off one another. A request is answered once: left
 * in the store, it would move the view of the next diagram, whose blocks can have the same ids.
 */
export function useShowRequest(flow: ReactFlowInstance): void {
  const showRequest = useUi((state) => state.showRequest)
  useEffect(() => {
    if (!showRequest) return
    showMoved(flow, showRequest)
    useUi.getState().setShowRequest(null)
  }, [showRequest, flow])
}
