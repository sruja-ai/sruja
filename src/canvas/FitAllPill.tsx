import { X } from 'lucide-react'
import type { ReactFlowInstance } from '@xyflow/react'
import { fitWhole } from './focus.ts'

/**
 * Word of a first fit that stopped at the readable floor with part of the diagram left outside, standing at the foot of
 * the canvas until it is used or put away: Fit all shows everything at the size it takes, past the floor the hand's own
 * zoom keeps.
 */
export function FitAllPill({ flow, onPutAway }: { flow: ReactFlowInstance; onPutAway: () => void }) {
  return (
    <div className="canvas-fitall" role="status">
      <span className="canvas-fitall__words">Showing part of this diagram</span>
      <button
        type="button"
        className="canvas-fitall__fit"
        onClick={() => {
          fitWhole(flow)
          onPutAway()
        }}
      >
        Fit all
      </button>
      <button type="button" className="canvas-fitall__away" aria-label="Dismiss Fit all" onClick={onPutAway}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
}
