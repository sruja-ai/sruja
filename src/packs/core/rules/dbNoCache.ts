import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A database that services read, where at least one of those services has no cache to absorb the
 * reads. A connection that only writes is no read.
 */
export const dbNoCache: Rule = {
  id: 'core-db-no-cache',
  severity: 'warn',
  question: 'What happens at ten times read traffic?',
  why: 'Reads from the connected services go straight to the database. Databases scale far less cheaply than caches, so the primary is usually the first thing to saturate when read traffic rises.',
  suggestion: 'Put a cache in front of the reads, or confirm the database can absorb the expected peak without one.',
  evaluate: ({ nodes, edges, isA, raise }) => {
    const block = (id: string) => nodes.find((node) => node.id === id)
    const touchesCache = (read: ModelEdge) =>
      edges.some((edge) => {
        const otherId = edge.from === read.from ? edge.to : edge.to === read.from ? edge.from : undefined
        const other = otherId === undefined ? undefined : block(otherId)
        return other !== undefined && isA(other, 'cache')
      })

    // A connection that only writes is no read. A call may read, so it counts until the connection says it only writes.
    const reads = (edge: ModelEdge) => ['call', 'reads', 'read-write'].includes(interactionOf(edge))

    const readFromService = (db: ModelNode): ModelEdge[] =>
      edges.filter((edge) => {
        const source = block(edge.from)
        return edge.to === db.id && source !== undefined && source !== db && isA(source, 'service') && reads(edge)
      })

    const atRisk = nodes.filter((db) => isA(db, 'database') && readFromService(db).some((read) => !touchesCache(read)))

    return raise(atRisk)
  },
}
