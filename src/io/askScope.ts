import type { Model } from '../model/types.ts'
import { needsConfirmation } from '../model/evidence.ts'

/** Keep the disclosure and the provider prompt scoped to the same parts of the drawing. */
export function askScope(model: Model, selection: { nodes: string[]; edges: string[] }) {
  const selected = new Set([...selection.nodes, ...selection.edges])
  const joined = model.edges.filter(edge => selected.has(edge.id) || selected.has(edge.from) || selected.has(edge.to))
  const subjects = [...model.nodes.filter(node => selected.has(node.id)), ...joined]
  const uncertain = subjects.flatMap(item => Object.entries(item.evidence ?? {}).flatMap(([key, entry]) =>
    entry && needsConfirmation(entry) ? [{ id: item.id, property: key, status: entry.certainty ?? 'unconfirmed' }] : []))

  const parents = new Map(model.nodes.map(node => [node.id, node.parent]))
  const about = new Set(['diagram', ...joined.map(edge => edge.id)])
  for (const id of [...selection.nodes, ...joined.flatMap(edge => [edge.from, edge.to])]) {
    for (let at: string | undefined = id; at !== undefined && !about.has(at); at = parents.get(at)) about.add(at)
  }
  const decisions = (model.decisions ?? []).filter(item => item.status === 'accepted' && about.has(item.target))
  return { decisions, joined, uncertain }
}
