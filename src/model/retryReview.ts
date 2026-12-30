import type { Evidence, Model, ModelEdge, ModelNode, EvidenceEvent } from './types.ts'

export function retryCount(edge: ModelEdge): number | undefined {
  const count = edge.props.retries
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined
}

// JSON Schema maxLength counts Unicode code points, including astral characters as one.
function reviewText(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && value.length <= 1000 && [...value].length <= 500)
}

export function reviewRecords(entry?: Evidence): EvidenceEvent[] {
  if (!Array.isArray(entry?.reviewHistory)) return []
  return entry.reviewHistory.filter(row => row && ['unknown', 'assumed', 'verified'].includes(row.state)
    && reviewText(row.note) && reviewText(row.source)
    && typeof row.at === 'string' && typeof row.by === 'string'
    && (row.count === undefined || (Number.isSafeInteger(row.count) && row.count >= 0)))
}

// On import, a verification from another value cannot vouch for this one.
export function checkedRetries(edge: ModelEdge): ModelEdge {
  const entry = edge.evidence?.retries
  if (entry?.certainty !== 'verified') return edge
  const count = retryCount(edge)
  const last = reviewRecords(entry).at(-1)
  if (count !== undefined && last?.state === 'verified' && last.count === count && entry.confirmedBy) return edge
  const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...rest } = entry
  return { ...edge, evidence: { ...edge.evidence, retries: { ...rest, certainty: count === undefined ? 'unknown' : 'assumed' } } }
}

export function recordRetries(model: Model, id: string, record: EvidenceEvent): Model {
  const edge = model.edges.find(item => item.id === id)
  if (!edge || record.count !== retryCount(edge)) return model
  if ((record.state === 'unknown') !== (record.count === undefined)) return model
  const old = edge.evidence?.retries
  return { ...model, edges: model.edges.map(item => item === edge ? withEvent(item, 'retries', old, record) : item) }
}

function withEvent<T extends ModelNode | ModelEdge>(target: T, key: string, old: Evidence | undefined, record: EvidenceEvent): T {
  const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...origin } = old ?? { origin: 'human' as const }
  const entry: Evidence = {
    ...origin, certainty: record.state,
    reviewHistory: [...reviewRecords(old), record],
    ...(record.state === 'verified' && { confirmedBy: record.by, confirmedAt: record.at }),
  }
  return { ...target, evidence: { ...target.evidence, [key]: entry } }
}

// Free-form questions never stand in for a property or the whole element.
export function designQuestionKey(key: string): boolean {
  return /^@question\/[1-9]\d*$/.test(key)
}

export function recordQuestion(model: Model, target: ModelNode | ModelEdge, key: string | null, record: EvidenceEvent): Model {
  const old = key ? target.evidence?.[key] : undefined
  if (key === null && record.state === 'verified') return model
  if (key !== null && (!designQuestionKey(key) || !old?.certainty)) return model
  if (record.count !== undefined || (!record.note?.trim() && !(old?.certainty === 'verified' && record.state === 'unknown'))) return model
  let number = 1
  while (target.evidence?.['@question/' + number] || Object.hasOwn(target.props, '@question/' + number)) number++
  const field = key ?? '@question/' + number
  return 'from' in target
    ? { ...model, edges: model.edges.map(item => item === target ? withEvent(item, field, old, record) : item) }
    : { ...model, nodes: model.nodes.map(item => item === target ? withEvent(item, field, old, record) : item) }
}
