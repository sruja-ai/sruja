import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect } from 'react'
import { cameraTime, enterDiagram, goingInto, useStage } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { fitViewNow, fullyOnScreen, roomFor, withoutZoomingIn, FIT_ROOM, STEP_VIEW, WHOLE_VIEW, withFootRoom } from './focus.ts'

/** How long the view rests on a block before the presentation goes into the diagram it opens: the time the camera takes to close in, and a moment on the block itself. */
const INTO_HOLD = 1100

/**
 * The camera while a presentation is on: each step fills the view with what it lights, the presenter can turn the
 * following off, and a step that goes into the diagram a block opens first closes in on the block, then shows it.
 */
export function usePresentationCamera(flow: ReactFlowInstance): void {
  const presenting = useUi((state) => state.presenting)
  const followCamera = useUi((state) => state.followCamera)
  // The step of a flow on show: the one being presented, or the one chosen in the Flows tab.
  const stage = useStage()
  const model = useDiagram((state) => state.model)

  // While presenting, the camera follows: each step fills the view with what it lights, and a frame that shows the
  // whole diagram fits all of it. The first frame comes just as the canvas has been given the whole window, so the
  // fit is made against the canvas as it is sized then, and not as it was a frame before. The presenter can turn
  // following off. A step only previewed in the editor is brought into view when it is off screen, and without the
  // zoom changing.
  useEffect(() => {
    if (!stage) return
    // A step that goes into the diagram a block opens closes in on that block alone, whoever else it lights.
    const into = presenting ? goingInto(presenting, stage) : null
    const lit = stage.frame.whole ? [] : into ? [into] : [...stage.frame.lit]

    if (presenting) {
      if (!followCamera) return
      fitViewNow(flow, roomFor(lit.length === 0 ? { ...WHOLE_VIEW, duration: cameraTime(450) } : { ...STEP_VIEW, nodes: lit.map((id) => ({ id })), duration: cameraTime(450) }))
      return
    }

    if (lit.length === 0) {
      if (!fullyOnScreen(flow, model.nodes.map((node) => node.id), 24)) void flow.fitView({ padding: withFootRoom(FIT_ROOM), ...withoutZoomingIn(flow.getZoom()), duration: cameraTime(300) })
      return
    }
    if (!fullyOnScreen(flow, lit, 120)) void flow.fitView({ nodes: lit.map((id) => ({ id })), padding: withFootRoom(120), ...withoutZoomingIn(flow.getZoom()), duration: cameraTime(350) })
  }, [stage, presenting, followCamera, flow, model.nodes])

  // A step that goes into the diagram a block opens first closes in on the block, and then that diagram is shown. A step marked to go in, but
  // whose block opens nothing kept here, only lights the block. Coming back to such a step goes in again, unless the presenter brought
  // the talk back from it and the presentation has not left the step since.
  const into = presenting && stage ? goingInto(presenting, stage) : null
  useEffect(() => {
    if (!into) return
    const going = setTimeout(() => void enterDiagram(into, 'step'), cameraTime(INTO_HOLD))
    return () => clearTimeout(going)
  }, [into])
}
