import type { Model } from '../model/types.ts'
import { useUi } from '../state/ui.ts'

/*
 * The way from a decision check in the review to the decision it names (#1124): the decision is read
 * where it was recorded, so its block or connection is selected as the review selects anything, or
 * nothing is when it was about the drawing itself.
 */

/** Selects, as the review does, what the decision was recorded on: its block, its connection, or nothing when it was about the drawing. */
export function viewDecisionOf(model: Model, decisionId: string): void {
  const target = model.decisions?.find((one) => one.id === decisionId)?.target
  const selection = target !== undefined && model.nodes.some((one) => one.id === target)
    ? { nodes: [target] }
    : target !== undefined && model.edges.some((one) => one.id === target)
      ? { edges: [target] }
      : {}
  useUi.getState().select(selection, { fromReview: true })
}
