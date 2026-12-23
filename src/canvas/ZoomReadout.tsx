import { useReactFlow, useViewport } from '@xyflow/react'
import { cameraTime } from '../state/playback.ts'

/**
 * The current zoom level beside the zoom buttons; pressing it resets the view to 100 %.
 * Clicking it leaves "follow whole diagram" mode, matching the manual zoom buttons beside it.
 */
export function ZoomReadout({ onReset }: { onReset: () => void }) {
  const { zoom } = useViewport()
  const flow = useReactFlow()
  const percent = Math.round(zoom * 100)

  return (
    <button
      type="button"
      className="react-flow__controls-button canvas__zoom-readout"
      aria-label={`Zoom ${percent}%. Reset to 100%`}
      title="Reset zoom to 100%"
      onClick={() => {
        onReset()
        void flow.zoomTo(1, { duration: cameraTime(200) })
      }}
    >
      {percent}%
    </button>
  )
}
