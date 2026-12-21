import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'
import { listInWords } from './listInWords.ts'

/** What is said of every service that writes and tells, after the words that name what it writes to and sends to. */
const WHY =
  'If the write holds and the send does not, whatever takes the event never hears of the change. If the send holds and the write does not, it hears of one that never happened.'

/**
 * A service that writes to a database and also sends to a queue: one change, set down in two steps that can disagree. Asked
 * at Info, of the service, and once however many it writes to or sends to. A diagram cannot show an outbox, which is the
 * answer to it, so the suggestion says to put the question aside where there is one.
 */
export const dualWrite: Rule = {
  id: 'core-dual-write',
  severity: 'info',
  kind: 'advisory',
  question: 'What happens if the write and the event disagree?',
  why: `A change is written to a database and told of in a message, in two steps. ${WHY}`,
  suggestion: 'Write the event into the database in the same transaction as the change, and have something send it from there: an outbox. A diagram cannot show an outbox yet, so if this has one, put the question aside.',
  evaluate: ({ edges, nodes, isA, raise }) => {
    const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id
    // The lines of a service that do one of some things and come to a block of some kind.
    const lines = (own: readonly ModelEdge[], doing: readonly string[], kind: string) =>
      own.filter((edge) => doing.includes(interactionOf(edge))).filter((edge) => {
        const target = nodes.find((node) => node.id === edge.to)
        return target !== undefined && isA(target, kind)
      })

    return nodes
      .filter((node) => isA(node, 'service'))
      .flatMap((service) => {
        const own = edges.filter((edge) => edge.from === service.id)
        // Each place once, in the order of the drawing.
        const stores = [...new Set(lines(own, ['writes', 'read-write'], 'database').map((edge) => edge.to))]
        const queues = [...new Set(lines(own, ['sends'], 'queue').map((edge) => edge.to))]
        if (stores.length === 0 || queues.length === 0) return []
        return raise([service], { why: `${service.name} writes to ${listInWords(stores.map(nameOf))} and sends to ${listInWords(queues.map(nameOf))}. ${WHY}` })
      })
  },
}
