import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import { findingKey, type Finding } from '../rules/types.ts'
import { decisionLaterTargetOf, lostRetryEvidenceTest } from './lostRetryEvidence.ts'
import { decisionMatchKeyOf, matchedFindings, openDecisionIds } from './proposedChange.ts'

/** The findings a change between two snapshots settles, adds and makes worse, each listed rather than counted. */
export type FindingChanges = { settled: Finding[]; added: Finding[]; worsened: Finding[] }

/**
 * The findings a change from `base` to `next` settles, adds and makes worse, over every kind of finding: an advisory
 * question is listed beside a proven invariant. All three lists match findings by the same identity (`decisionMatchKeyOf`
 * and `decisionLaterTargetOf`) so retargeting a violating connection or replacing it under a new id keeps its finding
 * identity instead of falsely reporting it as settled or both settled and added. Settled excludes dismissed base
 * findings, findings made uncheckable by dropped retry counts, and bound decision findings left unresolved or violated
 * in `next` (such as `no-applicable-access` when every connection to the database is removed).
 */
export function findingChanges(base: Model, next: Model, packs: readonly PackManifest[]): FindingChanges {
  const baseOpen = new Set(runRules(base, packs).map(findingKey))
  const baseAll = runRules(base, packs, { includeDismissed: true })
  const nextAll = runRules(next, packs, { includeDismissed: true })
  const isUnverified = lostRetryEvidenceTest(base, next, packs, nextAll, { includeDismissed: true })
  const openDecisions = openDecisionIds(next, packs)
  const { settled, added, worsened } = matchedFindings(baseAll, nextAll, decisionMatchKeyOf, decisionLaterTargetOf(base, next))
  return {
    settled: settled.filter((finding) => baseOpen.has(findingKey(finding)) && !isUnverified(finding) && !(finding.decisionBinding && openDecisions.has(finding.decisionBinding.decisionId))),
    added,
    worsened,
  }
}
