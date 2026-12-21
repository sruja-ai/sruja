import { interactionOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** What is asked of a store of files: a client may be meant to reach one directly, by an address a service signs for it. */
const TO_FILES = {
  severity: 'warn',
  why: 'A client app, or a person, may be meant to upload and download files here directly, by an address a service signs for each one. If that is this, put the question aside. Where any client may write what it likes, nothing checks what is kept.',
  suggestion: 'Have a service decide which files a client may reach, and sign each one for that client alone.',
} as const

/** What is asked of any other store that a client app only reads: a dashboard or a report may be meant to read it directly. */
const READ_ONLY = {
  severity: 'warn',
  why: 'A client app that only reads a store may be meant to: a dashboard or a report reads a warehouse directly, and no service needs to stand between them. If that is this, put the question aside. The read still goes around every check a service in front of the store would make, so who may connect, and what each one may read, is for the store alone to keep.',
  suggestion: 'Give this app an account of its own that reads what it needs and nothing else, and let nothing else reach the store.',
} as const

/** What is asked where that store can be made again, being built from other data: the read spoils nothing, so it is about who may read. */
const READ_ONLY_MADE_AGAIN = {
  severity: 'info',
  why: 'A client app that only reads a store may be meant to: a dashboard or a report reads a warehouse directly, and no service needs to stand between them. If that is this, put the question aside. This store is built from other data and can be made again, so the question is only about who may read it, and that is still for the store alone to keep.',
  suggestion: 'Give this app an account of its own that reads what it needs and nothing else.',
} as const

/**
 * A line from a client app, or a person, straight to a store. It goes around every check that a service in front of the store
 * would make. Of a store of files it is asked gently, since a direct upload or download may be just what is meant. Of a cache
 * it is asked only where the line changes what the cache holds: a client that only reads one is how content reaches an app,
 * and nothing in a drawing tells that from reading what should be kept private. Of any other store it is asked gently where
 * a client app only reads it, since a dashboard may be meant to read a warehouse directly, and only as information where the
 * store can be made again. A line that writes, or does not say what it does, and a person's line are asked firmly.
 */
export const clientReachesStore: Rule = {
  id: 'core-client-reaches-store',
  severity: 'high',
  kind: 'advisory',
  question: 'What checks what this connection reads and writes here?',
  why: 'A client app, or a person, that connects straight to a store goes around every check that a service in front of it would make: who may read, what may be written, and in what shape. The store is then open to every network a client is on.',
  suggestion: 'Put a service in front of the store, let it check who is asking and what they ask for, and let nothing else reach the store.',
  evaluate: ({ edges, nodes, isA, isTagged, propsOf, raise }) => {
    const block = (id: string) => nodes.find((node) => node.id === id)
    // Outside the system: an app on a person's own device, or the person.
    const outside = (edge: ModelEdge) => {
      const source = block(edge.from)
      return source !== undefined && (isA(source, 'client') || isA(source, 'user'))
    }
    const fromClient = (edge: ModelEdge) => {
      const source = block(edge.from)
      return source !== undefined && isA(source, 'client')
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
    const onlyReads = (edge: ModelEdge) => interactionOf(edge) === 'reads'
    // A database's "Cannot be made again" unticked: an index, scores, anything built again from other data.
    const madeAgain = (edge: ModelEdge) => {
      const target = block(edge.to)
      return target !== undefined && propsOf(target).stateful === false
    }
    // A cache the line changes is a store like any other. One it only reads is left alone.
    const toData = (edge: ModelEdge) => !toCache(edge) || changes(edge)
    const direct = edges.filter((edge) => outside(edge) && toStore(edge) && toData(edge))

    const files = direct.filter(toFiles)
    const reading = direct.filter((edge) => !toFiles(edge) && fromClient(edge) && onlyReads(edge))
    const asInformation = reading.filter(madeAgain)
    const firm = direct.filter((edge) => !toFiles(edge) && !reading.includes(edge))
    return [
      ...raise(firm),
      ...raise(files, TO_FILES),
      ...raise(reading.filter((edge) => !asInformation.includes(edge)), READ_ONLY),
      ...raise(asInformation, READ_ONLY_MADE_AGAIN),
    ]
  },
}
