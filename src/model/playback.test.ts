import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Flow, Model, Step } from './types.ts'
import { frameAt, frameOf, MAX_INTO_DEPTH, stepHoldMs, traceOf } from './playback.ts'
import type { Travel } from './playback.ts'

const hop = (id: string, edgeId: string, type: Step['type'] = 'message'): Step => ({ id, type, caption: `Step ${id}`, edge: edgeId })

/** web → api → db, with a second connection from api back to web. */
const drawn = () =>
  model([node('web', 'client'), node('api', 'service'), node('db', 'database')], [edge('web', 'api'), edge('api', 'db'), edge('api', 'web', {}, 'api->web')])

const browse: Flow = {
  id: 'flow1',
  name: 'Browse',
  steps: [
    { id: 's1', type: 'intro', caption: 'A user opens the site.', nodes: ['web'] },
    hop('s2', 'web->api'),
    hop('s3', 'api->db'),
    hop('s4', 'api->web', 'response'),
    { id: 's5', type: 'timeout', caption: 'The save times out.', edge: 'api->db', failedNodes: ['db'] },
    { id: 's6', type: 'conclusion', caption: 'That is the usual path.' },
  ],
}

describe('the frame of a step', () => {
  const m = drawn()

  it('shows the whole diagram before the first step and after the last', () => {
    const atRest = { step: undefined, whole: true, lit: new Set(), down: new Set(), travelling: [], caption: '', into: null }
    expect(frameOf(m, browse, -1)).toEqual({ ...atRest, index: -1 })
    expect(frameOf(m, browse, 6)).toEqual({ ...atRest, index: 6 })
    // A place past the end is the end.
    expect(frameOf(m, browse, 99).index).toBe(6)
    expect(frameOf(m, { id: 'flow2', name: 'Nothing yet', steps: [] }, 0)).toEqual({ ...atRest, index: 0 })
  })

  it('lights the blocks a step names and the two ends of its connection, and sends a dot along it', () => {
    const frame = frameOf(m, browse, 1)

    expect(frame).toEqual({
      step: browse.steps[1],
      index: 1,
      whole: false,
      lit: new Set(['web', 'api']),
      down: new Set(),
      travelling: [{ edge: 'web->api', back: false, kind: 'call' }],
      caption: 'Step s2',
      into: null,
    })
    expect(frame.actor).toBeUndefined()
  })

  it('sends the dot back towards where it came from for a response', () => {
    expect(frameOf(m, browse, 3)).toMatchObject({ lit: new Set(['api', 'web']), travelling: [{ edge: 'api->web', back: true, kind: 'call' }] })
  })

  it('sends no dot for a step that works on a block, and lights that block', () => {
    const flow: Flow = { ...browse, steps: [{ id: 's1', type: 'process', caption: 'Checks the claim.', actor: 'Claims service', nodes: ['api'] }] }

    expect(frameOf(m, flow, 0)).toEqual({
      step: flow.steps[0],
      index: 0,
      whole: false,
      lit: new Set(['api']),
      down: new Set(),
      travelling: [],
      caption: 'Checks the claim.',
      actor: 'Claims service',
      into: null,
    })
  })

  it('goes into another diagram through the first block a step lights that opens one kept there, and nowhere when none does', () => {
    // The API opens a diagram that is kept, the web client one that was removed, and the store nothing.
    const linked = { ...m, nodes: m.nodes.map((block) => (block.id === 'api' ? { ...block, opens: 'd1' } : block.id === 'web' ? { ...block, opens: 'gone' } : block)) }
    const kept = new Set(['d1'])
    const diving: Flow = { id: 'flow2', name: 'Inside', steps: [{ id: 'd1', type: 'process', caption: 'Inside the API.', nodes: ['db', 'api'], into: true }] }

    // The first block lit that opens a diagram kept here is the API. The store comes first but opens nothing.
    expect(frameOf(linked, diving, 0, kept).into).toBe('api')
    expect(frameOf(linked, browse, 0, kept).into).toBeNull()
    // A step that names no block that is in the diagram stays.
    expect(frameOf(linked, { ...diving, steps: [{ ...diving.steps[0]!, nodes: ['nope'] }] }, 0, kept).into).toBeNull()
    // The only block it lights opens a diagram that is not kept here: the step plays as an ordinary step.
    expect(frameOf(linked, { ...diving, steps: [{ ...diving.steps[0]!, nodes: ['web'] }] }, 0, kept)).toMatchObject({ whole: false, lit: new Set(['web']), into: null })
    // With the kept diagrams not named, every link counts.
    expect(frameOf(linked, { ...diving, steps: [{ ...diving.steps[0]!, nodes: ['web'] }] }, 0).into).toBe('web')
  })

  it('shows an intro or a conclusion as the whole diagram', () => {
    expect(frameOf(m, browse, 0)).toMatchObject({ whole: true, lit: new Set(['web']), caption: 'A user opens the site.' })
    expect(frameOf(m, browse, 5)).toMatchObject({ whole: true, lit: new Set(), caption: 'That is the usual path.' })
  })

  it('does not show the whole diagram for an intro or a conclusion that goes into another one, so the view can rest on what it lights', () => {
    const linked = { ...m, nodes: m.nodes.map((block) => (block.id === 'api' ? { ...block, opens: 'd1' } : block)) }
    const opening: Flow = { id: 'flow2', name: 'Inside', steps: [{ id: 'd1', type: 'intro', caption: 'Every night the files are loaded.', nodes: ['web', 'api'], into: true }] }
    const kept = new Set(['d1'])

    // The view is to rest on what the step lights before the other diagram is shown, so the whole diagram is not fitted.
    expect(frameOf(linked, opening, 0, kept)).toMatchObject({ whole: false, lit: new Set(['web', 'api']), into: 'api' })
    // A step that names no block that is in the diagram goes nowhere, so it is shown like any other intro.
    expect(frameOf(linked, { ...opening, steps: [{ ...opening.steps[0]!, nodes: ['nope'] }] }, 0, kept)).toMatchObject({ whole: true, into: null })
    // Nor does one whose diagram is not kept.
    expect(frameOf(linked, opening, 0, new Set())).toMatchObject({ whole: true, into: null })
  })

  it('marks the blocks that are down', () => {
    expect(frameOf(m, browse, 4)).toMatchObject({ lit: new Set(['api', 'db']), down: new Set(['db']), travelling: [{ edge: 'api->db', back: false, kind: 'timeout' }] })
  })

  it('plays the steps of a parallel group with their parent, each caption on its own line', () => {
    const flow: Flow = {
      ...browse,
      steps: [{ ...hop('s1', 'web->api'), parallel: [hop('s2', 'api->db'), { id: 's3', type: 'process', caption: 'Writes the audit record.', nodes: ['db'] }] }],
    }

    const frame = frameOf(m, flow, 0)

    expect(frame).toMatchObject({ whole: false, lit: new Set(['web', 'api', 'db']), travelling: [{ edge: 'web->api', back: false, kind: 'call' }, { edge: 'api->db', back: false, kind: 'call' }] })
    expect(frame.caption).toBe('Step s1\nStep s2\nWrites the audit record.')
  })

  it('plays the nested parts of a parallel group with their parent too, each caption on its own line', () => {
    const flow: Flow = {
      ...browse,
      steps: [
        {
          ...hop('s1', 'web->api'),
          parallel: [{ ...hop('s2', 'api->db'), parallel: [hop('s3', 'api->web')] }],
        },
      ],
    }

    const frame = frameOf(m, flow, 0)

    expect(frame).toMatchObject({
      whole: false,
      lit: new Set(['web', 'api', 'db']),
      travelling: [
        { edge: 'web->api', back: false, kind: 'call' },
        { edge: 'api->db', back: false, kind: 'call' },
        { edge: 'api->web', back: false, kind: 'call' },
      ],
    })
    expect(frame.caption).toBe('Step s1\nStep s2\nStep s3')
  })

  it('skips a block or a connection that is not in the diagram, and still shows the step', () => {
    const flow: Flow = { ...browse, steps: [{ id: 's1', type: 'timeout', caption: 'The cache is gone.', edge: 'ghost->web', nodes: ['ghost', 'web'], failedNodes: ['ghost'] }] }

    expect(frameOf(m, flow, 0)).toEqual({
      step: flow.steps[0],
      index: 0,
      whole: false,
      lit: new Set(['web']),
      down: new Set(),
      travelling: [],
      caption: 'The cache is gone.',
      into: null,
    })
  })

  it('counts the steps a variant shares with the flow it varies', () => {
    const variant: Flow = { ...browse, id: 'flow2', name: 'Nothing answers', base: 'flow1', branchAfter: 's3', steps: [hop('s7', 'api->web', 'fallback')] }
    const both = { ...m, flows: [browse, variant] }

    expect(frameOf(both, variant, 1)).toMatchObject({ index: 1, step: browse.steps[1] })
    expect(frameOf(both, variant, 3)).toMatchObject({ index: 3, whole: false, travelling: [{ edge: 'api->web', back: false }], caption: 'Step s7' })
    expect(frameOf(both, variant, 4)).toMatchObject({ index: 4, whole: true })
  })
})

