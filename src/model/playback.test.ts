import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Flow, Step } from './types.ts'
import { frameOf } from './playback.ts'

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
      travelling: [{ edge: 'web->api', back: false }],
      caption: 'Step s2',
      into: null,
    })
    expect(frame.actor).toBeUndefined()
  })

  it('sends the dot back towards where it came from for a response', () => {
    expect(frameOf(m, browse, 3)).toMatchObject({ lit: new Set(['api', 'web']), travelling: [{ edge: 'api->web', back: true }] })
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
    expect(frameOf(m, browse, 4)).toMatchObject({ lit: new Set(['api', 'db']), down: new Set(['db']), travelling: [{ edge: 'api->db', back: false }] })
  })

  it('plays the steps of a parallel group with their parent, each caption on its own line', () => {
    const flow: Flow = {
      ...browse,
      steps: [{ ...hop('s1', 'web->api'), parallel: [hop('s2', 'api->db'), { id: 's3', type: 'process', caption: 'Writes the audit record.', nodes: ['db'] }] }],
    }

    const frame = frameOf(m, flow, 0)

    expect(frame).toMatchObject({ whole: false, lit: new Set(['web', 'api', 'db']), travelling: [{ edge: 'web->api', back: false }, { edge: 'api->db', back: false }] })
    expect(frame.caption).toBe('Step s1\nStep s2\nWrites the audit record.')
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
