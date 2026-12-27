import type { ReactFlowInstance } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import type { Model } from '../model/types.ts'
import type { Finding } from '../rules/types.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import { openFindingProperties } from './reviewFocus.ts'

/**
 * Shows what a question is about on the canvas, picked out as a press on the canvas picks it. In a phone window the review
 * covers the whole canvas, so a press with a pointer puts the review away first, and the bar's Review panel brings it back.
 * The keys keep it: the card they pressed is in the review, and would go with it, the focus with that.
 */
export function showOnCanvas(targetId: string, pressedByPointer: boolean, flow: ReactFlowInstance, model: Model, leaving?: () => void): void {
  const ui = useUi.getState()
  if (pressedByPointer && compactReviewWindow() && ui.panelOpen) {
    ui.togglePanel()
    leaving?.()
  }
  revealTarget(targetId, flow, model, { fromReview: true })
}

/** Opens the way to the properties of what the way is for. Where nothing is picked out on the canvas, the properties would
    open with nothing to show, so the way picks its own out first; the tab is kept, since the way goes on to set it. */
export function openProperties(about: Finding, model: Model): void {
  const edge = model.edges.some((one) => one.id === about.targetId)
  useUi.getState().select(edge ? { edges: [about.targetId] } : { nodes: [about.targetId] }, { keepTab: true })
  openFindingProperties(about)
}