describe('how a dot travels, from the kind of step', () => {
  const drawn = (): Model =>
    model(
      [node('web', 'client'), node('api', 'service'), node('db', 'database'), node('standby', 'externalSystem')],
      [edge('web', 'api'), edge('api', 'db', { call: 'sync', circuitBreaker: true }), edge('api', 'standby', { call: 'sync', circuitBreaker: true })],
    )
  const flow = (steps: Step[]): Flow => ({ id: 'flow1', name: 'A talk', steps })

  it('carries a dot that stops and a clock for a step that times out', () => {
    const frame = frameOf(drawn(), flow([{ id: 's1', type: 'timeout', caption: 'The call times out.', edge: 'api->db' }]), 0)

    expect(frame.travelling).toEqual([{ edge: 'api->db', back: false, kind: 'timeout' }])
  })

  it('carries a dot that repeats for a step that tries again', () => {
    const frame = frameOf(drawn(), flow([{ id: 's1', type: 'retry', caption: 'It tries again.', edge: 'api->db' }]), 0)

    expect(frame.travelling).toEqual([{ edge: 'api->db', back: false, kind: 'retry' }])
  })

  it('carries a dot that turns back for a fallback through a breaker, and a plain dot without one', () => {
    const open = frameOf(drawn(), flow([{ id: 's1', type: 'fallback', caption: 'The breaker opens, and the standby takes it.', edge: 'api->standby' }]), 0)
    expect(open.travelling).toEqual([{ edge: 'api->standby', back: false, kind: 'breaker' }])

    const withoutBreaker = model([node('web', 'client'), node('api', 'service')], [edge('web', 'api', { call: 'sync' })])
    const plain = frameOf(withoutBreaker, flow([{ id: 's1', type: 'fallback', caption: 'The other way.', edge: 'web->api' }]), 0)
    expect(plain.travelling).toEqual([{ edge: 'web->api', back: false, kind: 'call' }])
  })

  it('carries a plain dot for a call and its answer, as it always did', () => {
    const frame = frameOf(drawn(), flow([{ id: 's1', type: 'message', caption: 'Ask.', edge: 'web->api' }]), 0)
    expect(frame.travelling).toEqual([{ edge: 'web->api', back: false, kind: 'call' }])

    const answered = frameOf(drawn(), flow([{ id: 's1', type: 'response', caption: 'Answer.', edge: 'web->api' }]), 0)
    expect(answered.travelling).toEqual([{ edge: 'web->api', back: true, kind: 'call' }])
  })
})

