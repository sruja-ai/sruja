import type { ModelEdge, Props } from './types.ts'

/*
 * What a connection does, and how it is carried. A connection used to say only whether the caller
 * waits. It can now say what the arrow does, read as a sentence from its two ends, and how it is
 * carried; and the words on the line can come from that when nobody has written a label.
 *
 * There is no one rule for which way an arrow points. A consumer that pulls from a queue is drawn
 * from the queue to the consumer, as everyone draws it, and a read is drawn towards the store. What
 * the connection does is what tells the two apart: "Notification service takes messages from Order
 * events".
 */

/** What a connection does. Read as a sentence from the one at the tail of the arrow and the one at its head. */
export type Interaction = 'call' | 'sends' | 'takes' | 'reads' | 'writes' | 'read-write' | 'stream' | 'uses' | 'depends' | 'implements' | 'unspecified'

/**
 * What a connection can do, what each is called on the form, and the word each puts on the line.
 * A call has no word of its own: every line is a call until its connection says otherwise.
 */
export const INTERACTIONS: readonly { value: Interaction; label: string; word: string }[] = [
  { value: 'call', label: 'Calls, and waits for an answer', word: '' },
  { value: 'sends', label: 'Sends a message or an event', word: 'sends' },
  { value: 'takes', label: 'Takes messages or events', word: 'takes' },
  { value: 'reads', label: 'Reads', word: 'reads' },
  { value: 'writes', label: 'Writes', word: 'writes' },
  { value: 'read-write', label: 'Reads and writes', word: 'reads and writes' },
  // A flow that goes on while the connection is open: sound, picture, measurements, the words of a model as they are made.
  { value: 'stream', label: 'Streams', word: 'streams' },
  // What a person does with an app of theirs. Nothing waits for an answer, and no message is sent.
  { value: 'uses', label: 'Uses', word: 'uses' },
  // What the code says of two parts of one program: one needs the other, or is the other's working. Nothing travels
  // along the line, so no request is there to wait for. Offered on every connection, in any diagram.
  { value: 'depends', label: 'Depends on', word: 'depends on' },
  { value: 'implements', label: 'Implements', word: 'implements' },
  { value: 'unspecified', label: 'Unspecified', word: 'unspecified' },
]

/** How a connection is carried. */
export type Protocol = 'http' | 'grpc' | 'websocket' | 'udp' | 'sql' | 'file' | 'other'

/** The ways a connection can be carried that have a name of their own. Anything else is said in the label. */
export const PROTOCOLS: readonly { value: Protocol; label: string }[] = [
  { value: 'http', label: 'HTTP' },
  { value: 'grpc', label: 'gRPC' },
  { value: 'websocket', label: 'WebSocket' },
  { value: 'udp', label: 'UDP' },
  { value: 'sql', label: 'SQL' },
  { value: 'file', label: 'File' },
  { value: 'other', label: 'Something else' },
]

/**
 * Whether nothing travels along a connection: so on one that depends on something or implements it, which say what the
 * code is. No request is on it to wait for, and how it would be carried is not said of it.
 */
export function nothingTravels(edge: Pick<ModelEdge, 'props'>): boolean {
  return ['depends', 'implements'].includes(interactionOf(edge))
}

/** What a connection does when nothing says. */
export const DEFAULT_INTERACTION: Interaction = 'call'

/**
 * Whether the one who starts a connection waits for it to finish. Sending, taking and streaming go on without waiting,
 * and so do depending on something and implementing it. Using something is drawn and read like a call, without saying
 * that a message is sent.
 */
const WAITS: Record<Exclude<Interaction, 'unspecified'>, boolean> = { call: true, sends: false, takes: false, reads: true, writes: true, 'read-write': true, stream: false, uses: true, depends: false, implements: false }

/** What a connection says it does, when it says one of the known things. */
const saidInteraction = (value: unknown): Interaction | undefined => INTERACTIONS.find((known) => known.value === value)?.value

/** What a connection does. A file written before this was recorded says only whether the caller waits: one that did not wait was sending a message. */
export function interactionOf(edge: Pick<ModelEdge, 'props'>): Interaction {
  return saidInteraction(edge.props.interaction) ?? (edge.props.call === 'async' ? 'sends' : DEFAULT_INTERACTION)
}

