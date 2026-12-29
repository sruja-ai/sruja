import { ViewportPortal, useViewportStore } from '@xyflow/react'
import { useUi } from '../state/ui.ts'

/**
 * Alignment guide lines shown while dragging blocks across the canvas.
 * Drawn in world coordinates inside React Flow's viewport portal so lines stay crisp at any zoom.
 */
export function SnapGuides() {
  const guides = useUi((state) => state.snapGuides)
  const zoom = useViewportStore((state) => state.transform[2])
  if (guides.length === 0) return null

  const scale = 1 / Math.max(zoom, 0.05)
  const pad = 16 * scale

  return (
    <ViewportPortal>
      <svg className="snap-guides" aria-hidden="true">
        {guides.map((guide, index) =>
          guide.axis === 'x' ? (
            <line
              key={index}
              className="snap-guide"
              x1={guide.at}
              y1={guide.from - pad}
              x2={guide.at}
              y2={guide.to + pad}
              style={{ strokeWidth: scale, strokeDasharray: `${4 * scale} ${3 * scale}` }}
            />
          ) : (
            <line
              key={index}
              className="snap-guide"
              x1={guide.from - pad}
              y1={guide.at}
              x2={guide.to + pad}
              y2={guide.at}
              style={{ strokeWidth: scale, strokeDasharray: `${4 * scale} ${3 * scale}` }}
            />
          ),
        )}
      </svg>
    </ViewportPortal>
  )
}
