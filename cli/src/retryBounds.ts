import { matchConnections, withLostRetriesRestored } from '../../src/io/lostRetryEvidence.ts'
import type { Model } from '../../src/model/types.ts'
import { runRules } from '../../src/rules/engine.ts'
import { retryBound, type Finding, type RetryBound } from '../../src/rules/types.ts'
import type { Review } from './review.ts'

/**
 * A retry amplification problem in both drawings whose worst case grew, or can no longer be known
 * because a retry count was lost. `path` names the blocks from the first caller that retries.
 */
export type RetryBoundChange = {
  /** The connection's id in the later drawing. */
  connection: string
  path: string[]
  before: number
  /** Null when a retry count this depends on is no longer recorded. */
  after: number | null
  change: 'increased' | 'unknown'
  /** Whether the larger bound, or the earlier one when the later is unknown, rests on a value nobody confirmed. */
  unconfirmed: boolean
}

type BoundOfConnection = RetryBound & { connection: string }

function boundsByConnection(findings: readonly Finding[]): Map<string, BoundOfConnection> {
  return new Map(findings.flatMap((finding) => {
    const bound = finding[retryBound]
    // Past the largest exact integer the count is only a scale, and Infinity would be written to JSON as null.
    return bound === undefined ? [] : [[finding.targetId, { ...bound, calls: Math.min(bound.calls, Number.MAX_SAFE_INTEGER), connection: finding.targetId }] as const]
  }))
}

/** Returns the largest bound among these connections, or undefined when none has one. */
function largestBound(bounds: ReadonlyMap<string, BoundOfConnection>, ids: readonly string[]): BoundOfConnection | undefined {
  return ids.flatMap((id) => bounds.get(id) ?? []).reduce<BoundOfConnection | undefined>((most, bound) => (most === undefined || bound.calls > most.calls ? bound : most), undefined)
}

function pathNames(bound: RetryBound, model: Model): string[] {
  const names = new Map(model.nodes.map((node) => [node.id, node.name]))
  const path: string[] = []
  for (let at: RetryBound['route'] | null = bound.route; at !== null; at = at.before) path.push(names.get(at.blockId) ?? at.blockId)
  return path.reverse()
}

/** Returns the retry bounds that grew or became unknown. Equal, lower, resolved and newly added ones are left out. */
export function retryBoundChanges(before: Review, after: Review): RetryBoundChange[] {
  const earlier = boundsByConnection(before.blocking)
  if (earlier.size === 0) return []
  const later = boundsByConnection(after.blocking)
  const restoredModel = withLostRetriesRestored(before.model, after.model)
  const restored = restoredModel === after.model ? later : boundsByConnection(runRules(restoredModel, after.packs, { includeDismissed: true }))

  const pairs = matchConnections(before.model, after.model).map((match) => ({ earlier: match.earlier.map((edge) => edge.id), later: match.later.map((edge) => edge.id) }))
  // Show the numeric change on a rewired connection even though the gate checks its new endpoints separately.
  const matched = new Set(pairs.flatMap((pair) => pair.later))
  for (const { id } of after.model.edges) if (!matched.has(id) && earlier.has(id)) pairs.push({ earlier: [id], later: [id] })

  return pairs.flatMap((pair): RetryBoundChange[] => {
    const was = largestBound(earlier, pair.earlier)
    if (was === undefined) return []
    const now = largestBound(later, pair.later)
    const possible = largestBound(restored, pair.later)
    // The rules read a lost count as 0. Where putting it back changes the bound, the number they give is not known to be true.
    if (possible !== undefined && possible.calls !== now?.calls) {
      return [{ connection: possible.connection, path: pathNames(possible, after.model), before: was.calls, after: null, change: 'unknown', unconfirmed: was.unconfirmed }]
    }
    if (now === undefined || now.calls <= was.calls) return []
    return [{ connection: now.connection, path: pathNames(now, after.model), before: was.calls, after: now.calls, change: 'increased', unconfirmed: now.unconfirmed }]
  })
}

/** One change as the text of a diff says it. */
export function retryBoundLine({ path, before, after, unconfirmed }: RetryBoundChange): string {
  const change = after === null ? `changed from ${before} to unknown, a retry count is no longer recorded` : `increased from ${before} to ${after}`
  const consequence = after === null ? 'Can no longer verify' : 'Worse'
  return `${consequence} · worst-case calls ${change}: ${path.join(' → ')}${unconfirmed ? ' (rests on an unconfirmed value)' : ''}`
}
