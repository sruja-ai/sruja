import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A database that services read, where at least one of those services has no cache to absorb the
 * reads. A connection that only writes is no read. A cache beside a service is taken to be in
 * front of what it reads while that is one store; with several, it is asked whether it is.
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
    const isReadOfStore = (edge: ModelEdge) => {
      const source = block(edge.from)
      const target = block(edge.to)
      return source !== undefined && source !== target && isA(source, 'service') && target !== undefined && isA(target, 'database') && reads(edge)
    }

    const readFromService = (db: ModelNode): ModelEdge[] => edges.filter((edge) => edge.to === db.id && isReadOfStore(edge))
    const storesReadBy = (serviceId: string) => edges.filter((edge) => edge.from === serviceId && isReadOfStore(edge)).length

    const databases = nodes.filter((db) => isA(db, 'database'))
    const uncached = databases.filter((db) => readFromService(db).some((read) => !touchesCache(read)))
    // A cache beside a service says little about which of its reads it takes. It is taken to be the ones from the only store
    // the service reads; where there are several, the question stays, gently.
    const several = databases.filter((db) => !uncached.includes(db) && readFromService(db).some((read) => touchesCache(read) && storesReadBy(read.from) > 1))

    return [
      ...raise(uncached),
      ...raise(several, {
        severity: 'info',
        why: 'Each service that reads this database has a cache beside it, and also reads another store. A cache is usually in front of only some of what a service reads.',
        suggestion: 'Check that the cache takes these reads too. If it does not, put one in front of them, or confirm the database can absorb the expected peak without one.',
      }),
    ]
  },
}
