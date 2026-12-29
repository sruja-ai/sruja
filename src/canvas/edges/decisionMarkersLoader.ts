import { createElement } from 'react'
import type { Model } from '../../model/types.ts'
import type { PackManifest } from '../../packs/types.ts'
import { decisionCheckOf } from '../../rules/decisionCheck.ts'
import { decisionEdgeMarkersOf, type DecisionEdgeMarker } from '../decisionEdgeStatus.ts'
import { DecisionMarkerButton } from './DecisionMarkerButton.tsx'

/** Single lazy entry point for bound-decision edge markers so cold-start JS and CSS pay nothing without bindings. */
export function buildDecisionMarkers(model: Model, packs?: readonly PackManifest[]): Map<string, DecisionEdgeMarker> {
  const raw = decisionEdgeMarkersOf(model, decisionCheckOf(model, '', packs), packs)
  const map = new Map<string, DecisionEdgeMarker>()
  for (const [id, marker] of raw) {
    map.set(id, {
      ...marker,
      render: (edgeId, route, hasPairedBadge, badgeReach) =>
        createElement(DecisionMarkerButton, { id: edgeId, kind: marker.kind, label: marker.label, route, hasPairedBadge, badgeReach }),
    })
  }
  return map
}
