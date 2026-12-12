import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** What is asked of a store of files: a client may be meant to reach one directly, by an address a service signs for it. */
const TO_FILES = {
  severity: 'warn',
  why: 'A client app, or a person, may be meant to upload and download files here directly, by an address a service signs for each one. If that is this, put the question aside. Where any client may write what it likes, nothing checks what is kept.',
  suggestion: 'Have a service decide which files a client may reach, and sign each one for that client alone.',
} as const

/**
 * A line from a client app, or a person, straight to a store. It goes around every check that a service in front of the store
 * would make. Of a store of files it is asked gently, since a direct upload or download may be just what is meant. Of a cache
 * it is asked only where the line changes what the cache holds: a client that only reads one is how content reaches an app,
 * and nothing in a drawing tells that from reading what should be kept private.
 */
export const clientReachesStore: Rule = {
  id: 'core-client-reaches-store',
  severity: 'high',
  question: 'What checks what this connection reads and writes here?',
  why: 'A client app, or a person, that connects straight to a store goes around every check that a service in front of it would make: who may read, what may be written, and in what shape. The store is then open to every network a client is on.',
  suggestion: 'Put a service in front of the store, let it check who is asking and what they ask for, and let nothing else reach the store.',
  evaluate: ({ edges, nodes, isA, isTagged, raise }) => {
    const block = (id: string) => nodes.find((node) => node.id === id)
    // Outside the system: an app on a person's own device, or the person.
    const outside = (edge: ModelEdge) => {
      const source = block(edge.from)
      return source !== undefined && (isA(source, 'client') || isA(source, 'user'))
    }
    const toStore = (edge: ModelEdge) => {
      const target = block(edge.to)
      return target !== undefined && isTagged(target, 'stores-data')
    }
    const toCache = (edge: ModelEdge) => {
      const target = block(edge.to)
      return target !== undefined && isA(target, 'cache')
    }
    const toFiles = (edge: ModelEdge) => {
      const target = block(edge.to)
      return target !== undefined && isA(target, 'fileStore')
    }
    const changes = (edge: ModelEdge) => ['writes', 'read-write'].includes(interactionOf(edge))
    // A cache the line changes is a store like any other. One it only reads is left alone.
    const toData = (edge: ModelEdge) => !toCache(edge) || changes(edge)
    const direct = edges.filter((edge) => outside(edge) && toStore(edge) && toData(edge))

    return [...raise(direct.filter((edge) => !toFiles(edge))), ...raise(direct.filter(toFiles), TO_FILES)]
  },
}
