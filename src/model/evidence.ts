import type { Evidence, EvidenceRecord, Model } from './types.ts'

/**
 * Evidence after some values changed or went away: an entry whose property was removed is dropped,
 * and one whose value changed loses its confirmation, since that was given for the old value, while
 * keeping its origin. A key written again with the same value is not a change. Returns undefined
 * when nothing is left.
 */
export function evidenceAfterChange(evidence: EvidenceRecord | undefined, changed: readonly string[], removed: readonly string[]): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const next: EvidenceRecord = {}
  for (const [key, entry] of Object.entries(evidence)) {
    if (removed.includes(key)) continue
    if (!changed.includes(key) || entry.confirmedBy === undefined) {
      next[key] = entry
      continue
    }
    const { confirmedBy: _by, confirmedAt: _at, ...rest } = entry
    next[key] = rest
  }
  return Object.keys(next).length === 0 ? undefined : next
}

/**
 * Confirms the value of one property without changing its origin, so an inferred value stays
 * inferred and is known to have been checked. Returns the model as it was when there is no such
 * evidence to confirm.
 */
export function confirmEvidence(model: Model, targetId: string, key: string, by: string, at: string): Model {
  const confirm = (entry: Evidence): Evidence => ({ ...entry, confirmedBy: by, confirmedAt: at })
  let confirmed = false
  const nodes = model.nodes.map((node) => {
    const entry = node.evidence?.[key]
    if (node.id !== targetId || entry === undefined) return node
    confirmed = true
    return { ...node, evidence: { ...node.evidence, [key]: confirm(entry) } }
  })
  const edges = model.edges.map((edge) => {
    const entry = edge.evidence?.[key]
    if (edge.id !== targetId || entry === undefined) return edge
    confirmed = true
    return { ...edge, evidence: { ...edge.evidence, [key]: confirm(entry) } }
  })
  return confirmed ? { ...model, nodes, edges } : model
}
