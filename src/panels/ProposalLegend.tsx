import { useProposalPreview } from '../state/proposalPreview.ts'

/**
 * The key to the marks a previewed proposal leaves on the canvas: how much Accept would add and how much it would
 * take away, each with the mark it is drawn with. A retargeted connection counts once in each, since its old route
 * goes and its new one comes. Draws nothing while no proposal is previewed.
 */
export function ProposalLegend() {
  const delta = useProposalPreview((state) => state.delta)
  if (!delta) return null
  const added = delta.addedNodes.length + delta.addedEdges.length + delta.retargeted.length
  const removed = delta.removedNodes.length + delta.removedEdges.length + delta.retargeted.length
  return (
    <div className="proposal-legend" role="group" aria-label={`Proposal preview: ${added} added, ${removed} removed`}>
      <span className="proposal-legend__lead">If accepted</span>
      <span className="proposal-legend__item">
        <span className="proposal-legend__swatch block--preview-added" aria-hidden="true" />
        {added} {added === 1 ? 'element' : 'elements'} added
      </span>
      <span className="proposal-legend__item">
        <span className="proposal-legend__swatch block--preview-removed" aria-hidden="true" />
        {removed} {removed === 1 ? 'element' : 'elements'} removed
      </span>
    </div>
  )
}
