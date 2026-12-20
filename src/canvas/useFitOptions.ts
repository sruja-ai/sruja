import type { FitViewOptions } from '@xyflow/react'
import { useEffect, useRef, useState } from 'react'
import type { Presentation } from '../state/ui.ts'
import { useUi } from '../state/ui.ts'
import { buttonFitOptions, firstFitOptions } from './focus.ts'

/**
 * The fit of the whole diagram: 80 pixels around it, and more at the foot for what stands there. The canvas's own Fit View
 * button is given it too, for left to itself that button fits with the canvas library's room, 5 per cent, which is less, takes
 * no account of what stands at the foot, and laid the top of a tall diagram under the play pill — and, floored at the canvas
 * library's own 20 per cent, clipped a wide diagram to a part of itself on a phone-sized canvas.
 * Stable across re-renders, so React Flow's StoreUpdater never clobbers a queued fitView({ nodes }) call.
 * Refreshed from a store subscription when the panel or the presenting mode changes — but not while a
 * zoom is queued (a queued fit keeps the options it was queued with).
 */
export function useFitOptions(presenting: Presentation | null): { initialFitOptions: FitViewOptions; fitButtonOptions: FitViewOptions } {
  const [initialFitOptions, setInitialFitOptions] = useState<FitViewOptions>(() => firstFitOptions(presenting !== null))
  // The Fit View button is not a first open: it fits with the usual room, at whatever zoom shows all of the diagram.
  const fitButtonOptions: FitViewOptions = buttonFitOptions(presenting !== null)
  const told = useRef({ panelOpen: useUi.getState().panelOpen, presenting: useUi.getState().presenting })
  useEffect(
    () =>
      useUi.subscribe((ui) => {
        if (ui.panelOpen === told.current.panelOpen && ui.presenting === told.current.presenting) return
        told.current = { panelOpen: ui.panelOpen, presenting: ui.presenting }
        if (ui.focusRequest !== null || ui.showRequest !== null) return
        setInitialFitOptions(firstFitOptions(ui.presenting !== null))
      }),
    [],
  )

  return { initialFitOptions, fitButtonOptions }
}
