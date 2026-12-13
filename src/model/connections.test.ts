import { describe, expect, it } from 'vitest'
import { updateConnection, updateConnections, updateEdge } from './ops.ts'
import { callFor, callOf, describeConnection, interactionOf, nothingTravels, wordsOf } from './connections.ts'
import { edge, model } from '../testing/fixtures.ts'
import type { Props } from './types.ts'

const props = (stored: Props) => ({ props: stored })

describe('what a connection does', () => {
  it('is read from what is stored, and a file written before it was recorded is read as before', () => {
    expect(interactionOf(props({ interaction: 'reads' }))).toBe('reads')
    // Such a file says only whether the caller waits. One that did not wait was sending a message.
    expect(interactionOf(props({ call: 'async' }))).toBe('sends')
    expect(interactionOf(props({ call: 'sync' }))).toBe('call')
    expect(interactionOf(props({}))).toBe('call')
    // A value this version does not know is passed over, and what is known is read.
    expect(interactionOf(props({ interaction: 'teleports', call: 'async' }))).toBe('sends')
  })

  it('can be that the one depends on the other, or implements it', () => {
    expect(interactionOf(props({ interaction: 'depends' }))).toBe('depends')
    expect(interactionOf(props({ interaction: 'implements' }))).toBe('implements')
  })

  it('knows on which nothing travels: only a line that depends on something or implements it', () => {
    expect(nothingTravels(props({ interaction: 'depends' }))).toBe(true)
    expect(nothingTravels(props({ interaction: 'implements' }))).toBe(true)
    // A message, a stream and a use all have something go from the one to the other.
    for (const interaction of ['call', 'sends', 'takes', 'reads', 'writes', 'read-write', 'stream', 'uses'] as const) expect(nothingTravels(props({ interaction })), interaction).toBe(false)
    expect(nothingTravels(props({}))).toBe(false)
  })

  it('decides whether the one who starts it waits: only sending, taking, streaming, depending and implementing go on without waiting', () => {
    expect(callOf(props({ interaction: 'takes' }))).toBe('async')
    expect(callOf(props({ interaction: 'sends' }))).toBe('async')
    // A stream goes on while the connection is open, so nothing waits for it to finish.
    expect(callOf(props({ interaction: 'stream' }))).toBe('async')
    // Depending on something and implementing it say what the code is, and no request goes along the line to wait for.
    expect(callOf(props({ interaction: 'depends' }))).toBe('async')
    expect(callOf(props({ interaction: 'implements' }))).toBe('async')
    expect(callFor('depends')).toBe('async')
    for (const interaction of ['call', 'reads', 'writes', 'read-write', 'uses'] as const) expect(callOf(props({ interaction }))).toBe('sync')
    expect(callFor('writes')).toBe('sync')
  })
})

describe('the words on a connection', () => {
  const said = (stored: Props, label?: string) => wordsOf({ ...props(stored), ...(label === undefined ? {} : { label }) })

  it('are its label when it has one', () => {
    expect(said({ interaction: 'reads', protocol: 'sql' }, 'orders')).toBe('orders')
    expect(said({}, '   orders  ')).toBe('orders')
  })

  it('are nothing for a plain call carried in no stated way', () => {
    expect(said({})).toBe('')
    // A file from before what a connection does was recorded chose nothing, so it says nothing new.
    expect(said({ call: 'async' })).toBe('')
    expect(said({ call: 'sync', interaction: 'call' })).toBe('')
  })

  it('say how a call is carried, and what the others do', () => {
    expect(said({ protocol: 'http' })).toBe('HTTP')
    expect(said({ interaction: 'sends' })).toBe('sends')
    expect(said({ interaction: 'takes', protocol: 'websocket' })).toBe('WebSocket · takes')
    expect(said({ interaction: 'reads', protocol: 'sql' })).toBe('SQL · reads')
    expect(said({ interaction: 'writes' })).toBe('writes')
    expect(said({ interaction: 'read-write', protocol: 'sql' })).toBe('SQL · reads and writes')
    // Something else is said in the label, not here.
    expect(said({ protocol: 'other' })).toBe('')
  })

  it('say what a stream does and how it is carried, where carrying it by UDP is one of the named ways', () => {
    expect(said({ interaction: 'stream', protocol: 'udp' })).toBe('UDP · streams')
    expect(said({ interaction: 'stream' })).toBe('streams')
    expect(said({ interaction: 'uses' })).toBe('uses')
  })

  it('say that the one depends on the other, or implements it', () => {
    expect(said({ interaction: 'depends' })).toBe('depends on')
    expect(said({ interaction: 'implements' })).toBe('implements')
  })
})

