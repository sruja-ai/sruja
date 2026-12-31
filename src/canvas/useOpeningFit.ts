import type { FitViewOptions, ReactFlowInstance, Viewport } from '@xyflow/react'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { Model } from '../model/types.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { markOverviewLanding, phoneOpensOnOverview, requestedDiagramOnArrival, visitOverview } from '../state/overviewNavigation.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { Presentation } from '../state/ui.ts'
import { useUi } from '../state/ui.ts'
import { READABLE_FIT, ZOOM_LIMITS, diagramWhollyInView, firstFit, fitLinkedBlock, fitViewNow, fitZoomOfWhole, followFromOpening } from './focus.ts'
import { firstFitOptions } from './focus.ts'

/**
 * The first fit of a drawing as the canvas opens, and what stands until it lands. `measuring`: the view is for
 * measuring until the first fit. `linkedPhone`: a phone arriving by a link to one block, which opens on that block.
 * `drewAtOpening`: a drawing was on the canvas as it opened, so its first fit is the canvas's own, in one move.
 */
export function useOpeningFit({
  flow,
  defaultViewport,
  wasSaved,
  model,
  presenting,
  nodesInitialized,
  initialFitOptions,
  setFitAllShown,
}: {
  flow: ReactFlowInstance
  defaultViewport: Viewport
  wasSaved: boolean
  model: Model
  presenting: Presentation | null
  nodesInitialized: boolean
  initialFitOptions: FitViewOptions
  setFitAllShown: Dispatch<SetStateAction<boolean>>
}): { measuring: boolean; linkedPhone: boolean; drewAtOpening: boolean } {
  const [linkedPhone] = useState(() => !presenting && compactReviewWindow() && requestedDiagramOnArrival())
  // The initial viewport is for measuring. Reveal the blocks after their first fit.
  const [measuring, setMeasuring] = useState(() => !wasSaved && model.nodes.length > 0)
  // Whether the drawing was on the canvas when it opened. Then its first fit is the canvas's own, in one move (firstFit below),
  // and not the canvas library's, which lays the top of a tall drawing under what stands at the head of the canvas and would
  // need a second move to mend: a drawing that arrives in a canvas that opened empty is still fitted by the library.
  const [drewAtOpening] = useState(() => model.nodes.length > 0)

  // React Flow clamps the initial viewport to the manual zoom range. Restore smaller saved fits before checking visibility.
  // `fresh` says whether what opens has no view of its own, so it opens on a fit: asked once, at the arrival.
  const opening = useRef({ flow, saved: wasSaved ? defaultViewport : null, fresh: !wasSaved, ids: model.nodes.map((node) => node.id) })
  useEffect(() => {
    const { flow, saved, ids } = opening.current
    if (saved && saved.zoom < ZOOM_LIMITS.min) void flow.setViewport(saved)
    followFromOpening(flow, ids, saved !== null)
  }, [])

  // A drawing that opens with no view of its own is fitted whole, and the fit's zoom is measured once the blocks stand on
  // the page. Under the readable line, the desk floor of a first fit has left part of the drawing outside: on a phone the
  // overview says what the system is for instead, at full size, the drawing one switch away; a deep link that names one
  // block (`&b=`) is brought to that block at a readable size; and on a desk a word over the canvas offers the whole
  // drawing. A view the person saved is theirs, and none of this takes it from them.
  useEffect(() => {
    if (!opening.current.fresh) return
    // A canvas that opened empty is left to the canvas library, whose fitView prop fits the drawing when it arrives. The
    // canvas's own first fit is for a drawing on the canvas at opening, measured a frame in: the two never both run.
    if (!drewAtOpening) {
      opening.current.fresh = false
      return
    }
    if (!nodesInitialized) return
    // Measured a frame in, on the page as it settled, the way a block chosen from search is.
    const frame = requestAnimationFrame(() => {
      opening.current.fresh = false
      // The first fit, before the drawing is shown and in one move: a view moved after its first fit looks like a jump.
      if (!linkedPhone) firstFit(flow, initialFitOptions)
      setMeasuring(false)
      const zoom = fitZoomOfWhole(flow)
      if (zoom === null) return
      if (linkedPhone && zoom >= READABLE_FIT) fitViewNow(flow, firstFitOptions(false))
      if (zoom >= READABLE_FIT) return
      const ui = useUi.getState()
      if (phoneOpensOnOverview()) {
        markOverviewLanding(useDiagrams.getState().id)
        visitOverview('home')
        return
      }
      const linked = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : undefined
      if (compactReviewWindow() && linked !== undefined) fitLinkedBlock(flow, linked)
      else if (ui.presenting === null && (!compactReviewWindow() || linkedPhone)) {
        if (compactReviewWindow()) fitViewNow(flow, firstFitOptions(false, false))
        if (!diagramWhollyInView(flow)) setFitAllShown(true)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [nodesInitialized, flow, linkedPhone, initialFitOptions, drewAtOpening, setFitAllShown])

  return { measuring, linkedPhone, drewAtOpening }
}
