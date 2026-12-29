import { useDecisionPopover } from '../decisionPopoverState.ts'
import type { DecisionEdgeKind } from '../decisionEdgeStatus.ts'
import { decisionMarkerPoint, pairedMarkerHitRadius } from '../decisionMarkerSpot.ts'
import type { Route } from '../routing.ts'

/** Quiet SVG marker button loaded lazily with bound-decision checks so FlowEdge stays small at startup (#1125). */
export function DecisionMarkerButton({
  id,
  kind,
  label,
  route,
  hasPairedBadge,
  zoom,
  badgeReach,
}: {
  id: string
  kind: DecisionEdgeKind
  label: string
  route: Route
  hasPairedBadge: boolean
  zoom: number
  badgeReach: number
}) {
  const open = useDecisionPopover((state) => state.popover?.edgeId === id)
  const spot = decisionMarkerPoint(route, hasPairedBadge, zoom)
  const hit = pairedMarkerHitRadius(badgeReach, hasPairedBadge, zoom)
  return (
    <g
      className={`link__decision-marker is-${kind}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? 'decision-popover' : undefined}
      transform={`translate(${spot.x} ${spot.y})`}
      onClick={(event) => {
        event.stopPropagation()
        useDecisionPopover.getState().open(id, event.currentTarget)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          useDecisionPopover.getState().close(id)
          return
        }
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        event.stopPropagation()
        useDecisionPopover.getState().open(id, event.currentTarget)
      }}
    >
      <circle className="link__badge-hit" r={hit} />
      <circle className="link__decision-ring" r="11" />
      {kind === 'violated' ? (
        <>
          <path className="link__decision-shape" d="M0 -9L8.5 7L-8.5 7Z" strokeLinejoin="round" />
          <text y="2">!</text>
        </>
      ) : kind === 'unknown' ? (
        <>
          <path className="link__decision-shape" d="M0 -9L9 0L0 9L-9 0Z" strokeLinejoin="round" />
          <text>?</text>
        </>
      ) : (
        <>
          <circle className="link__decision-shape" r="8" />
          <text>✓</text>
        </>
      )}
    </g>
  )
}
