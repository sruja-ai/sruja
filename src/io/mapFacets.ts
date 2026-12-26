import { isCheckedStale } from '../model/checked.ts'
import type { DiagramChecked, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Freshness } from './freshness.ts'
import type { ReviewCounts } from './reviewCounts.ts'

/** Three-valued facet state keeping unknown distinct from false (clean). */
export type FacetState = boolean | 'unknown'

/** Facets supported directly by `filterMatches`. */
export type DiagramFacet = 'blocked' | 'changed'

/**
 * Structured review and hygiene facets for one diagram, derived from shared facts.
 * Missing or unreadable inputs, partial deployment reconciliations, and missing packs
 * yield `'unknown'` instead of `false`.
 */
export type DiagramFacets = {
  /** True when any invariant finding exists (proven or unverified), including answered or put-aside ones. */
  blocked: FacetState
  /** True when reviewer-acting changes exist since the last review. */
  changed: FacetState
  /** True when no diagram owner is set on `model.about.owner`. */
  missingOwner: FacetState
  /** True when the last review date is at least 90 days old. */
  stale: FacetState
  /** True when the last deployment reconciliation reported unresolved drift. */
  drift: FacetState
}

/** True when any pack referenced by the diagram is absent or resolved to a different version. */
export function hasMissingPacks(model: Model, packs: readonly PackManifest[]): boolean {
  if (!Array.isArray(model.packs)) return true
  return model.packs.some((ref) => !packs.some((pack) => pack.id === ref.id && (!ref.version || ref.version === pack.version)))
}

function ownerFacetOf(model: Model): FacetState {
  const about = model.about
  if (about === undefined) return true
  if (about === null || typeof about !== 'object' || Array.isArray(about)) return 'unknown'
  const owner = (about as Record<string, unknown>).owner
  if (owner === undefined) return true
  if (typeof owner !== 'string') return 'unknown'
  return owner.trim() === ''
}

function staleFacetOf(checked: DiagramChecked | undefined, nowMs: number): FacetState {
  if (checked === undefined) return 'unknown'
  if (Number.isNaN(Date.parse(checked.at))) return 'unknown'
  return isCheckedStale(checked, nowMs)
}

function driftFacetOf(model: Model): FacetState {
  const deployed = model.deployed
  if (deployed === undefined || deployed === null || typeof deployed !== 'object' || Array.isArray(deployed)) return 'unknown'
  const raw = (deployed as Record<string, unknown>).last
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) return 'unknown'
  const last = raw as Record<string, unknown>
  if (typeof last.unresolved !== 'number' || !Number.isFinite(last.unresolved) || last.unresolved < 0) return 'unknown'
  if (typeof last.partial !== 'boolean') return 'unknown'
  if (last.unresolved > 0) return true
  return last.partial ? 'unknown' : false
}

/** Derives all diagram facets from shared review counts, freshness, and checked status. */
export function diagramFacetsOf(input: {
  model: Model
  packs: readonly PackManifest[]
  counts: ReviewCounts
  freshness: Freshness
  checked: DiagramChecked | undefined
  nowMs?: number
}): DiagramFacets {
  const { model, packs, counts, freshness, checked, nowMs = Date.now() } = input
  const missingPacks = hasMissingPacks(model, packs)
  const hasBlocker = counts.proven + counts.unverified > 0
  const blocked: FacetState = hasBlocker ? true : missingPacks ? 'unknown' : false
  const changed: FacetState =
    freshness.baselineUnreadable || freshness.comparisonUnavailable || freshness.reviewed === 'never'
      ? 'unknown'
      : freshness.changedSince > 0
        ? true
        : missingPacks
          ? 'unknown'
          : false

  return {
    blocked,
    changed,
    missingOwner: ownerFacetOf(model),
    stale: staleFacetOf(checked, nowMs),
    drift: driftFacetOf(model),
  }
}
