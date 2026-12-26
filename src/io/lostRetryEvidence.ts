import type { Model, ModelEdge } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'

/*
 * The rules read a missing retry count as 0, so a count that disappears from a file can end a question
 * that nobody answered. These functions tell that apart from a fix.
 */

/** Whether the connection stores a retry count. An explicit 0 is a recorded count. A missing or null one is not. */
export function hasRecordedRetries(edge: Pick<ModelEdge, 'props'>): boolean {
  return edge.props.retries !== undefined && edge.props.retries !== null
}

/** Identifies what a finding asks, apart from its wording and outcome. */
const identityOf = (finding: Finding): string => JSON.stringify([finding.packId, finding.ruleId, finding.targetId, finding.propertyKey ?? null])

/** Returns `after` with each lost retry count put back from `before`, or null when no count was lost. Connections match by id and by the blocks they join. */
function withLostRetriesRestored(before: Model, after: Model): Model | null {
  const earlier = new Map(before.edges.map((edge) => [edge.id, edge]))
  let isRestored = false
  const edges = after.edges.map((edge) => {
    const was = earlier.get(edge.id)
    if (hasRecordedRetries(edge) || was === undefined || !hasRecordedRetries(was) || was.from !== edge.from || was.to !== edge.to) return edge
    isRestored = true
    return { ...edge, props: { ...edge.props, retries: was.props.retries! } }
  })
  return isRestored ? { ...after, edges } : null
}

/**
 * Returns a test for findings of `before`: true when `after` no longer raises the finding, but would
 * with its lost retry counts put back. Such a finding is unverified, not settled. `afterFindings` is
 * what `packs` ask of `after`, with the same `includeDismissed`.
 */
export function lostRetryEvidenceTest(
  before: Model,
  after: Model,
  packs: readonly PackManifest[],
  afterFindings: readonly Finding[],
  options?: { includeDismissed?: boolean },
): (finding: Finding) => boolean {
  const restored = withLostRetriesRestored(before, after)
  if (restored === null) return () => false
  const stillAsked = new Set(afterFindings.map(identityOf))
  const askedWhenRestored = new Set(runRules(restored, packs, options).map(identityOf))
  return (finding) => !stillAsked.has(identityOf(finding)) && askedWhenRestored.has(identityOf(finding))
}
