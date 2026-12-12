import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** What is said of every shared database, after the words that name who writes to it. */
const REST = 'Each comes to depend on its tables and their shape, so a change made for one breaks another, and no one of them can say what the data means.'

/**
 * A database that more than one service or job writes to. Asked of the database, at Info, and in the words of who writes,
 * since the question is which of them owns the data. One writer with any number of readers is not a shared database.
 */
export const sharedDatabase: Rule = {
  id: 'core-shared-database',
  severity: 'info',
  question: 'Which service owns this database?',
  why: `More than one service or job writes here. ${REST}`,
  suggestion: 'Have one service own the database and its tables, and let the others reach the data through it, or give each its own store.',
  evaluate: ({ edges, nodes, isA, raise }) => {
    const block = (id: string) => nodes.find((node) => node.id === id)
    const nameOf = (id: string) => block(id)?.name ?? id
    const writes = (edge: ModelEdge) => ['writes', 'read-write'].includes(interactionOf(edge))
    const worker = (node: ModelNode | undefined) => node !== undefined && (isA(node, 'service') || isA(node, 'job'))

    return nodes
      .filter((node) => isA(node, 'database'))
      .map((database) => ({
        database,
        // Each writer once, in the order of the drawing.
        writers: [...new Set(edges.filter((edge) => edge.to === database.id && writes(edge) && worker(block(edge.from))).map((edge) => edge.from))],
      }))
      .filter(({ writers }) => writers.length > 1)
      .flatMap(({ database, writers }) => raise([database], { why: `${inWords(writers.map(nameOf))} write here. ${REST}` }))
  },
}

/** A list in words: "a and b", or "a, b and c". */
function inWords(names: readonly string[]): string {
  return names.length === 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