describe('multi-level trace across diagrams', () => {
  const d0 = model([{ ...node('gw', 'service'), opens: 'd1' }, node('q', 'queue')], [edge('gw', 'q')])
  const d1 = model([{ ...node('api', 'service'), opens: 'd2' }, node('c1', 'cache')], [edge('api', 'c1')])
  const d2 = model([{ ...node('repo', 'service'), opens: 'd3' }, node('db', 'database')], [edge('repo', 'db')])
  const d3 = model([{ ...node('pool', 'service'), opens: 'd4' }, node('conn', 'database')], [edge('pool', 'conn')])
  const d4 = model([node('leaf', 'service')], [])

  const diagrams = new Map<string, Model>([
    ['d0', d0],
    ['d1', d1],
    ['d2', d2],
    ['d3', d3],
    ['d4', d4],
  ])

  const deepFlow: Flow = {
    id: 'deep',
    name: 'All the way down',
    steps: [
      { id: 's1', type: 'process', caption: 'Into d1', nodes: ['gw'], into: true },
      { id: 's2', type: 'message', caption: 'In d1', diagram: 'd1', edge: 'api->c1' },
      { id: 's3', type: 'process', caption: 'Into d2', diagram: 'd1', nodes: ['api'], into: true },
      { id: 's4', type: 'message', caption: 'In d2', diagram: 'd2', edge: 'repo->db' },
      { id: 's5', type: 'process', caption: 'Into d3', diagram: 'd2', nodes: ['repo'], into: true },
      { id: 's6', type: 'message', caption: 'In d3', diagram: 'd3', edge: 'pool->conn' },
      { id: 's7', type: 'process', caption: 'Past depth three', diagram: 'd3', nodes: ['pool'], into: true },
      { id: 's8', type: 'message', caption: 'Out to d2', diagram: 'd2', edge: 'repo->db', out: true },
      { id: 's9', type: 'message', caption: 'Out to d0', edge: 'gw->q', out: true },
    ],
  }

  it('tracks depth up to three, caps further into, and returns via out', () => {
    expect(MAX_INTO_DEPTH).toBe(3)
    const places = traceOf('d0', deepFlow.steps, diagrams)

    expect(places.map((place) => [place.diagramId, place.depth])).toEqual([
      ['d0', 0],
      ['d1', 1],
      ['d1', 1],
      ['d2', 2],
      ['d2', 2],
      ['d3', 3],
      ['d3', 3],
      ['d2', 2],
      ['d0', 0],
    ])
    // Depth 3 cannot go into d4.
    expect(places[6]?.into).toBeNull()
    expect(frameAt('d0', diagrams, deepFlow, 6).into).toBeNull()
    // Depth 2 resolves its own edge and trail.
    expect(frameAt('d0', diagrams, deepFlow, 3)).toMatchObject({
      diagramId: 'd2',
      depth: 2,
      lit: new Set(['repo', 'db']),
      travelling: [{ edge: 'repo->db', back: false, kind: 'call' }],
      trail: [
        { diagram: 'd0', block: 'gw' },
        { diagram: 'd1', block: 'api' },
      ],
    })
    // Returning to d0 resolves against d0.
    expect(frameAt('d0', diagrams, deepFlow, 8)).toMatchObject({
      diagramId: 'd0',
      depth: 0,
      lit: new Set(['gw', 'q']),
      trail: [],
    })
  })

  it('also pops when out is marked on the leaving child step', () => {
    const leavingFlow: Flow = {
      id: 'leave',
      name: 'Leave from child',
      steps: [
        { id: 's1', type: 'process', caption: 'Into d1', nodes: ['gw'], into: true },
        { id: 's2', type: 'message', caption: 'In d1, leaving', diagram: 'd1', edge: 'api->c1', out: true },
        { id: 's3', type: 'message', caption: 'Back in d0', edge: 'gw->q' },
      ],
    }

    const places = traceOf('d0', leavingFlow.steps, diagrams)
    expect(places.map((place) => [place.diagramId, place.depth])).toEqual([
      ['d0', 0],
      ['d1', 1],
      ['d0', 0],
    ])
  })

  it('keeps words and strips marks when a diagram is missing during playback', () => {
    const withoutD2 = new Map(diagrams)
    withoutD2.delete('d2')

    const frame = frameAt('d0', withoutD2, deepFlow, 3)
    expect(frame).toMatchObject({
      diagramId: 'd2',
      missingDiagram: 'd2',
      caption: 'In d2',
      whole: true,
      into: null,
    })
    expect(frame.lit.size).toBe(0)
    expect(frame.travelling).toEqual([])
  })

  it('places sibling diagrams under their shared parent in the breadcrumb', () => {
    const parent = model([{ ...node('a', 'service'), opens: 'sibA' }, { ...node('b', 'service'), opens: 'sibB' }], [])
    const sibA = model([node('leafA', 'service')], [])
    const sibB = model([node('leafB', 'service')], [])
    const siblingMap = new Map<string, Model>([
      ['parent', parent],
      ['sibA', sibA],
      ['sibB', sibB],
    ])
    const across: Step[] = [
      { id: 's1', type: 'process', caption: 'Into A', nodes: ['a'], into: true },
      { id: 's2', type: 'process', caption: 'In A', diagram: 'sibA', nodes: ['leafA'] },
      { id: 's3', type: 'process', caption: 'In B', diagram: 'sibB', nodes: ['leafB'] },
    ]

    const places = traceOf('parent', across, siblingMap)
    expect(places.map((place) => ({ diagramId: place.diagramId, depth: place.depth, trail: place.trail }))).toEqual([
      { diagramId: 'parent', depth: 0, trail: [] },
      { diagramId: 'sibA', depth: 1, trail: [{ diagram: 'parent', block: 'a' }] },
      { diagramId: 'sibB', depth: 1, trail: [{ diagram: 'parent', block: 'b' }] },
    ])
  })

  it('ignores foreign-diagram marks when playing a single diagram via frameOf', () => {
    const home = model([node('db1', 'database')], [])
    const scenario: Flow = {
      id: 'f',
      name: 'Cross',
      steps: [{ id: 's1', type: 'process', caption: 'In child', diagram: 'child', nodes: ['db1'] }],
    }

    const frame = frameOf(home, scenario, 0)
    expect(frame.lit.size).toBe(0)
  })
})

describe('stepHoldMs', () => {
  const hold = (caption: string, travelling: readonly Travel[] = []) => stepHoldMs({ caption, travelling })

  it('reads the caption at 2.5 words a second', () => {
    expect(hold('The collector gathers the files.')).toBe(2000)
  })

  it('caps a long caption at six seconds', () => {
    expect(hold('The stock service never answers the reserve call after eight seconds the timeout trips and the saga starts to compensate')).toBe(6000)
  })

  it("holds a step with a dot for the dot's one run", () => {
    expect(hold('Ledger records it.', [{ edge: 'e1', back: false, kind: 'call' }])).toBe(1600)
  })

  it('reads a parallel group as one caption', () => {
    expect(hold('A sends the order now.\nB saves the order now.')).toBe(4000)
  })

  it('never shows a step for less than the floor', () => {
    expect(hold('')).toBe(800)
    expect(hold('Go.')).toBe(800)
  })
})