describe('a connection read as a sentence', () => {
  const said = (stored: Props) => describeConnection(props(stored), 'Orders API', 'Orders DB')

  it('names what the one at the tail of the arrow does to the one at its head', () => {
    expect(said({})).toBe('Orders API calls Orders DB and waits')
    expect(said({ interaction: 'sends' })).toBe('Orders API sends messages to Orders DB')
    expect(said({ interaction: 'reads', protocol: 'sql' })).toBe('Orders API reads from Orders DB over SQL')
    expect(said({ interaction: 'writes' })).toBe('Orders API writes to Orders DB')
    expect(said({ interaction: 'read-write', protocol: 'sql' })).toBe('Orders API reads from and writes to Orders DB over SQL')
    expect(said({ interaction: 'call', protocol: 'grpc' })).toBe('Orders API calls Orders DB over gRPC and waits')
    expect(said({ protocol: 'file' })).toBe('Orders API calls Orders DB by file and waits')
  })

  it('names a stream, and a person using something, without saying that anyone waits', () => {
    expect(said({ interaction: 'stream', protocol: 'udp' })).toBe('Orders API streams to Orders DB over UDP')
    expect(said({ interaction: 'uses' })).toBe('Orders API uses Orders DB')
  })

  it('names a dependency and an implementation, with nothing about how it is carried, since nothing travels', () => {
    expect(said({ interaction: 'depends' })).toBe('Orders API depends on Orders DB')
    expect(said({ interaction: 'implements', protocol: 'http' })).toBe('Orders API implements Orders DB')
  })

  it('names the one who takes as the one at the head of the arrow, which is how a queue and its consumer are drawn', () => {
    expect(said({ interaction: 'takes' })).toBe('Orders DB takes messages from Orders API')
  })
})

describe('a change to what a connection does', () => {
  const before = model([],[edge('svc', 'db', { call: 'sync', timeoutMs: null })])

  it('is written with the waiting beside it, for a version that reads only that', () => {
    const next = updateConnection(before, 'svc->db', { interaction: 'takes' })

    expect(next.edges[0]?.props).toEqual({ call: 'async', timeoutMs: null, interaction: 'takes' })
    expect(callOf(next.edges[0]!)).toBe('async')
  })

  it('is written as one that does not wait when the one depends on the other, or implements it', () => {
    expect(updateConnection(before, 'svc->db', { interaction: 'depends' }).edges[0]?.props).toEqual({ call: 'async', timeoutMs: null, interaction: 'depends' })
    expect(updateConnection(before, 'svc->db', { interaction: 'implements' }).edges[0]?.props).toEqual({ call: 'async', timeoutMs: null, interaction: 'implements' })
  })

  it('goes with what is stored for the same connection at once, for several connections too', () => {
    const two = model([], [edge('a', 'b'), edge('b', 'c')])
    const next = updateConnections(two, ['a->b', 'b->c'], { interaction: 'reads' })

    expect(next.edges.map((e) => [e.props.interaction, e.props.call])).toEqual([
      ['reads', 'sync'],
      ['reads', 'sync'],
    ])
  })

  it('takes the waiting away again when what it does is put back to nothing', () => {
    const set = updateConnection(before, 'svc->db', { interaction: 'sends' })

    expect(updateConnection(set, 'svc->db', {}, ['interaction']).edges[0]?.props).toEqual({ timeoutMs: null })
  })

  it('leaves a connection alone whose what-it-does was not touched, as one from an older file is', () => {
    const older = model([], [edge('svc', 'db', { call: 'async', timeoutMs: null })])

    expect(updateConnection(older, 'svc->db', { timeoutMs: 500 }).edges[0]?.props).toEqual({ call: 'async', timeoutMs: 500 })
    // And choosing what a connection already does leaves its properties as they were.
    const chosen = updateConnection(older, 'svc->db', { interaction: 'sends' })
    expect(updateConnection(chosen, 'svc->db', { interaction: 'sends' }).edges[0]?.props).toEqual(chosen.edges[0]?.props)
  })

  it('is made the same way when a connection is changed in one go with its ends', () => {
    expect(updateEdge(before, 'svc->db', { props: { interaction: 'takes' } }).edges[0]?.props).toEqual({ call: 'async', timeoutMs: null, interaction: 'takes' })
  })
})