/** Which end of a connection depends on the other: the tail of the arrow, except that a consumer is drawn at the head. */
export function dependentEndOf(edge: Pick<ModelEdge, 'props'>): 'from' | 'to' {
  return interactionOf(edge) === 'takes' ? 'to' : 'from'
}

/** The waiting that goes with what a connection does. */
export function callFor(interaction: Interaction): 'sync' | 'async' | 'unspecified' {
  if (interaction === 'unspecified') return 'unspecified'
  return WAITS[interaction] ? 'sync' : 'async'
}

/** Whether the one at the tail of the arrow waits for an answer. `call` is kept in the file beside `interaction`, for a version that reads only that. */
export function callOf(edge: Pick<ModelEdge, 'props'>): 'sync' | 'async' | 'unspecified' {
  return callFor(interactionOf(edge))
}

/**
 * A connection's properties after what it does was changed or wiped. Whether the caller waits
 * follows from that, and is written beside it as `call`: in its place where it had one, and first
 * otherwise. With nothing said about what the connection does, nothing is said about waiting.
 */
export function withCall(props: Props): Props {
  if (props.interaction === undefined || props.interaction === 'unspecified') return without(props, ['call'])
  const call = callFor(interactionOf({ props }))
  return 'call' in props ? Object.fromEntries(Object.entries(props).map(([key, value]) => (key === 'call' ? [key, call] : [key, value]))) : { call, ...props }
}

/** The properties left after some are taken away. */
export function without(props: Props, keys: readonly string[]): Props {
  return Object.fromEntries(Object.entries(props).filter(([key]) => !keys.includes(key)))
}

/**
 * A connection's properties after a change. This is the one place where what a connection does is
 * turned into whether the caller waits, which is written beside it as `call` for a version that
 * reads only that. A change that does not touch what the connection does leaves that alone, as a
 * connection from an older file has it.
 */
export function propertiesOf(stored: Props, props: Props, removeProps: readonly string[]): Props {
  const next = without({ ...stored, ...props }, removeProps)
  return 'interaction' in props || removeProps.includes('interaction') ? withCall(next) : next
}

/** How a connection is carried, when that is one of the ways with a name of its own. */
function carriedBy(edge: Pick<ModelEdge, 'props'>): string | undefined {
  // "Something else" is said in the label, not here.
  return PROTOCOLS.find((known) => known.value === edge.props.protocol && known.value !== 'other')?.label
}

/**
 * The words on a connection: its label when it has one, and otherwise what it says it does and how
 * it says it is carried. Nothing for a call carried in no stated way, and nothing for a connection
 * that says none of it, as one from an older file does not.
 */
export function wordsOf(edge: Pick<ModelEdge, 'props' | 'label'>): string {
  const written = edge.label?.trim()
  if (written) return written
  const said = saidInteraction(edge.props.interaction)
  const carried = carriedBy(edge)
  if (said === undefined) return carried ?? ''
  const does = INTERACTIONS.find((known) => known.value === said)?.word ?? said
  return carried && does ? `${carried} · ${does}` : (carried ?? does)
}

/**
 * A connection as a sentence: what the one at the tail of the arrow does to the one at its head.
 * The one who takes messages is the one at the head, since a queue and its consumer are drawn with
 * the arrow pointing at the consumer.
 */
export function describeConnection(edge: Pick<ModelEdge, 'props'>, tail: string, head: string): string {
  const carried = carriedBy(edge)
  const how = carried === undefined ? '' : edge.props.protocol === 'file' ? ' by file' : ` over ${carried}`
  switch (interactionOf(edge)) {
    case 'unspecified':
      return `${tail} connects to ${head}${how} (interaction unspecified)`
    case 'sends':
      return `${tail} sends messages to ${head}${how}`
    case 'takes':
      return `${head} takes messages from ${tail}${how}`
    case 'reads':
      return `${tail} reads from ${head}${how}`
    case 'writes':
      return `${tail} writes to ${head}${how}`
    case 'read-write':
      return `${tail} reads from and writes to ${head}${how}`
    case 'stream':
      return `${tail} streams to ${head}${how}`
    case 'uses':
      return `${tail} uses ${head}`
    // Nothing travels along these, so how a connection is carried is not said of them.
    case 'depends':
      return `${tail} depends on ${head}`
    case 'implements':
      return `${tail} implements ${head}`
    default:
      return `${tail} calls ${head}${how} and waits`
  }
}
