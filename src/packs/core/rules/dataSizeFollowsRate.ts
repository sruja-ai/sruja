import { interactionOf } from '../../../model/connections.ts'
import type { Rule } from '../../../rules/types.ts'

/** The lines that set down data, as dualWrite reads them. */
const WRITING = ['writes', 'read-write']

/**
 * The rate reaching a writer is decided, and the size of the store it writes is not: a follow-up, so a decided number is
 * not the end of the conversation. What the store holds in time decides when it is full, and what a backup and a move of
 * it take.
 */
export const dataSizeFollowsRate: Rule = {
  id: 'core-data-size-follows-rate',
  severity: 'warn',
  kind: 'advisory',
  question: 'How much data does this hold over time?',
  why: 'What writes it says how many requests a second it takes, and nothing says how much it holds: the size decides when it is full, and what a backup and a move of it take.',
  suggestion: 'Say how much it holds in gigabytes, under Numbers. Put the question aside if the answer is kept somewhere this drawing does not show.',
  evaluate: ({ nodes, edges, propsOf, raise }) => {
    const sized = new Set(nodes.filter((node) => propsOf(node).requestsPerSecond != null).map((node) => node.id))
    return raise(nodes.filter((store) => propsOf(store).dataSizeGb == null && edges.some((edge) => edge.to === store.id && WRITING.includes(interactionOf(edge)) && sized.has(edge.from))))
  },
}
