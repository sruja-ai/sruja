import { acceptedDecisionsFor } from '../../../src/io/agentContext.ts'
import type { Model } from '../../../src/model/types.ts'
import type { ChangedEntities } from '../proposal.ts'

export const MAX_DECISION_REFERENCES = 20

/** Only the verified base can supply decisions. The proposed route can change which ones apply. */
export function decisionContext(base: Model, proposed: Model, changed: ChangedEntities) {
  if (!base.decisions?.length) return
  const blocks = new Set([...changed.blocksAdded, ...changed.blocksRemoved, ...changed.blocksChanged.map(item => item.id)])
  const connections = new Set([...changed.connectionsAdded, ...changed.connectionsRemoved, ...changed.connectionsChanged.map(item => item.id)])
  if (!blocks.size && !connections.size) return

  const targets = new Set([...blocks, ...connections])
  for (const model of [base, proposed]) {
    const affected = new Set(blocks)
    for (const edge of model.edges) {
      if (!connections.has(edge.id)) continue
      affected.add(edge.from)
      affected.add(edge.to)
    }
    // Walk each hierarchy separately. A move can change the ancestors of a shared endpoint.
    const parents = new Map(model.nodes.map(node => [node.id, node.parent]))
    for (const id of affected) {
      targets.add(id)
      const parent = parents.get(id)
      if (parent !== undefined) affected.add(parent)
    }
  }

  const matches = acceptedDecisionsFor(base, [...targets], { safeLink: () => false })
  if (!matches.length) return
  const references = matches.slice(0, MAX_DECISION_REFERENCES).map(({ id, target }) => ({ id, target }))
  return { references, omitted: matches.length - references.length }
}
