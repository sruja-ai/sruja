import { describe, expect, it } from 'vitest'
import { sequenceOf } from './sequence.ts'
import type { Flow, Model } from './types.ts'
import { edge, model, node } from '../testing/fixtures.ts'

/**
 * The sequence read from a scenario: a lifeline for each block it touches, and a row for each step.
 * Nothing is written anywhere: the sequence is read again each time, so it cannot disagree with the
 * scenario it comes from (spec 12).
 */

/** A service with a store, a gate, a cache and a queue; the service opens the diagram of its parts. */
const drawing = (): Model =>
  model(
    [
      node('lb1', 'load-balancer'),
      { ...node('svc1', 'service'), opens: 'd2' },
      node('db1', 'database'),
      node('cache1', 'cache'),
      node('queue1', 'queue'),
    ],
    [edge('svc1', 'db1', {}, 'svc-db'), edge('svc1', 'cache1', {}, 'svc-cache'), edge('svc1', 'queue1', {}, 'svc-queue')],
  )

/** A scenario with a step of every kind. */
const scenario = (): Flow => ({
  id: 'flow1',
  name: 'A request',
  steps: [
    { id: 's1', type: 'intro', caption: 'Someone arrives.' },
    { id: 's2', type: 'message', caption: 'The service asks for the record.', edge: 'svc-db' },
    { id: 's3', type: 'response', caption: 'The store answers.', edge: 'svc-db' },
    { id: 's4', type: 'process', caption: 'The gate lets them in.', nodes: ['lb1'] },
    { id: 's5', type: 'timeout', caption: 'The call times out.', edge: 'svc-db', failedNodes: ['db1'] },
    { id: 's6', type: 'message', caption: 'Both go on at once.', edge: 'svc-cache', parallel: [{ id: 's7', type: 'message', caption: 'The queue takes a copy.', edge: 'svc-queue' }] },
    { id: 's8', type: 'process', caption: 'Inside the service.', nodes: ['svc1'], into: true },
    { id: 's9', type: 'conclusion', caption: 'Done.' },
  ],
})

describe('the sequence read from a scenario', () => {
  it('has one lifeline for each block the scenario touches, in the order of first appearance', () => {
    const seen = sequenceOf(drawing(), scenario())

    expect(seen.participants).toEqual(['svc1', 'db1', 'lb1', 'cache1', 'queue1'])
  })

  it('counts no note among the lifelines: a note is words beside the diagram, not a part of it', () => {
    const withNote: Model = {
      ...drawing(),
      nodes: [...drawing().nodes, node('n1', 'note')],
    }
    const flow: Flow = { ...scenario(), steps: [{ id: 's1', type: 'process', caption: 'Marked.', nodes: ['n1'] }] }

    expect(sequenceOf(withNote, flow).participants).toEqual([])
  })

  it('draws a step that travels a connection as an arrow between its two blocks', () => {
    const seen = sequenceOf(drawing(), scenario())

    const asked = seen.rows[1]
    expect(asked).toMatchObject({ kind: 'message', from: 'svc1', to: 'db1', waits: false })
  })

  it('draws a step that waits for an answer as a full arrow going back', () => {
    const seen = sequenceOf(drawing(), scenario())

    const answered = seen.rows[2]
    expect(answered).toMatchObject({ kind: 'message', from: 'db1', to: 'svc1', waits: true })
  })

  it('draws a step that names blocks and no connection as a note across them', () => {
    const seen = sequenceOf(drawing(), scenario())

    const gate = seen.rows[3]
    expect(gate).toMatchObject({ kind: 'note', across: ['lb1'] })
  })

  it('draws a step that names nothing across the whole width', () => {
    const seen = sequenceOf(drawing(), scenario())

    expect(seen.rows[0]).toMatchObject({ kind: 'note', across: [] })
    expect(seen.rows.at(-1)).toMatchObject({ kind: 'note', across: [] })
  })

  it('boxes the steps that play at the same time, each part with its own arrow', () => {
    const seen = sequenceOf(drawing(), scenario())

    const together = seen.rows[5]
    expect(together).toMatchObject({ kind: 'parallel' })
    if (together?.kind !== 'parallel') return
    expect(together.parts).toHaveLength(2)
    expect(together.parts[0]).toMatchObject({ kind: 'message', from: 'svc1', to: 'cache1' })
    expect(together.parts[1]).toMatchObject({ kind: 'message', from: 'svc1', to: 'queue1' })
  })

  it('sets a block out of action aside from the step that marks it down', () => {
    const seen = sequenceOf(drawing(), scenario())

    expect(seen.downFrom).toEqual([{ id: 'db1', at: 4 }])
  })

  it('gives a step that goes into another diagram a box of its own, through the block it lights', () => {
    const seen = sequenceOf(drawing(), scenario())

    expect(seen.rows[6]).toMatchObject({ kind: 'into', through: 'svc1' })
  })

  it('plays a step marked to go in as an ordinary one when its diagram is no longer opened', () => {
    const alone = drawing().nodes.map((one) => {
      const { opens: _gone, ...rest } = one
      return rest
    })
    const seen = sequenceOf({ ...drawing(), nodes: alone }, scenario())

    expect(seen.rows[6]).toMatchObject({ kind: 'note', across: ['svc1'] })
  })

  it('marks where a variant branches from the scenario it varies', () => {
    const flow: Flow = {
      id: 'flow2',
      name: 'What if the store is slow?',
      base: 'flow1',
      branchAfter: 's2',
      steps: [{ id: 's10', type: 'fallback', caption: 'The cache answers instead.', edge: 'svc-cache' }],
    }
    // A variant lives in the same file as the scenario it varies, so the base is found there.
    const seen = sequenceOf({ ...drawing(), flows: [scenario()] }, flow)

    // The steps it shares come first, then the branch, then its own.
    expect(seen.rows.slice(0, 3).map((row) => row.kind)).toEqual(['note', 'message', 'branch'])
    expect(seen.rows[3]).toMatchObject({ kind: 'message', from: 'svc1', to: 'cache1' })
  })

  it('says nothing of a variant whose scenario is gone', () => {
    const flow: Flow = { id: 'flow3', name: 'On its own', base: 'gone', steps: [{ id: 's1', type: 'note', caption: 'Still plays.' }] }
    const seen = sequenceOf(drawing(), flow)

    expect(seen.rows).toHaveLength(1)
    expect(seen.rows[0]!.kind).not.toBe('branch')
  })

  it('draws nothing for a scenario with no steps', () => {
    const seen = sequenceOf(drawing(), { id: 'flow1', name: 'Empty', steps: [] })

    expect(seen.participants).toEqual([])
    expect(seen.rows).toEqual([])
  })
})

