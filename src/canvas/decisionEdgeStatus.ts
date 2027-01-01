import { previewDatabaseAccess, type DatabaseAccessStanding, type DatabaseAccessUnknownReason, type DatabaseAccessViolation } from '../model/databaseAccess.ts'
import { readDecisionBindings } from '../model/decisionBindings.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { DecisionCheck } from '../rules/decisionCheck.ts'
import { blockName } from '../rules/decisionBindingWords.ts'
import { decisionMarkerPoint, pairedMarkerHitRadius } from './decisionMarkerSpot.ts'
export { decisionMarkerPoint, pairedMarkerHitRadius, pairedMarkerOffset } from './decisionMarkerSpot.ts'

/*
 * Quiet canvas markers for bound database access decisions (#1125). Reads #1124's DecisionCheck
 * synchronously with no network or model calls. Distinguishes a proven violation, an unknown
 * check with its actual reason, and a clean drawing where at least one decision was checked.
 */

export type DecisionEdgeKind = 'violated' | 'unknown' | 'allowed'

export type DecisionEdgeMarker = {
  kind: DecisionEdgeKind
  /** Total distinct decision findings/entries on this edge (violations + unknowns). */
  count: number
  /** Accessible label for mouse, touch, and keyboard users. */
  label: string
  /** Lazy geometry and render helpers carried with the marker so FlowEdge stays tiny at startup. */
  place?: (route: import('./routing.ts').Route, hasBadge: boolean, zoom: number) => { x: number; y: number }
  hitRadius?: (baseReach: number, hasPair: boolean, zoom: number) => number
  render?: (id: string, route: import('./routing.ts').Route, hasPairedBadge: boolean, badgeReach: number) => import('react').ReactNode
}

export type DecisionEdgeUnknown = DecisionCheck['edgeUnknowns'][number]

export type DecisionEdgeDetail = {
  edgeId: string
  kind: DecisionEdgeKind
  violations: DatabaseAccessViolation[]
  unknowns: DecisionEdgeUnknown[]
  /** Binding ids where this edge is an allowed direct access. */
  allowedDecisionIds: string[]
  /** Decision checks on the rest of the drawing that could not be settled as a whole. */
  otherUnresolvedCount: number
  /** Total readable decision bindings checked in this drawing. */
  checkedDecisions: number
  /** Human-readable status headline using text alongside any icon/color. */
  headline: string
}

const SHORT_UNKNOWN_LABELS: Partial<Record<DatabaseAccessUnknownReason, string>> = {
  'connection-unclassified': 'connection type not set',
  'direction-ambiguous': 'ambiguous direction',
  'caller-not-found': 'missing mapping',
  'edge-id-duplicated': 'duplicate connection ID',
  'node-duplicated': 'duplicate block ID',
  'decision-not-found': 'missing mapping',
  'service-not-found': 'missing mapping',
  'database-not-found': 'missing mapping',
  'decision-not-accepted': 'decision not accepted',
  'decision-superseded': 'decision superseded',
}

/** Short label for an unknown reason, paired with the full plain-language sentence inside the popover. */
export function shortUnknownLabel(reason: DatabaseAccessUnknownReason): string {
  return SHORT_UNKNOWN_LABELS[reason] ?? 'missing mapping'
}

/** Plain-language summary when a drawing's bound decisions hold with no conflicts or unknowns. */
export function cleanDecisionHeadline(decisionCount: number): string {
  return `No conflict in this drawing · ${decisionCount} ${decisionCount === 1 ? 'decision' : 'decisions'} checked · code unverified`
}

/** Label for an allowed edge: only claim the whole drawing is clean when `standing === 'holds'`. */
export function allowedEdgeHeadline(standing: DatabaseAccessStanding, decisionCount: number): string {
  return standing === 'holds' ? cleanDecisionHeadline(decisionCount) : 'Allowed by decision · other checks open · code unverified'
}

/** Computes the status headline for a single edge's decision popover. */
export function decisionEdgeHeadline(
  kind: DecisionEdgeKind,
  unknowns: readonly DecisionEdgeUnknown[],
  checkedDecisions: number,
  standing: DatabaseAccessStanding = 'holds',
): string {
  if (kind === 'violated') return 'Violates a decision'
  if (kind === 'unknown') {
    const first = unknowns[0]
    return `Unknown · ${first ? shortUnknownLabel(first.reason) : 'missing mapping'}`
  }
  return allowedEdgeHeadline(standing, checkedDecisions)
}

