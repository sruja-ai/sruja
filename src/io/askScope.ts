import type { Model } from '../model/types.ts'
import { needsConfirmation } from '../model/evidence.ts'
import { core } from '../packs/core/manifest.ts'
import { decisionDatabaseAccess } from '../packs/core/rules/decisionDatabaseAccess.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'

/** A bound decision that a picked connection contradicts (#1124): the decision, the database it guards, the one service it permits and the caller that reached the database, and the connection. Only these ids travel. */
export type ViolatedBinding = { decisionId: string; databaseId: string; serviceId: string; callerId: string; connectionId: string }

/** Core asking only the rule of a bound decision: no other rule says which caller a connection contradicts, and the Ask reads this as the person types their question. */
const BINDING: PackManifest = { ...core, rules: [decisionDatabaseAccess] }

/** Keep the disclosure and the provider prompt scoped to the same parts of the drawing. */
export function askScope(model: Model, selection: { nodes: string[]; edges: string[] }) {
  const selected = new Set([...selection.nodes, ...selection.edges])
  const joined = model.edges.filter(edge => selected.has(edge.id) || selected.has(edge.from) || selected.has(edge.to))
  const subjects = [...model.nodes.filter(node => selected.has(node.id)), ...joined]
  const uncertain = subjects.flatMap(item => Object.entries(item.evidence ?? {}).flatMap(([key, entry]) =>
    entry && needsConfirmation(entry) ? [{ id: item.id, property: key, status: entry.certainty ?? 'unconfirmed' }] : []))
  // About a picked connection only: one merely joined to a picked block is context, not what the person asked to change.
  const violated: ViolatedBinding[] = runRules(model, [BINDING], {}).flatMap(finding =>
    finding.outcome === 'violated' && selection.edges.includes(finding.targetId) && finding.decisionBinding !== undefined
      ? [{ ...finding.decisionBinding, connectionId: finding.targetId }]
      : [])

  const parents = new Map(model.nodes.map(node => [node.id, node.parent]))
  const about = new Set(['diagram', ...joined.map(edge => edge.id)])
  for (const id of [...selection.nodes, ...joined.flatMap(edge => [edge.from, edge.to])]) {
    for (let at: string | undefined = id; at !== undefined && !about.has(at); at = parents.get(at)) about.add(at)
  }
  // A contradicted decision goes with its binding whatever block it is recorded against: its words say what its ids mean.
  const contradicted = new Set(violated.map(one => one.decisionId))
  const decisions = (model.decisions ?? []).filter(item => item.status === 'accepted' && (about.has(item.target) || contradicted.has(item.id)))
  return { decisions, joined, uncertain, violated }
}