describe('a block marked down inside a step that plays at the same time', () => {
  it('is crossed out from that step on, as one marked down on its own is', () => {
    const flow: Flow = {
      id: 'flow1',
      name: 'A request',
      steps: [
        {
          id: 's1',
          type: 'message',
          caption: 'Both go on at once.',
          edge: 'svc-db',
          parallel: [{ id: 's2', type: 'timeout', caption: 'The cache stops.', edge: 'svc-cache', failedNodes: ['cache1'] }],
        },
      ],
    }
    const seen = sequenceOf(drawing(), flow)

    expect(seen.downFrom).toEqual([{ id: 'cache1', at: 0 }])
  })
})

describe('a sequence across multiple levels', () => {
  it('gathers lifelines from every diagram touched and groups them into bands per diagram', () => {
    const child: Model = model(
      [node('router', 'service'), node('db1', 'database')],
      [edge('router', 'db1', {}, 'r-db')],
    )
    const flow: Flow = {
      id: 'flow1',
      name: 'End to end',
      steps: [
        { id: 's1', type: 'message', caption: 'LB to svc.', edge: 'svc-db' },
        { id: 's2', type: 'process', caption: 'Into svc.', nodes: ['svc1'], into: true },
        { id: 's3', type: 'message', diagram: 'd2', caption: 'Router writes child DB.', edge: 'r-db', out: true },
        { id: 's4', type: 'message', caption: 'Emit event.', edge: 'svc-queue' },
      ],
    }
    const scope = {
      homeId: 'top',
      diagrams: new Map([
        ['top', drawing()],
        ['d2', child],
      ]),
    }

    const seen = sequenceOf(drawing(), flow, scope)

    expect(seen.bands).toEqual([
      { diagramId: 'top', participants: ['svc1', 'db1', 'queue1'] },
      { diagramId: 'd2', participants: ['d2:router', 'd2:db1'] },
    ])
    expect(seen.rows[2]).toMatchObject({ kind: 'message', from: 'd2:router', to: 'd2:db1' })
  })

  it('keeps words as a note when a step references a missing diagram', () => {
    const flow: Flow = {
      id: 'flow1',
      name: 'Missing child',
      steps: [{ id: 's1', type: 'message', diagram: 'gone', caption: 'Lost step.', edge: 'e1' }],
    }
    const seen = sequenceOf(drawing(), flow, { homeId: 'top', diagrams: new Map([['top', drawing()]]) })

    expect(seen.rows[0]).toMatchObject({ kind: 'note', across: [] })
  })
})
