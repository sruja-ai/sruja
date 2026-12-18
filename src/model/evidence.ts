import type { Evidence, EvidenceRecord, Model } from './types.ts'

/**
 * Evidence after a value changed: the entries for the changed keys lose their confirmation, since
 * it was given for the old value, and keep their origin. Returns undefined when nothing is left.
 */
export function withoutConfirmation(evidence: EvidenceRecord | undefined, changed: readonly string[]): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const next = Object.fromEntries(
    Object.entries(evidence).map(([key, entry]) => {
      if (!changed.includes(key) || entry.confirmedBy === undefined) return [key, entry]
      const { confirmedBy: _by, confirmedAt: _at, ...rest } = entry
      return [key, rest]
    }),
  )
  return Object.keys(next).length === 0 ? undefined : next
}

/**
 * Confirms the value of one property without changing its origin, so an inferred value stays
 * inferred and is known to have been checked. Returns the model as it was when there is no such
 * evidence to confirm.
 */
export function confirmEvidence(model: Model, targetId: string, key: string, by: string, at: string): Model {
  const confirm = (entry: Evidence): Evidence => ({ ...entry, confirmedBy: by, confirmedAt: at })
  const nodes = model.nodes.map((node) => {
    const entry = node.evidence?.[key]
    return node.id === targetId && entry !== undefined ? { ...node, evidence: { ...node.evidence, [key]: confirm(entry) } } : node
  })
  const edges = model.edges.map((edge) => {
    const entry = edge.evidence?.[key]
    return edge.id === targetId && entry !== undefined ? { ...edge, evidence: { ...edge.evidence, [key]: confirm(entry) } } : edge
  })
  return { ...model, nodes, edges }
}
