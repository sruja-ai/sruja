import type { ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useRef } from 'react'
import { cameraTime, enterDiagram, goingInto, useStage } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { feet, flowElement } from './overlays.ts'
import { usePresentFocus } from './presentFocus.ts'
import { fitViewNow, fullyOnScreen, roomFor, fitWithoutZoomingIn, FIT_ROOM, STEP_VIEW, WHOLE_VIEW } from './focus.ts'

/** How long the view rests on a block before the presentation goes into the diagram it opens: the time the camera takes to close in, and a moment on the block itself. */
const INTO_HOLD = 1100

/** Manual framing is useful as long as a step still has a visible subject. */
function visibleSubject(flow: ReactFlowInstance, ids: string[]): boolean {
  const canvas = flowElement()
  if (!canvas || !ids.length) return true
  const { x, y, zoom } = flow.getViewport()
  const covers = feet()
  return ids.some(id => {
    const box = flow.getNodesBounds([id])
    if (!box.width || !box.height) return false
    const cx = x + (box.x + box.width / 2) * zoom
    const cy = y + (box.y + box.height / 2) * zoom
    return cx >= 0 && cx < canvas.clientWidth && cy >= 0 && cy < canvas.clientHeight &&
      !covers.some(r => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h)
  })
}

/**
 * The camera while a presentation is on: each step fills the view with what it lights, the presenter can turn the
 * following off, and a step that goes into the diagram a block opens first closes in on the block, then shows it.
 */
export function usePresentationCamera(flow: ReactFlowInstance): void {
  const presenting = useUi((state) => state.presenting)
  const followCamera = useUi((state) => state.followCamera)
  // Whether the presenter has asked for the whole architecture instead of the steps' own part of the diagram.
  const fullView = usePresentFocus((state) => state.full)
  // The step of a flow on show: the one being presented, or the one chosen in the Flows tab.
  const stage = useStage()
  const model = useDiagram((state) => state.model)
  // Whether the whole architecture was on when the camera last asked for the view, so a flip of the toggle is seen
  // once. It is read at the first render, so a canvas mounted while the whole is on asks nothing by itself.
  const asked = useRef(fullView)

  /** Fits the view to the step of a talk on show: what it lights fills the view, or the whole diagram where the step shows all of it. */
  const fitStepOnShow = useCallback((duration: number) => {
    if (!stage || !presenting) return
    // A step that goes into the diagram a block opens closes in on that block alone, whoever else it lights.
    const into = goingInto(presenting, stage)
    // The whole architecture the presenter asked for is fitted as a whole, as a frame that shows it whole is.
    const lit = stage.frame.whole || fullView ? [] : into ? [into] : [...stage.frame.lit]
    fitViewNow(flow, roomFor(lit.length === 0 ? { ...WHOLE_VIEW, duration } : { ...STEP_VIEW, nodes: lit.map((id) => ({ id })), duration }))
  }, [stage, presenting, fullView, flow])

  // While presenting, the camera follows: each step fills the view with what it lights, and a frame that shows the
  // whole diagram fits all of it. The first frame comes just as the canvas has been given the whole window, so the
  // fit is made against the canvas as it is sized then, and not as it was a frame before. The presenter can turn
  // following off. A step only previewed in the editor is brought into view when it is off screen, and without the
  // zoom changing.
  useEffect(() => {
    if (!stage) return
    if (presenting) {
      // An explicit view change still fits the diagram when automatic following is off.
      const switched = asked.current !== fullView
      asked.current = fullView
      if (followCamera || switched) fitStepOnShow(cameraTime(450))
      else if (!fullView && !stage.frame.whole) {
        const subjects = stage.frame.lit.size ? [...stage.frame.lit] : [...stage.frame.down]
        if (!visibleSubject(flow, subjects)) {
          fitViewNow(flow, roomFor({ ...STEP_VIEW, nodes: subjects.map(id => ({ id })), duration: 0 }))
        }
      }
      return
    }

    const lit = stage.frame.whole ? [] : [...stage.frame.lit]
    if (lit.length === 0) {
      if (!fullyOnScreen(flow, model.nodes.map((node) => node.id), 24)) fitWithoutZoomingIn(flow, cameraTime(300), FIT_ROOM)
      return
    }
    if (!fullyOnScreen(flow, lit, 120)) fitWithoutZoomingIn(flow, cameraTime(350), 120, lit)
  }, [stage, presenting, followCamera, fullView, flow, model.nodes, fitStepOnShow])

  // The canvas changes size under a talk as well: the window is made shorter, a phone turns, or the talk leaves the whole
  // screen. The canvas's own observer of its size leaves the camera to the talk, so the talk follows the change here.
  // Without it a step fitted on the taller canvas kept its place while the bar moved up with the smaller one, and a block
  // lit at the foot stood behind the bar. The step on show is fitted again in the canvas as it is sized now, as the whole
  // diagram is fitted again outside a talk; a presenter who turned following off keeps the camera.
  useEffect(() => {
    if (!presenting || !followCamera || typeof ResizeObserver === 'undefined') return
    // The element the fit is made against, as fitViewNow reads it.
    const element = document.querySelector<HTMLElement>('.react-flow')
    if (!element) return
    const seen = { w: element.clientWidth, h: element.clientHeight }
    const observer = new ResizeObserver(() => {
      const before = { ...seen }
      seen.w = element.clientWidth
      seen.h = element.clientHeight
      if (before.w === seen.w && before.h === seen.h) return
      fitStepOnShow(cameraTime(250))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [presenting, followCamera, fitStepOnShow])

  // A new presentation starts focused. Keep the choice across steps and nested diagrams.
  const active = presenting !== null
  useEffect(() => {
    if (!active) usePresentFocus.getState().showFull(false)
  }, [active])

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
