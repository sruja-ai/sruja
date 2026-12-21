import type { ModelNode } from '../../../model/types.ts'
import { isInsideAProgram } from '../../resolve.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A block that says only parts of the system may call it, reached directly by something outside the system. One of the
 * two is not what is meant: either the block takes more than it says, or the caller is meant to arrive some other way.
 */
export const internalReachedFromOutside: Rule = {
  id: 'core-internal-reached-from-outside',
  severity: 'high',
  kind: 'advisory',
  question: 'How do people outside the system reach this block? Only this system may call it.',
  why: 'This block says only parts of this system may call it, and something outside the system calls it directly. Whoever calls it arrives with nothing the block can check against the system it belongs to.',
  suggestion: 'Say who may call it again, or put something that checks between the outside and this block.',
  evaluate: ({ nodes, edges, packs, isA, propsOf, raise }) => {
    const outside = (node: ModelNode) => isA(node, 'user') || isA(node, 'client')
    const door = new Set(edges.flatMap((edge) => {
      const from = nodes.find((node) => node.id === edge.from)
      return from !== undefined && outside(from) ? [edge.to] : []
    }))
    return raise(nodes.filter((node) => door.has(node.id) && !isInsideAProgram(packs, node) && propsOf(node).access === 'internal'))
  },
}
