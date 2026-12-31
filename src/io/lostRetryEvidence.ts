import type { Model, ModelEdge } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import { retryBound, type Finding } from '../rules/types.ts'

/*
 * The rules read a missing retry count as 0, so a count that disappears from a file can end a question
 * that nobody answered. These functions tell that apart from a fix.
 */

/** Whether the connection stores a retry count. An explicit 0 is a recorded count. A missing or null one is not. */
export function hasRecordedRetries(edge: Pick<ModelEdge, 'props'>): boolean {
  return edge.props.retries !== undefined && edge.props.retries !== null
}

/** Connections of two versions that can be the same one. More than one on either side means which is which is unknown. */
type ConnectionMatch = { earlier: ModelEdge[]; later: ModelEdge[] }

/**
 * Matches connections by id where they still join the same blocks. The rest, such as those an import
 * numbered afresh, are matched by the blocks they join, with parallel ones kept together in one match.
 */
export function matchConnections(before: Pick<Model, 'edges'>, after: Pick<Model, 'edges'>): ConnectionMatch[] {
  const matches: ConnectionMatch[] = []
  const earlierById = new Map(before.edges.map((edge) => [edge.id, edge]))
  const matchedIds = new Set<string>()
  const byBlocks = new Map<string, ConnectionMatch>()
  const matchBetween = (edge: ModelEdge): ConnectionMatch => {
    const key = JSON.stringify([edge.from, edge.to])
    const match = byBlocks.get(key) ?? { earlier: [], later: [] }
    byBlocks.set(key, match)
    return match
  }
  for (const edge of after.edges) {
    const was = earlierById.get(edge.id)
    if (was !== undefined && was.from === edge.from && was.to === edge.to) {
      matches.push({ earlier: [was], later: [edge] })
      matchedIds.add(edge.id)
    } else matchBetween(edge).later.push(edge)
  }
  for (const edge of before.edges) if (!matchedIds.has(edge.id)) matchBetween(edge).earlier.push(edge)
  return [...matches, ...byBlocks.values()].filter((match) => match.earlier.length > 0 && match.later.length > 0)
}

/** Maps each uniquely identifiable directed connection from `before` to its id in `after`. */
function connectionIdMap(before: Pick<Model, 'edges'>, after: Pick<Model, 'edges'>): Map<string, string> {
  const ids = new Map<string, string>()
  for (const { earlier, later } of matchConnections(before, after)) {
    if (earlier.length === 1 && later.length === 1) ids.set(earlier[0]!.id, later[0]!.id)
  }
  return ids
}

/** A retry finding survives an import only when the same directed connection is identifiable.
 * A reused ID on another route must not hide a new blocker. Other rules keep their own ID semantics. */
export function laterTargetOf(before: Model, after: Model): (finding: Finding) => string | null {
  const ids = connectionIdMap(before, after)
  return (finding) => finding[retryBound] === undefined ? finding.targetId : ids.get(finding.targetId) ?? null
}

/**
 * Like `laterTargetOf`, and also maps non-retry findings across an identical directed access that changed edge id
 * (so replacing a connection under a new id does not appear both settled and added).
 */
export function decisionLaterTargetOf(before: Model, after: Model): (finding: Finding) => string | null {
  const ids = connectionIdMap(before, after)
  return (finding) => {
    if (finding[retryBound] !== undefined) return ids.get(finding.targetId) ?? null
    return ids.get(finding.targetId) ?? finding.targetId
  }
}

/** Returns `after` with the lost retry counts of these matches put back, or `after` itself when none was lost. */
function restoreRetries(after: Model, matches: readonly ConnectionMatch[]): Model {
  const lost = new Map<string, number>()
  for (const { earlier, later } of matches) {
    const counts = earlier.filter(hasRecordedRetries).map((edge) => Number(edge.props.retries))
    if (counts.length === 0) continue
    // Where parallel connections leave open which one had which count, any of them can have had the largest.
    for (const edge of later) if (!hasRecordedRetries(edge)) lost.set(edge.id, Math.max(...counts))
  }
  if (lost.size === 0) return after
  return { ...after, edges: after.edges.map((edge) => (lost.has(edge.id) ? { ...edge, props: { ...edge.props, retries: lost.get(edge.id)! } } : edge)) }
}

/** Returns `after` with each retry count that `before` recorded and `after` no longer does put back, or `after` itself when none was lost. */
export function withLostRetriesRestored(before: Model, after: Model): Model {
  return restoreRetries(after, matchConnections(before, after))
}

/** Identifies what a finding asks, apart from its wording and outcome. `targetId` can name the same connection in another version. */
const identityOf = (finding: Finding, targetId = finding.targetId): string => JSON.stringify([finding.packId, finding.ruleId, targetId, finding.propertyKey ?? null])

/**
 * Returns a test for findings of `before`: true when `after` no longer raises the finding, but would
 * with its lost retry counts put back. Such a finding is unverified, not settled. When parallel
 * connections cannot be told apart, one possible match that raises it is enough: nothing then shows
 * it was answered. `afterFindings` is what `packs` ask of `after`, with the same `includeDismissed`.
 */
export function lostRetryEvidenceTest(
  before: Model,
  after: Model,
  packs: readonly PackManifest[],
  afterFindings: readonly Finding[],
  options?: { includeDismissed?: boolean },
): (finding: Finding) => boolean {
  const matches = matchConnections(before, after)
  const restored = restoreRetries(after, matches)
  if (restored === after) return () => false
  const laterIds = new Map(matches.flatMap(({ earlier, later }) => earlier.map((edge) => [edge.id, later.map((one) => one.id)] as const)))
  const stillAsked = new Set(afterFindings.map((finding) => identityOf(finding)))
  const askedWhenRestored = new Set(runRules(restored, packs, options).map((finding) => identityOf(finding)))
  return (finding) =>
    (laterIds.get(finding.targetId) ?? [finding.targetId]).some((id) => !stillAsked.has(identityOf(finding, id)) && askedWhenRestored.has(identityOf(finding, id)))
}
