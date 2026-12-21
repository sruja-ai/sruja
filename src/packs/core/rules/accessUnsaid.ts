import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import { isInsideAProgram, lineage } from '../../resolve.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * Something outside the system reaches a block, and nothing says what the block asks of whoever it lets in. A gentle
 * question, of the door of the system: where the outside arrives, and the first block on that way in that can answer.
 * A load balancer or a job has no "Who may call it" to set, so the walk goes past it to the service or store behind.
 * The blocks outside the system are not doors — nothing is asked of the person's own app, or of a system run by someone
 * else — and neither is a block inside one program, where the person is using the program from within.
 */
export const accessUnsaid: Rule = {
  id: 'core-access-unsaid',
  severity: 'warn',
  kind: 'advisory',
  question: 'Who is allowed to call this?',
  why: 'Something outside the system reaches this block, and nothing says what it asks of whoever it lets in: anyone, a signed-in account, or only parts of this system.',
  suggestion: 'Say who may call it, under Who may call it. Put the question aside if the answer is kept somewhere this drawing does not show.',
  evaluate: ({ nodes, edges, packs, isA, propsOf, raise }) => {
    const outside = (node: ModelNode) => isA(node, 'user') || isA(node, 'client') || (isA(node, 'externalSystem') && propsOf(node).owned !== true)
    // Only a block whose type has the field can answer: load balancers and jobs have no "Who may call it".
    const canSayAccess = (node: ModelNode) => lineage(packs, node.type).some((entry) => (entry.props ?? []).some((prop) => prop.key === 'access'))
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const outgoings = new Map<string, ModelEdge[]>()
    for (const edge of edges) {
      const listed = outgoings.get(edge.from)
      if (listed) listed.push(edge)
      else outgoings.set(edge.from, [edge])
    }

    // Where the outside arrives, follow the way in past whatever cannot answer, and stop at the first that can.
    const door = new Set<string>()
    for (const edge of edges) {
      const from = byId.get(edge.from)
      const to = byId.get(edge.to)
      if (from === undefined || to === undefined || !outside(from) || outside(to)) continue
      const queue = [to]
      const seen = new Set<string>()
      while (queue.length > 0) {
        const at = queue.shift()
        if (at === undefined || seen.has(at.id)) continue
        seen.add(at.id)
        if (canSayAccess(at)) {
          door.add(at.id)
          continue
        }
        for (const out of outgoings.get(at.id) ?? []) {
          const next = byId.get(out.to)
          if (next !== undefined && !outside(next)) queue.push(next)
        }
      }
    }

    const unsaid = nodes.filter((node) => door.has(node.id) && !isInsideAProgram(packs, node) && (propsOf(node).access === undefined || propsOf(node).access === ''))
    return raise(unsaid)
  },
}
