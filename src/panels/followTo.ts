import type { ReactFlowInstance } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/**
 * Opens the diagram a question is asked in and, once its blocks are on the page, looks at the one
 * the question is about. The opening is the browser's own: one entry pushed, as any move of the
 * person's own is, and no step of undo. Another ask may take this one's place, or the diagram may
 * be gone by the time the landing settles; then nothing is looked at.
 */
export async function followTo(diagramId: string, targetId: string, flow: ReactFlowInstance): Promise<void> {
  await useDiagrams.getState().open(diagramId, { pick: targetId })
  if (useDiagrams.getState().id !== diagramId) return
  // The landing picks the block, which would open its properties; the review stays on show, the way
  // it does when a card is followed within one diagram.
  useUi.getState().showReview()
  // The blocks are drawn after the landing, so the view is moved on the turn after it.
  requestAnimationFrame(() => {
    if (useDiagrams.getState().id !== diagramId) return
    revealTarget(targetId, flow, useDiagram.getState().model, { fromReview: true })
  })
}
