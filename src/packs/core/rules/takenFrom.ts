import { interactionOf } from '../../../model/connections.ts'
import type { RuleContext } from '../../../rules/types.ts'

type Context = Pick<RuleContext, 'nodes' | 'edges' | 'isA'>

/**
 * Whether something works through what a queue holds: a service or a job that the queue hands to, or one that is drawn
 * taking from it. A queue nothing takes from is unfinished, so the questions about taking wait for one. A store that a
 * queue hands to is not a consumer.
 */
export function takenFrom(context: Context, id: string): boolean {
  const worker = (blockId: string) => {
    const block = context.nodes.find((node) => node.id === blockId)
    return block !== undefined && (context.isA(block, 'service') || context.isA(block, 'job'))
  }
  return context.edges.some((edge) => {
    if (edge.from === id) return worker(edge.to)
    return edge.to === id && worker(edge.from) && ['takes', 'reads'].includes(interactionOf(edge))
  })
}
