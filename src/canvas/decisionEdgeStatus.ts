import { previewDatabaseAccess, type DatabaseAccessStanding, type DatabaseAccessUnknownReason, type DatabaseAccessViolation } from '../model/databaseAccess.ts'
import { readDecisionBindings } from '../model/decisionBindings.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { DecisionCheck } from '../rules/decisionCheck.ts'
import { blockName } from '../rules/decisionBindingWords.ts'
import type { Route } from './routing.ts'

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

/** Center-to-center spacing (in canvas units) so adjacent badge and decision marker hit targets never overlap at any zoom. */
export function pairedMarkerOffset(zoom = 1): number {
  return Math.max(26, Math.ceil(36 / Math.max(zoom, 0.25)))
}

/** Hit-circle radius capped below half the paired marker spacing so adjacent taps always hit the intended target. */
export function pairedMarkerHitRadius(baseReach: number, hasPair: boolean, zoom = 1): number {
  return hasPair ? Math.min(baseReach, Math.floor(pairedMarkerOffset(zoom) / 2) - 1) : baseReach
}

/** Picks a canvas position for the decision marker that stays clear of both endpoints and any existing question badge. */
export function decisionMarkerPoint(route: Route, hasBadge: boolean, zoom = 1): { x: number; y: number } {
  const start = route.points[0]
  const end = route.points[route.points.length - 1]
  const mid = midpointOf(route.points)
  const clearOfEnds = (pt: { x: number; y: number }): { x: number; y: number } => {
    if (!start || !end) return pt
    const span = Math.hypot(end.x - start.x, end.y - start.y)
    if (span < 48) return mid
    const dStart = Math.hypot(pt.x - start.x, pt.y - start.y)
    const dEnd = Math.hypot(pt.x - end.x, pt.y - end.y)
    if (dStart < 20 || dEnd < 20) return mid
    return pt
  }

  if (route.badge) {
    const bx = route.badge.x + route.badge.w / 2
    const by = route.badge.y + route.badge.h / 2
    if (!hasBadge) return clearOfEnds({ x: bx, y: by })
    // Place beside the existing badge in screen-aware units so hit regions never overlap.
    const offset = pairedMarkerOffset(zoom)
    const left = { x: bx - offset, y: by }
    const right = { x: bx + offset, y: by }
    if (start && end) {
      const leftClear = Math.min(Math.hypot(left.x - start.x, left.y - start.y), Math.hypot(left.x - end.x, left.y - end.y))
      const rightClear = Math.min(Math.hypot(right.x - start.x, right.y - start.y), Math.hypot(right.x - end.x, right.y - end.y))
      return rightClear >= leftClear ? right : left
    }
    return right
  }

  if (route.label) {
    const lx = route.label.x + route.label.w / 2
    const ly = route.label.y - 16
    return clearOfEnds({ x: lx, y: ly })
  }

  return clearOfEnds({ x: mid.x, y: mid.y - 18 })
}

function midpointOf(points: Route['points']): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 }
  if (points.length === 1) return points[0]!
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
  }
  const half = total / 2
  let seen = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (seen + len >= half && len > 0) {
      const t = (half - seen) / len
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    seen += len
  }
  return points[Math.floor(points.length / 2)]!
}
