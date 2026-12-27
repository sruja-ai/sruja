import type { Evidence, Model, ModelEdge, RetryRecord } from './types.ts'

export function retryCount(edge: ModelEdge): number | undefined {
  const count = edge.props.retries
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined
}

export function retryRecords(entry?: Evidence): RetryRecord[] {
  if (!Array.isArray(entry?.retryHistory)) return []
  return entry.retryHistory.filter(row => row && ['unknown', 'assumed', 'verified'].includes(row.state)
    && typeof row.at === 'string' && typeof row.by === 'string'
    && (row.note === undefined || typeof row.note === 'string')
    && (row.source === undefined || typeof row.source === 'string')
    && (row.state === 'unknown' ? row.count === undefined : Number.isSafeInteger(row.count) && row.count! >= 0))
}

// On import, a verification from another value cannot vouch for this one.
export function checkedRetries(edge: ModelEdge): ModelEdge {
  const entry = edge.evidence?.retries
  if (entry?.certainty !== 'verified') return edge
  const count = retryCount(edge)
  const last = retryRecords(entry).at(-1)
  if (count !== undefined && last?.state === 'verified' && last.count === count && entry.confirmedBy) return edge
  const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...rest } = entry
  return { ...edge, evidence: { ...edge.evidence, retries: { ...rest, certainty: count === undefined ? 'unknown' : 'assumed' } } }
}

export function recordRetries(model: Model, id: string, record: RetryRecord): Model {
  const edge = model.edges.find(item => item.id === id)
  if (!edge || record.count !== retryCount(edge)) return model
  if ((record.state === 'unknown') !== (record.count === undefined)) return model
  const old = edge.evidence?.retries
  const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...origin } = old ?? { origin: 'human' as const }
  const retries: Evidence = {
    ...origin, certainty: record.state,
    retryHistory: [...retryRecords(old), record],
    ...(record.state === 'verified' && { confirmedBy: record.by, confirmedAt: record.at }),
  }
  return { ...model, edges: model.edges.map(item => item === edge ? { ...edge, evidence: { ...edge.evidence, retries } } : item) }
}
