import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { deltaCountOf, deltaSince, readSnapshot, reviewBaselineOf } from './reviewDelta.ts'

/*
 * Freshness (roadmap #174): never reviewed, last reviewed by whom and when, what has changed since
 * that review, and what the last deployment comparison saw — the four answers the map and the dossier
 * read. Age stays a reminder of its own (see `isCheckedStale`); a recent edit, an import that did not go through, or a
 * clean partial comparison never certifies a drawing or refreshes its review.
 */

/** The freshness of one drawing, in the four answers a reviewer asks. */
export type Freshness = {
  reviewed: 'never' | { by: string; at: string }
  /** How many reviewer-acting changes stand between the baseline and the live drawing. 0 when it matches. */
  changedSince: number
  /** True when the drawing says checked but this version holds no baseline to compare against. */
  comparisonUnavailable?: boolean
  /** True when a baseline is there but cannot be read, so nothing can be compared against it. */
  baselineUnreadable?: boolean
  /** What the last reconciliation of a deployed snapshot saw (roadmap #171), when there was one. */
  deployment?: { at: string; unresolved: number; partial: boolean }
}

/** Counts what a reviewer would act on between the baseline and the live drawing — the same number
    the review panel says, a rule switch included (the PR-200 review caught the two disagreeing). */
export function changesSinceReviewOf(modelLike: Model, packs: readonly PackManifest[]): number {
  const baseline = reviewBaselineOf(modelLike)
  if (baseline === undefined) return 0
  return deltaCountOf(deltaSince(baseline.snapshot, modelLike, packs))
}

/** The freshness of one drawing. Pure; asks the packs so the question count is the review's own. */
export function freshnessOf(modelLike: Model, packs: readonly PackManifest[]): Freshness {
  const baseline = reviewBaselineOf(modelLike)
  // A baseline that cannot be read is not the same as no changes: it is no comparison at all.
  const unreadable = baseline !== undefined && readSnapshot(baseline.snapshot) === undefined
  const unavailable = modelLike.checked !== undefined && baseline === undefined
  // The baseline is a review's own record: where the checked date is missing, its name and date stand.
  const reviewed =
    modelLike.checked !== undefined
      ? { by: modelLike.checked.by, at: modelLike.checked.at }
      : baseline !== undefined
        ? { by: baseline.by, at: baseline.at }
        : 'never'
  return {
    reviewed,
    changedSince: unavailable || unreadable ? 0 : changesSinceReviewOf(modelLike, packs),
    ...(unavailable ? { comparisonUnavailable: true } : {}),
    ...(unreadable ? { baselineUnreadable: true } : {}),
    ...(modelLike.deployed?.last !== undefined ? { deployment: modelLike.deployed.last } : {}),
  }
}

/** The freshness in words, so colour is never the only way to read it (roadmap #174). */
export function freshnessWords(fresh: Freshness): string[] {
  const words: string[] = []
  words.push(fresh.reviewed === 'never' ? 'Never reviewed' : `Reviewed by ${fresh.reviewed.by} on ${fresh.reviewed.at}`)
  if (fresh.baselineUnreadable) words.push('Comparison unavailable', 'the saved review could not be read')
  else if (fresh.comparisonUnavailable) words.push('Comparison unavailable')
  else words.push(fresh.changedSince === 0 ? 'no changes since review' : `${fresh.changedSince} change${fresh.changedSince === 1 ? '' : 's'} since review`)
  if (fresh.deployment !== undefined) {
    words.push(
      `snapshot ${fresh.deployment.at}: ${fresh.deployment.unresolved} unresolved${fresh.deployment.partial ? ', partial file' : ''}`,
    )
    if (fresh.deployment.partial) words.push('a partial file cannot certify the drawing')
  }
  return words
}
