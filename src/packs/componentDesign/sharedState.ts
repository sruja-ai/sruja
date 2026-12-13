import { interactionOf } from '../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../model/types.ts'
import type { Rule } from '../../rules/types.ts'
import { listed } from './inside.ts'

/** Why state that two components write is asked about. */
const WHY = 'Each writes what the program holds in memory, so one can write over what the other has just written, and each may see it half changed by the other.'

/** The components with a line of their own to the state that writes it. Each once, in the order the diagram lists them. */
function writersOf(state: ModelNode, nodes: readonly ModelNode[], edges: readonly ModelEdge[]): ModelNode[] {
  return nodes.filter((node) => node.id !== state.id && edges.some((edge) => edge.from === node.id && edge.to === state.id && ['writes', 'read-write'].includes(interactionOf(edge))))
}

/** In-memory state that two components write. Nothing between them says whose write is kept, so the last one to write wins without anyone deciding that. */
export const sharedState: Rule = {
  id: 'cd-shared-state',
  severity: 'warn',
  inside: true,
  question: 'What happens when both write this state at once?',
  why: `Two components write this state. ${WHY}`,
  suggestion: 'Let one component be the only one that writes it, and the others ask that one, or keep it in a store outside the program.',
  evaluate: ({ nodes, edges, isA, raise }) =>
    nodes
      .filter((node) => isA(node, 'inMemoryState'))
      .flatMap((state) => {
        const writers = writersOf(state, nodes.filter((node) => isA(node, 'component')), edges)
        if (writers.length < 2) return []
        return raise([state], { why: `${state.name} is written by ${listed(writers.map((writer) => writer.name))}. ${WHY}` })
      }),
}
