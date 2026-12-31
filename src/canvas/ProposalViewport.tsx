import { useLayoutEffect, useRef } from 'react'
import { getViewportForBounds, useNodesInitialized, useReactFlow, type Rect } from '@xyflow/react'
import { flowElement } from './overlays.ts'
import { movePassing } from './passingMove.ts'
import type { PreviewDelta } from './previewDelta.ts'

/** Fit both views in the space beside the review. Keep the same frame when the added blocks disappear
 * in Original, then restore the user's view on exit. Never save a temporary fit as the diagram's view. */
export function ProposalViewport({ drawn }: { drawn: PreviewDelta | null }) {
  const flow = useReactFlow()
  const measured = useNodesInitialized()
  const bounds = useRef<Rect | null>(null)

  useLayoutEffect(() => {
    const before = flow.getViewport()
    return () => {
      void movePassing(() => flow.setViewport(before))
    }
  }, [flow])

  useLayoutEffect(() => {
    const element = flowElement()
    if (!element || !measured) return
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = element
      if (!width || !height) return
      // Wait for the canvas to render the same additions as the panel.
      if (drawn?.addedNodes.some(id => !flow.getNode(id))) return
      if (drawn || !bounds.current) bounds.current = flow.getNodesBounds(flow.getNodes())
      const view = getViewportForBounds(bounds.current, width, height, 0, 1, {
        left: 16, right: 16, top: Math.min(64, height / 3), bottom: 10,
      })
      void movePassing(() => flow.setViewport(view))
    }
    // React Flow can finish measuring nodes inside a ResizeObserver callback. Start observing
    // their parent in the next frame to avoid triggering another resize in the same delivery.
    const observer = new ResizeObserver(fit)
    const frame = requestAnimationFrame(() => observer.observe(element))
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [flow, measured, drawn])
  return null
}
