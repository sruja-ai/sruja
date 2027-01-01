import type { PreviewDelta } from '../canvas/previewDelta.ts'

/**
 * The key to the marks a previewed proposal leaves on the canvas: how much Accept would add and how much it would
 * take away, each with the mark it is drawn with. A retargeted connection counts once in each, since its old route
 * goes and its new one comes.
 */
export function ProposalLegend({ delta }: { delta: PreviewDelta }) {
  const added = delta.addedNodes.length + delta.addedEdges.length + delta.retargeted.length
  const removed = delta.removedNodes.length + delta.removedEdges.length + delta.retargeted.length
  return (
    <div className="proposal-legend" role="group" aria-label={`Proposal preview: ${added} added, ${removed} removed`}>
      <span className="proposal-legend__lead">If accepted</span>
      <span className="proposal-legend__item">
        <span className="proposal-legend__swatch block--preview-added" aria-hidden="true" />
        {added} added
      </span>
      <span className="proposal-legend__item">
        <span className="proposal-legend__swatch block--preview-removed" aria-hidden="true" />
        {removed} removed
      </span>
    </div>
  )
}
