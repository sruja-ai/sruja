import './banner.css'
import { useDiagram } from '../state/store.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { openFlowOf, recordBackUp, stopRecording } from '../state/playback.ts'
import { useUi } from '../state/ui.ts'
import { useBannerPosition } from './useBannerPosition.ts'

/** Says what a click on the canvas does while recording, and offers the way out. */
export function RecordingBanner() {
  const { attach, position } = useBannerPosition()
  const flowId = useUi((state) => state.flowId)
  const recordingContext = useUi((state) => state.recordingContext)
  const diagramName = useDiagrams((state) => state.name)
  const liveFlow = useDiagram((state) => openFlowOf(state.model, flowId))
  const away = recordingContext !== null && recordingContext.stack.length > 0
  const homeFlow = away ? diagramsKept().find((own) => own.id === recordingContext.homeId)?.model.flows?.find((own) => own.id === recordingContext.flowId) : undefined
  if (!away && liveFlow?.brief) return position(
    <div className="canvas-banner" role="status" ref={attach}>
      <span className="canvas-banner__text">Choose blocks or a connection.</span>
      <button type="button" className="button" onClick={() => {
        useUi.getState().setRecording(false)
        useUi.setState({ panelOpen: true, tab: 'flows' })
      }}>Finish focus</button>
    </div>
  )
  return position(
    <div className="canvas-banner" role="status" ref={attach}>
      <span className="canvas-banner__dot" aria-hidden="true" />
      <span className="canvas-banner__text">
        Recording <strong>{away ? (homeFlow?.name ?? recordingContext.homeName) : liveFlow?.name}</strong>
        {away ? <> inside <strong>{diagramName}</strong></> : null}. Click blocks in the order things happen. Hold Shift for a step that happens at the same time as the last.
      </span>
      {away && (
        <button type="button" className="button" onClick={() => void recordBackUp()}>
          Back up
        </button>
      )}
      <button type="button" className="button button--primary" onClick={() => void stopRecording()}>
        Stop recording
      </button>
    </div>
  )
}
