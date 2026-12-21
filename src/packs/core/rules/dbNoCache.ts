import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A store that services read: a database or a store of files. One that a service reads with no cache beside that
 * service is asked. One where every reading service has a cache beside it is asked gently, because nothing says
 * which of the reads a cache beside a service takes: it is often there for something else. A connection that only
 * writes is no read.
 */
export const dbNoCache: Rule = {
  id: 'core-db-no-cache',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens at ten times read traffic?',
  why: 'Reads from the connected services go straight to this store. A store scales far less cheaply than a cache, so it is usually the first thing to saturate when read traffic rises.',
  suggestion: 'Put a cache in front of the reads, or confirm the store can absorb the expected peak without one.',
  evaluate: ({ nodes, edges, isA, propsOf, raise }) => {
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
      return (
        source !== undefined &&
        source !== target &&
        isA(source, 'service') &&
        target !== undefined &&
        (isA(target, 'database') || isA(target, 'fileStore')) &&
        reads(edge)
      )
    }

    const readFromService = (store: ModelNode): ModelEdge[] => edges.filter((edge) => edge.to === store.id && isReadOfStore(edge))
    const read = nodes.filter((store) => (isA(store, 'database') || isA(store, 'fileStore')) && readFromService(store).length > 0)
    const uncached = read.filter((store) => readFromService(store).some((line) => !touchesCache(line)))
    // Where the store says how many requests a second reach it, that number is said in what is read of it (spec 14). The
    // question itself stays, so a question put aside stays put aside, whichever of the two wordings it was asked with.
    const WHY = 'Reads from the connected services go straight to this store. A store scales far less cheaply than a cache, so it is usually the first thing to saturate when read traffic rises.'
    const withSaid = (store: (typeof read)[number]) => {
      const rate = propsOf(store).requestsPerSecond
      return rate == null ? undefined : { why: `The store says ${rate.toLocaleString('en')} requests a second reach it. ${WHY}` }
    }
    const beside = read.filter((store) => !uncached.includes(store))

    return [
      ...uncached.flatMap((store) => raise([store], withSaid(store))),
      ...raise(beside, {
        severity: 'info',
        why: 'Each service that reads this store has a cache beside it. Nothing in the diagram says which of its reads that cache takes: a cache beside a service is often there for something else.',
        suggestion: 'Check that the cache takes these reads. If it does not, put one in front of them, or confirm the store can absorb the expected peak without one.',
      }),
    ]
  },
}