/** Maps each edge that touches a readable bound decision to its quiet canvas marker. */
export function decisionEdgeMarkersOf(
  model: Model,
  check: DecisionCheck,
  packs?: readonly PackManifest[],
): Map<string, DecisionEdgeMarker> {
  const markers = new Map<string, DecisionEdgeMarker>()
  if (check.records === 0) return markers

  const violationCounts = new Map<string, number>()
  for (const one of check.violations) violationCounts.set(one.edgeId, (violationCounts.get(one.edgeId) ?? 0) + 1)

  const unknownCounts = new Map<string, { count: number; reason: DatabaseAccessUnknownReason }>()
  for (const one of check.edgeUnknowns) {
    const prev = unknownCounts.get(one.edgeId)
    unknownCounts.set(one.edgeId, { count: (prev?.count ?? 0) + 1, reason: prev?.reason ?? one.reason })
  }

  for (const [edgeId, count] of violationCounts) {
    const unknown = unknownCounts.get(edgeId)
    const total = count + (unknown?.count ?? 0)
    markers.set(edgeId, {
      kind: 'violated',
      count: total,
      place: decisionMarkerPoint,
      hitRadius: pairedMarkerHitRadius,
      label: unknown
        ? `Violates ${count} ${count === 1 ? 'decision' : 'decisions'} and ${unknown.count} unknown. Explain decision conflict.`
        : `Violates a decision${count > 1 ? ` (${count})` : ''}. Explain decision conflict.`,
    })
  }

  for (const [edgeId, { count, reason }] of unknownCounts) {
    if (markers.has(edgeId)) continue
    markers.set(edgeId, {
      kind: 'unknown',
      count,
      place: decisionMarkerPoint,
      hitRadius: pairedMarkerHitRadius,
      label: `Unknown · ${shortUnknownLabel(reason)}. Explain decision check.`,
    })
  }

  // Allowed direct accesses get a quiet neutral marker so engineers can verify coverage on the canvas.
  if (check.allowed > 0) {
    const { bindings } = readDecisionBindings(model.decisionBindings)
    for (const binding of bindings) {
      const preview = previewDatabaseAccess(model, '', binding, packs)
      for (const one of preview.coverage) {
        if (one.standing !== 'allowed' || markers.has(one.edgeId)) continue
        markers.set(one.edgeId, {
          kind: 'allowed',
          count: 1,
          place: decisionMarkerPoint,
          hitRadius: pairedMarkerHitRadius,
          label: `${allowedEdgeHeadline(check.standing, check.records)}. Inspect decision check.`,
        })
      }
    }
  }

  return markers
}

/** Full structured details for the anchored popover on one edge, or null if no bound decision applies to it. */
export function decisionEdgeDetailOf(
  model: Model,
  edgeId: string,
  check: DecisionCheck,
  packs?: readonly PackManifest[],
): DecisionEdgeDetail | null {
  if (check.records === 0 && check.unresolved.length === 0) return null
  const violations = check.violations.filter((one) => one.edgeId === edgeId)
  const unknowns = check.edgeUnknowns.filter((one) => one.edgeId === edgeId)
  const allowedDecisionIds: string[] = []
  if (check.allowed > 0) {
    const { bindings } = readDecisionBindings(model.decisionBindings)
    for (const binding of bindings) {
      const preview = previewDatabaseAccess(model, '', binding, packs)
      if (preview.coverage.some((one) => one.edgeId === edgeId && one.standing === 'allowed')) {
        allowedDecisionIds.push(binding.decisionId)
      }
    }
  }
  if (violations.length === 0 && unknowns.length === 0 && allowedDecisionIds.length === 0) return null
  const kind: DecisionEdgeKind = violations.length > 0 ? 'violated' : unknowns.length > 0 ? 'unknown' : 'allowed'
  const otherUnresolvedCount = check.unresolved.filter((one) => one.edgeId === undefined).length
  return {
    edgeId,
    kind,
    violations,
    unknowns,
    allowedDecisionIds,
    otherUnresolvedCount,
    checkedDecisions: check.records,
    headline: decisionEdgeHeadline(kind, unknowns, check.records, check.standing),
  }
}

/** Formats conflicting endpoints using disambiguated names when two blocks share a display name. */
export function conflictEndpointsText(model: Pick<Model, 'nodes'>, violation: DatabaseAccessViolation): string {
  return `${blockName(model, violation.callerId)} → ${blockName(model, violation.databaseId)}`
}
