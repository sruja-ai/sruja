import { diffDesigns, publishedAside, publishedTextOf } from '../io/designDiff.ts'
import type { PublishedEntry } from '../io/designDiff.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { isRecord } from '../model/guards.ts'
import { sharedModel } from '../model/sharedModel.ts'
import type { TeamLinkRecord } from '../state/teamLinks.ts'

/**
 * Counts what a publish would change on the link now, given the kept drawings a publish would send. Returns 0 when
 * nothing would change, 'changed' for differences without a count, and undefined for an unavailable comparison.
 */
export function unpublishedChangesOf(record: Pick<TeamLinkRecord, 'diagramJson' | 'includesEvidence'>, kept: readonly StoredDiagram[]): number | 'changed' | undefined {
  let bundle: { diagrams?: PublishedEntry[] } | null
  try {
    bundle = JSON.parse(record.diagramJson) as { diagrams?: PublishedEntry[] } | null
  } catch {
    return undefined
  }
  const published = Array.isArray(bundle?.diagrams) ? bundle.diagrams : []
  if (published.length === 0) return undefined
  const ids = new Set<string>()
  for (const entry of published) {
    if (typeof entry?.id !== 'string' || !entry.id || ids.has(entry.id)) return undefined
    ids.add(entry.id)
    if (!isRecord(entry.model) || !Array.isArray(entry.model.nodes) || !Array.isArray(entry.model.edges)) return undefined
  }
  // A record that does not say whether evidence went out is compared with it. Evidence added since then would otherwise
  // be reported as published. The next publish records the answer.
  const outgoing = asPublished(published, kept, record.includesEvidence ?? true)
  if (publishedAside(published, outgoing).same) return 0

  const outgoingById = new Map(outgoing.map((one) => [one.id, one]))
  let changes = 0
  for (const one of published) {
    if (typeof one.id !== 'string') return undefined
    const now = outgoingById.get(one.id)
    if (now === undefined) continue
    let diff
    try {
      diff = diffDesigns(one.model as Parameters<typeof diffDesigns>[0], now.model)
    } catch {
      // A broken saved model cannot establish the state of the draft.
      return undefined
    }
    changes +=
      diff.blocksAdded.length +
      diff.blocksRemoved.length +
      diff.blocksRenamed.length +
      diff.blocksChanged.length +
      diff.linkedSystemsChanged.length +
      diff.connectionsAdded.length +
      diff.connectionsRemoved.length +
      diff.connectionsChanged.length +
      diff.diagramsBeneathAdded.length +
      diff.commentsAdded.length +
      diff.commentsRemoved.length +
      diff.commentsChanged.length +
      diff.flowsAdded.length +
      diff.flowsRemoved.length +
      diff.flowsChanged.length
  }
  return changes > 0 ? changes : 'changed'
}

/**
 * The kept drawings as a publish would send them. A drawing that already equals the published one stays whole: an older
 * release published parts that are left out today, and that difference is not a change anyone made.
 */
function asPublished(published: readonly PublishedEntry[], kept: readonly StoredDiagram[], includesEvidence: boolean): StoredDiagram[] {
  const publishedById = new Map(published.map((one) => [one?.id, one]))
  return kept.map((one) => {
    const sent = publishedById.get(one.id)
    if (sent !== undefined && publishedTextOf(sent) === publishedTextOf(one)) return one
    return { ...one, model: sharedModel(one.model, includesEvidence, 'workspace') }
  })
}
