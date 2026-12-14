import type { ModelNode } from '../../../model/types.ts'
import { isInsideAProgram, lineage } from '../../resolve.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * Something outside the system reaches a block, and nothing says what the block asks of whoever it lets in. A gentle
 * question, of the block the outside reaches directly: the door of the system is where the answer is wanted first. The
 * blocks outside the system are not doors — nothing is asked of the person's own app, or of a system run by someone else —
 * and neither is a block inside one program, where the person is using the program from within.
 */
export const accessUnsaid: Rule = {
  id: 'core-access-unsaid',
  severity: 'warn',
  question: 'Who is allowed to call this?',
  why: 'Something outside the system reaches this block, and nothing says what it asks of whoever it lets in: anyone, a signed-in account, or only parts of this system.',
  suggestion: 'Say who may call it, under Who may call it. Put the question aside if the answer is kept somewhere this drawing does not show.',
  evaluate: ({ nodes, edges, packs, isA, propsOf, raise }) => {
    const outside = (node: ModelNode) => isA(node, 'user') || isA(node, 'client') || (isA(node, 'externalSystem') && propsOf(node).owned !== true)
    const door = new Set(edges.flatMap((edge) => {
      const from = nodes.find((node) => node.id === edge.from)
      const to = nodes.find((node) => node.id === edge.to)
      return from !== undefined && outside(from) && to !== undefined && !outside(to) ? [edge.to] : []
    }))
    // Only ask when the type can answer: load balancers and jobs have no "Who may call it" field.
    const canSayAccess = (node: ModelNode) => lineage(packs, node.type).some((entry) => entry.props.some((prop) => prop.key === 'access'))
    const unsaid = nodes.filter((node) => door.has(node.id) && !isInsideAProgram(packs, node) && canSayAccess(node) && (propsOf(node).access === undefined || propsOf(node).access === ''))
    return raise(unsaid)
  },
}
