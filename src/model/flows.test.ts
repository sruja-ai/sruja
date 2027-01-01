import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { removeElements } from './ops.ts'
import type { Flow, Model, Step } from './types.ts'
import { core } from '../packs/core/manifest.ts'
import { addFlow, addStep, duplicateFlow, endOfIn, flowsOf, intoStep, moveStep, recordedStepIn, removeFlow, removeStep, renameFlow, stepsOf, updateStep, whatIfStep } from './flows.ts'
import { dropDiagramSteps, repointBlocks, repointEdges, retainDiagramMarks } from './flowTargets.ts'
import { readFlows } from './flowsRead.ts'

const hop = (id: string, edgeId: string): Step => ({ id, type: 'message', caption: 'A calls B', edge: edgeId })
const note = (id: string, caption = 'Something happens'): Step => ({ id, type: 'note', caption })

/** web → api → db. */
const drawn = (): Model => model([node('web', 'client'), node('api', 'service'), node('db', 'database')], [edge('web', 'api'), edge('api', 'db')])

const browse: Flow = {
  id: 'flow1',
  name: 'Browse',
  steps: [{ id: 's1', type: 'intro', caption: 'A user opens the site.' }, hop('s2', 'web->api'), hop('s3', 'api->db')],
}

/** What happens in the flow above when the database stops answering after the first two steps. */
const variant: Flow = { id: 'flow2', name: 'Database is down', base: 'flow1', branchAfter: 's2', steps: [{ id: 's4', type: 'timeout', caption: 'The save times out.' }] }

const idsOf = (m: Pick<Model, 'flows'>) => flowsOf(m).map((flow) => flow.steps.map((step) => step.id))
const at = (m: Pick<Model, 'flows'>, index: number): Flow => {
  const flow = flowsOf(m)[index]
  if (!flow) throw new Error(`there is no flow ${index}`)
  return flow
}

describe('a draft of what goes wrong from a step', () => {
  const m = drawn()

  it('is nothing for a step that takes no connection, or for no step', () => {
    expect(whatIfStep(m, note('s1'), 'times-out')).toBeUndefined()
    expect(whatIfStep(m, undefined, 'is-down')).toBeUndefined()
  })

  it('says the call times out, naming the blocks it runs between', () => {
    expect(whatIfStep(m, hop('s2', 'api->db'), 'times-out')).toEqual({ type: 'timeout', caption: 'The call from api to db times out.', edge: 'api->db' })
  })

  it('says the block the call reaches is down, and marks that block', () => {
    expect(whatIfStep(m, hop('s2', 'api->db'), 'is-down')).toEqual({ type: 'timeout', caption: 'db is down.', edge: 'api->db', failedNodes: ['db'] })
  })

  it('follows the way the step runs: a response is a call back to where its connection starts', () => {
    const answer: Step = { id: 's3', type: 'response', caption: 'db answers api', edge: 'api->db' }

    expect(whatIfStep(m, answer, 'times-out')?.caption).toBe('The call from db to api times out.')
    expect(whatIfStep(m, answer, 'is-down')).toEqual({ type: 'timeout', caption: 'api is down.', edge: 'api->db', failedNodes: ['api'] })
  })
})

describe('the steps of a flow as they play', () => {
  const m = { ...drawn(), flows: [browse, variant] }

  it('are its own steps', () => {
    expect(stepsOf(m, browse).map((step) => step.id)).toEqual(['s1', 's2', 's3'])
  })

  it('start, for a variant, with the steps of the flow it varies up to the one it branches after', () => {
    expect(stepsOf(m, variant).map((step) => step.id)).toEqual(['s1', 's2', 's4'])
    // With no step named, all of the other flow's steps come first.
    expect(stepsOf(m, { ...variant, branchAfter: undefined }).map((step) => step.id)).toEqual(['s1', 's2', 's3', 's4'])
  })

  it('are only its own when the flow it varies, or the step it branches after, is not there', () => {
    expect(stepsOf({ flows: [variant] }, variant).map((step) => step.id)).toEqual(['s4'])
    expect(stepsOf(m, { ...variant, branchAfter: 'nowhere' }).map((step) => step.id)).toEqual(['s4'])
  })
})

describe('the flows of a diagram', () => {
  it('are added at the end with a free id and a name, and nothing is added when a flow is not there to change', () => {
    const first = addFlow(model())
    const second = addFlow(first, '  Nightly load  ')

    expect(first.flows).toEqual([{ id: 'flow1', name: 'Flow 1', steps: [] }])
    expect(second.flows?.map((flow) => [flow.id, flow.name])).toEqual([
      ['flow1', 'Flow 1'],
      ['flow2', 'Nightly load'],
    ])
    // A name of nothing but spaces counts as no name.
    expect(addFlow(model(), '   ').flows?.[0]?.name).toBe('Flow 1')
    expect(renameFlow(second, 'flow1', '   ')).toBe(second)
    expect(renameFlow(second, 'flow1', 'Flow 1')).toBe(second)
    expect(renameFlow(second, 'nowhere', 'Sign in')).toBe(second)
    expect(removeFlow(second, 'nowhere')).toBe(second)
    expect(duplicateFlow(second, 'nowhere')).toBe(second)
  })

  it('are renamed with the name trimmed', () => {
    const m = drawn()

    expect(renameFlow(m, 'nowhere', 'Sign in')).toBe(m)
    expect(renameFlow({ ...m, flows: [browse] }, 'flow1', '  Sign in  ').flows?.[0]?.name).toBe('Sign in')
  })

  it('are copied with a new id and new step ids, inside parallel steps too, leaving the first as it was', () => {
    const m = { ...drawn(), flows: [browse, { ...variant, steps: [{ ...note('s4'), parallel: [hop('s5', 'api->db')] }] }] }

    const copy = duplicateFlow(m, 'flow2')

    expect(copy.flows?.[0]).toBe(m.flows?.[0])
    expect(copy.flows?.[1]).toBe(m.flows?.[1])
    expect(copy.flows?.[2]).toEqual({
      id: 'flow3',
      name: 'Database is down (copy)',
      steps: [{ id: 's6', type: 'note', caption: 'Something happens', parallel: [{ id: 's7', type: 'message', caption: 'A calls B', edge: 'api->db' }] }],
    })
    expect(duplicateFlow(copy, 'flow2').flows?.at(-1)?.name).toBe('Database is down (copy 2)')
  })

  it('are taken away, and a variant of the one removed keeps its own steps without saying what it varied', () => {
    const m = { ...drawn(), flows: [browse, variant] }

    expect(removeFlow(m, 'flow2').flows).toEqual([browse])
    expect(removeFlow(m, 'flow1').flows).toEqual([{ id: 'flow2', name: 'Database is down', steps: variant.steps }])
    // The list goes with the last one.
    expect('flows' in removeFlow(removeFlow(m, 'flow2'), 'flow1')).toBe(false)
  })
})

describe('the steps of a flow', () => {
  const m = { ...drawn(), flows: [browse, variant] }

  it('are added at the end, or at a place among the steps, with an id no step of any flow has', () => {
    expect(addStep(m, 'flow2', note('Whatever')).flows?.[1]?.steps.map((step) => step.id)).toEqual(['s4', 's5'])
    expect(addStep(m, 'flow1', note('Whatever'), 1).flows?.[0]?.steps.map((step) => step.id)).toEqual(['s1', 's5', 's2', 's3'])
    // A place past either end is the end itself.
    expect(addStep(m, 'flow1', note('Whatever'), 99).flows?.[0]?.steps.map((step) => step.id)).toEqual(['s1', 's2', 's3', 's5'])
    expect(addStep(m, 'flow1', note('Whatever'), -4).flows?.[0]?.steps.map((step) => step.id)).toEqual(['s5', 's1', 's2', 's3'])
    expect(addStep(m, 'nowhere', note('Whatever'))).toBe(m)

    // A step inside a parallel group holds its id too.
    const grouped: Flow = { id: 'flow1', name: 'Fan-out', steps: [{ ...note('s1'), parallel: [note('s2')] }] }
    expect(idsOf(addStep({ ...model(), flows: [grouped] }, 'flow1', note('Whatever')))).toEqual([['s1', 's3']])
  })

  it('are changed in place, and a field set to undefined is taken away', () => {
    const changed = updateStep(m, 'flow1', 's2', { type: 'response', caption: 'The browser asks again.', actor: 'Browser' })
    expect(at(changed, 0).steps[1]).toEqual({ id: 's2', type: 'response', caption: 'The browser asks again.', actor: 'Browser', edge: 'web->api' })

    const cleared = updateStep(changed, 'flow1', 's2', { actor: undefined, edge: undefined })
    expect(at(cleared, 0).steps[1]).toEqual({ id: 's2', type: 'response', caption: 'The browser asks again.' })

    expect(updateStep(m, 'flow1', 'nowhere', { caption: 'No step' })).toBe(m)
    expect(updateStep(m, 'nowhere', 's2', { caption: 'No flow' })).toBe(m)
    // Changing nothing is no change.
    expect(updateStep(m, 'flow1', 's2', { caption: 'A calls B' })).toBe(m)
  })

  it('are taken away, and moved one place along the flow', () => {
    expect(removeStep(m, 'flow1', 's2').flows?.[0]?.steps.map((step) => step.id)).toEqual(['s1', 's3'])
    expect(removeStep(m, 'flow1', 'nowhere')).toBe(m)

    expect(moveStep(m, 'flow1', 's3', -1).flows?.[0]?.steps.map((step) => step.id)).toEqual(['s1', 's3', 's2'])
    expect(moveStep(m, 'flow1', 's1', 1).flows?.[0]?.steps.map((step) => step.id)).toEqual(['s2', 's1', 's3'])
    // At either end a step stays where it is.
    expect(moveStep(m, 'flow1', 's1', -1)).toBe(m)
    expect(moveStep(m, 'flow1', 's3', 1)).toBe(m)
    expect(moveStep(m, 'flow1', 'nowhere', 1)).toBe(m)
  })
})

describe('a step when what it names is removed', () => {
  const flow: Flow = {
    id: 'flow1',
    name: 'Nightly load',
    steps: [
      { id: 's1', type: 'process', caption: 'Files land.', nodes: ['web', 'api'] },
      { id: 's2', type: 'timeout', caption: 'The save times out.', edge: 'api->db', failedNodes: ['db'] },
      { ...hop('s3', 'web->api'), parallel: [{ ...hop('s4', 'api->db'), nodes: ['db'] }] },
    ],
  }
  const m: Model = { ...drawn(), flows: [flow] }

  it('loses the connection and keeps the rest', () => {
    const noLink = removeElements(m, [], ['api->db'])

    expect(at(noLink, 0).steps).toEqual([
      { id: 's1', type: 'process', caption: 'Files land.', nodes: ['web', 'api'] },
      { id: 's2', type: 'timeout', caption: 'The save times out.', failedNodes: ['db'] },
      { ...hop('s3', 'web->api'), parallel: [{ id: 's4', type: 'message', caption: 'A calls B', nodes: ['db'] }] },
    ])
  })

  it('loses the block, and a list left with nothing in it goes altogether', () => {
    const noBlock = removeElements(m, ['db'], [])

    expect(at(noBlock, 0).steps).toEqual([
      { id: 's1', type: 'process', caption: 'Files land.', nodes: ['web', 'api'] },
      { id: 's2', type: 'timeout', caption: 'The save times out.' },
      // A parallel group stays, with what the step named taken out of it.
      { ...hop('s3', 'web->api'), parallel: [{ id: 's4', type: 'message', caption: 'A calls B' }] },
    ])
  })

  it('changes nothing for a diagram with no flows, or when nothing is removed', () => {
    expect('flows' in removeElements(drawn(), ['web'], [])).toBe(false)
    expect(removeElements(m, [], [])).toEqual(m)
  })
})

describe('the flows of a file', () => {
  const m = model([node('web', 'client'), node('api', 'service')], [edge('web', 'api')])
  const read = (value: unknown) => {
    const warnings: string[] = []
    return { flows: readFlows(value, m, warnings), warnings }
  }

  it('are nothing when the file has none, and are ignored when they are not a list', () => {
    expect(read(undefined)).toEqual({ flows: undefined, warnings: [] })
    expect(read([])).toEqual({ flows: undefined, warnings: [] })
    expect(read('Browse')).toEqual({ flows: undefined, warnings: ['flows: is not a list, so the flows are ignored'] })
  })

  it('lose only the names of blocks and connections that are not in the diagram, each said in a warning', () => {
    const { flows, warnings } = read([
      {
        id: 'flow1',
        name: 'Browse',
        steps: [
          { ...hop('s1', 'web->api'), nodes: ['web', 'ghost'] },
          { id: 's2', type: 'timeout', caption: 'It times out.', edge: 'nowhere->else', failedNodes: ['ghost', 'api'] },
          { ...note('s3'), nodes: ['ghost'] },
        ],
      },
    ])

    expect(flows).toEqual([
      {
        id: 'flow1',
        name: 'Browse',
        steps: [
          { ...hop('s1', 'web->api'), nodes: ['web'] },
          { id: 's2', type: 'timeout', caption: 'It times out.', failedNodes: ['api'] },
          note('s3'),
        ],
      },
    ])
    expect(warnings).toEqual([
      'flows[0].steps[0]: names "ghost", which is not a block in the diagram, so it is left out',
      'flows[0].steps[1]: names "ghost", which is not a block in the diagram, so it is left out',
      'flows[0].steps[1]: travels along "nowhere->else", which is not a connection in the diagram, so that is left out',
      'flows[0].steps[2]: names "ghost", which is not a block in the diagram, so it is left out',
    ])
  })

  it('leave out a flow or a step that is not shaped right, or that repeats an id, anywhere in the file', () => {
    const { flows, warnings } = read([
      {
        id: 'flow1',
        name: 'Browse',
        steps: [
          note('s1', 'One'),
          { type: 'note' },
          note('s1', 'Again'),
          { ...hop('s2', 'web->api'), parallel: [note('s1', 'Inside'), note('s3', 'Also inside')] },
        ],
      },
      { id: 'flow1', name: 'Again', steps: [] },
      { name: 'No id', steps: [] },
    ])

    expect(flows).toEqual([
      { id: 'flow1', name: 'Browse', steps: [note('s1', 'One'), { ...hop('s2', 'web->api'), parallel: [note('s3', 'Also inside')] }] },
    ])
    expect(warnings).toEqual([
      'flows[0].steps[1]: needs an id, a type and a caption, so it is left out',
      'flows[0].steps[2]: another step already has the id "s1", so it is left out',
      'flows[0].steps[3].parallel[0]: another step already has the id "s1", so it is left out',
      'flows[1]: another flow already has the id "flow1", so it is left out',
      'flows[2]: needs an id, a name and a list of steps, so it is left out',
    ])
  })

  it('show a kind of step this version does not know as a note, and say so', () => {
    const { flows, warnings } = read([{ id: 'flow1', name: 'Browse', steps: [{ id: 's1', type: 'hologram', caption: 'Look here', nodes: ['web'] }] }])

    expect(flows).toEqual([{ id: 'flow1', name: 'Browse', steps: [{ id: 's1', type: 'note', caption: 'Look here', nodes: ['web'] }] }])
    expect(warnings).toEqual(['flows[0].steps[0]: is of the kind "hologram", which this version does not know, so it is shown as a note'])
  })

  it('say when a variant names a flow or a step that is not there', () => {
    const { flows, warnings } = read([
      { id: 'flow1', name: 'Browse', steps: [note('s1', 'One')] },
      { ...variant, name: 'Branches nowhere', base: 'flow1', branchAfter: 's9', steps: [note('s2', 'Two')] },
      { ...variant, id: 'flow3', name: 'Varies nothing', base: 'flow9', branchAfter: undefined, steps: [note('s3', 'Three')] },
      { ...variant, id: 'flow4', name: 'To the end', base: 'flow1', branchAfter: undefined, steps: [note('s4', 'Four')] },
    ])

    expect(warnings).toEqual([
      'flows[1]: branches after "s9", which is not a step of "flow1", so it plays with only its own steps',
      'flows[2]: varies "flow9", which is not a flow in the file, so it plays with only its own steps',
    ])
    const loaded: Model = { ...m, flows }
    expect(stepsOf(loaded, at(loaded, 1)).map((step) => step.id)).toEqual(['s2'])
    expect(stepsOf(loaded, at(loaded, 2)).map((step) => step.id)).toEqual(['s3'])
    expect(stepsOf(loaded, at(loaded, 3)).map((step) => step.id)).toEqual(['s1', 's4'])
  })

  it('write, for a click on the marker of a block, a step that goes into the diagram that block opens', () => {
    expect(intoStep(model([node('svc1', 'service')]), 'svc1')).toEqual({ type: 'process', caption: 'Inside svc1.', nodes: ['svc1'], into: true })
    // A block that is not there still gives a step that says where it meant to go.
    expect(intoStep(model([]), 'ghost')).toEqual({ type: 'process', caption: 'Inside ghost.', nodes: ['ghost'], into: true })
  })

  it('keeps diagram and out on steps, validates foreign steps against their own diagram, and strips marks when a diagram is missing', () => {
    const child = model([node('handler', 'service'), node('store', 'database')], [edge('handler', 'store')])
    const around = (id: string) => (id === 'child' ? child : undefined)

    const warnings: string[] = []
    const flows = readFlows(
      [
        {
          id: 'flow1',
          name: 'Across',
          steps: [
            { id: 's1', type: 'process', caption: 'Into API.', nodes: ['api'], into: true },
            { id: 's2', type: 'message', caption: 'Handler writes store.', diagram: 'child', edge: 'handler->store', nodes: ['handler', 'ghost'] },
            { id: 's3', type: 'note', caption: 'Missing diagram step.', diagram: 'gone', nodes: ['handler'], edge: 'handler->store', into: true },
            { id: 's4', type: 'message', caption: 'Back out.', edge: 'web->api', out: true },
            { id: 's5', type: 'note', caption: 'Bad out.', out: 'yes' },
          ],
        },
      ],
      m,
      warnings,
      { around },
    )

    expect(flows).toEqual([
      {
        id: 'flow1',
        name: 'Across',
        steps: [
          { id: 's1', type: 'process', caption: 'Into API.', nodes: ['api'], into: true },
          { id: 's2', type: 'message', caption: 'Handler writes store.', diagram: 'child', edge: 'handler->store', nodes: ['handler'] },
          { id: 's3', type: 'note', caption: 'Missing diagram step.' },
          { id: 's4', type: 'message', caption: 'Back out.', edge: 'web->api', out: true },
          { id: 's5', type: 'note', caption: 'Bad out.' },
        ],
      },
    ])
    expect(warnings).toEqual([
      'flows[0].steps[1]: names "ghost", which is not a block in the diagram, so it is left out',
      'flows[0].steps[2]: belongs to "gone", which is not a diagram in the file, so its marks are left out',
      'flows[0].steps[4]: "out" is not true or false, so it is left out',
    ])
  })

  it('continues recording in a diagram from the last step in that diagram even after visiting a child diagram', () => {
    const child = model([node('h', 'service')], [])
    const flow: Flow = {
      id: 'flow1',
      name: 'Across',
      steps: [
        { id: 's1', type: 'process', caption: 'Inside API.', nodes: ['web'], into: true },
        { id: 's2', type: 'process', caption: 'Inside child.', diagram: 'child', nodes: ['h'] },
      ],
    }
    const home = { ...m, flows: [flow] }

    expect(endOfIn(home, flow, child, 'child')).toBe('h')
    expect(endOfIn(home, flow, m, undefined)).toBe('web')
    expect(recordedStepIn(home, flow, m, 'api')).toEqual({
      type: 'message',
      caption: 'web calls api and waits',
      edge: 'web->api',
    })
    expect(recordedStepIn(home, flow, child, 'h', 'child')).toEqual({
      type: 'process',
      caption: 'h',
      diagram: 'child',
      nodes: ['h'],
    })
  })

  it('does not remove or repoint marks on steps that belong to another diagram', () => {
    const flow: Flow = {
      id: 'flow1',
      name: 'Across',
      steps: [
        { id: 's1', type: 'message', caption: 'Home.', edge: 'web->api', nodes: ['web'] },
        { id: 's2', type: 'message', caption: 'Child shares id.', diagram: 'child', edge: 'web->api', nodes: ['web'], failedNodes: ['api'] },
      ],
    }
    const home: Model = { ...m, flows: [flow] }

    expect(removeElements(home, ['web'], ['web->api']).flows?.[0]?.steps[1]).toEqual(flow.steps[1])
    expect(repointBlocks(home, new Map([['web', 'zone']])).flows?.[0]?.steps[1]).toEqual(flow.steps[1])
    expect(repointEdges(home, new Map([['web->api', 'new-edge']])).flows?.[0]?.steps[1]).toEqual(flow.steps[1])
  })

  it('keep whether a step goes into the diagram a block opens, and say so when it is not clear', () => {
    const step = { id: 's1', type: 'note', caption: 'Inside.', nodes: ['api'] }
    expect(read([{ id: 'flow1', name: 'Inside', steps: [{ ...step, into: true }, { ...step, id: 's2', into: false }] }])).toEqual({
      flows: [{ id: 'flow1', name: 'Inside', steps: [{ ...step, into: true }, { ...step, id: 's2' }] }],
      warnings: [],
    })
    expect(read([{ id: 'flow1', name: 'Inside', steps: [{ ...step, into: 'yes' }] }])).toEqual({
      flows: [{ id: 'flow1', name: 'Inside', steps: [step] }],
      warnings: ['flows[0].steps[0]: "into" is not true or false, so it is left out'],
    })
  })

  it('keep keys this version does not know', () => {
    const { flows, warnings } = read([{ id: 'flow1', name: 'Browse', colour: 'blue', steps: [{ ...note('s1'), finding: 'core-no-timeout:web->api' }] }])

    expect(flows).toEqual([{ id: 'flow1', name: 'Browse', colour: 'blue', steps: [{ ...note('s1'), finding: 'core-no-timeout:web->api' }] }])
    expect(warnings).toEqual([])
  })
})

describe('a step when what it names is now another block', () => {
  it('marks the block in its place, once, where a step lit one or marked it down, inside a parallel group too', () => {
    const m: Model = {
      ...drawn(),
      flows: [
        {
          id: 'flow',
          name: 'Browse',
          steps: [
            { id: 's1', type: 'process', caption: 'The API works.', nodes: ['api', 'web'] },
            { id: 's2', type: 'timeout', caption: 'The store is down.', failedNodes: ['db'] },
            { id: 's3', type: 'note', caption: 'Nothing to change.' },
            hop('s4', 'web->api'),
          ],
        },
      ],
    }
    m.flows![0]!.steps[3] = { ...hop('s4', 'web->api'), parallel: [{ id: 'p1', type: 'process', caption: 'Both work.', nodes: ['api', 'db'] }] }
    const moved = repointBlocks(m, new Map([['api', 'zone'], ['db', 'zone']]))

    // Each step as [what it lights, what it marks down].
    expect(at(moved, 0).steps.map((step) => [step.nodes, step.failedNodes])).toEqual([
      [['zone', 'web'], undefined],
      [undefined, ['zone']],
      [undefined, undefined],
      [undefined, undefined],
    ])
    expect(at(moved, 0).steps[3]?.parallel).toEqual([{ id: 'p1', type: 'process', caption: 'Both work.', nodes: ['zone'] }])
    // The one that had nothing to change is the same step as before.
    expect(at(moved, 0).steps[2]).toBe(at(m, 0).steps[2])
  })

  it('changes nothing when no step names a block that is now another', () => {
    const withFlow: Model = { ...drawn(), flows: [browse] }

    expect(repointBlocks(withFlow, new Map([['web', 'zone']]))).toBe(withFlow)
    expect(repointBlocks(withFlow, new Map())).toBe(withFlow)
    // A diagram with no scenarios at all is given back as it is.
    const bare = drawn()
    expect(repointBlocks(bare, new Map([['web', 'zone']]))).toBe(bare)
  })
})

describe('the other drafts of what goes wrong from a step', () => {
  const cacheDrawn = (): Model =>
    model([node('web', 'client'), node('api', 'service'), node('db', 'database'), node('cache', 'cache')], [
      edge('web', 'api'),
      edge('api', 'db'),
      edge('api', 'cache', { interaction: 'reads' }),
    ])
  const queued = (): Model =>
    model([node('api', 'service'), node('queue', 'queue')], [edge('api', 'queue', { interaction: 'sends' })])

  it('drafts a slow call for a step that travels a connection', () => {
    expect(whatIfStep(cacheDrawn(), hop('s2', 'api->db'), 'is-slow', [core])).toEqual({
      type: 'timeout',
      caption: 'The call from api to db is slow.',
      edge: 'api->db',
    })
    expect(whatIfStep(cacheDrawn(), note('s1'), 'is-slow', [core])).toBeUndefined()
  })

  it('drafts a cache with nothing in it, where the step reaches a block that reads one', () => {
    expect(whatIfStep(cacheDrawn(), hop('s2', 'api->db'), 'cache-misses', [core])).toEqual({
      type: 'fallback',
      caption: 'The cache has nothing for api, so it asks the store.',
      nodes: ['cache'],
    })
    // Nothing beside the block the flow is on: no cache to miss.
    expect(whatIfStep(drawn(), hop('s2', 'api->db'), 'cache-misses', [core])).toBeUndefined()
  })

  it('drafts messages piling up on a queue the flow hands work to', () => {
    expect(whatIfStep(queued(), hop('s1', 'api->queue'), 'messages-pile-up', [core])).toEqual({
      type: 'note',
      caption: 'Messages pile up on queue, and the work waits.',
      nodes: ['queue'],
    })
    expect(whatIfStep(drawn(), hop('s2', 'api->db'), 'messages-pile-up', [core])).toBeUndefined()
  })

  it('drafts ten times the traffic where the flow starts, and nothing later on', () => {
    expect(whatIfStep(cacheDrawn(), { id: 's1', type: 'intro', caption: 'A user opens the site.', nodes: ['web'] }, 'traffic-x10', [core])).toEqual({
      type: 'note',
      caption: 'Ten times the traffic arrives at web.',
      nodes: ['web'],
    })
    // A step reached from another block is not where traffic comes in.
    expect(whatIfStep(cacheDrawn(), hop('s2', 'api->db'), 'traffic-x10', [core])).toBeUndefined()
  })
})

describe('cross-diagram step helpers', () => {
  it('starts a standalone step when the latest step in that diagram lit nothing, such as a note', () => {
    const child = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b')])
    const home: Pick<Model, 'flows'> = {
      flows: [
        {
          id: 'f1',
          name: 'Across',
          steps: [
            { id: 's1', type: 'process', caption: 'In child.', diagram: 'child', nodes: ['a'] },
            { id: 's2', type: 'note', caption: 'Pause here.', diagram: 'child' },
          ],
        },
      ],
    }

    expect(endOfIn(home, home.flows![0]!, child, 'child')).toBeUndefined()
    expect(recordedStepIn(home, home.flows![0]!, child, 'b', 'child')).toEqual({
      type: 'process',
      caption: 'b',
      nodes: ['b'],
      diagram: 'child',
    })

    // A parallel part with no diagram belongs to the scenario's own diagram, not the parent step's diagram.
    const mixedHome: Pick<Model, 'flows'> = {
      flows: [
        {
          id: 'f1',
          name: 'Across',
          steps: [
            {
              id: 's1',
              type: 'note',
              caption: 'Parent note.',
              diagram: 'child',
              parallel: [{ id: 'p1', type: 'process', caption: 'In home.', nodes: ['a'] }],
            },
          ],
        },
      ],
    }
    expect(endOfIn(mixedHome, mixedHome.flows![0]!, child, 'child')).toBeUndefined()
  })

  it('preserves step.diagram and marks on a single-diagram read without around', () => {
    const warnings: string[] = []
    const parsed = readFlows(
      [{ id: 'f1', name: 'Across', steps: [{ id: 's1', type: 'process', caption: 'In child', diagram: 'child', nodes: ['db1'], edge: 'a->b', into: true }] }],
      drawn(),
      warnings,
    )

    expect(warnings).toEqual([])
    expect(parsed?.[0]?.steps[0]).toMatchObject({
      diagram: 'child',
      nodes: ['db1'],
      edge: 'a->b',
      into: true,
    })
  })

  it('drops removed diagrams and removed target marks from cross-diagram steps', () => {
    const m: Model = {
      ...drawn(),
      flows: [
        {
          id: 'f1',
          name: 'Across',
          steps: [
            { id: 's1', type: 'message', caption: 'Call inside', diagram: 'child', nodes: ['kept', 'gone'], edge: 'kept->gone' },
            { id: 's2', type: 'process', caption: 'In deleted', diagram: 'deleted', nodes: ['x'], into: true },
          ],
        },
      ],
    }
    const childAfter = model([node('kept', 'service')], [])
    const pruned = retainDiagramMarks(m, 'child', childAfter)
    expect(pruned.flows?.[0]?.steps[0]).toEqual({ id: 's1', type: 'message', caption: 'Call inside', diagram: 'child', nodes: ['kept'] })

    const dropped = dropDiagramSteps(pruned, 'deleted')
    expect(dropped.flows?.[0]?.steps[1]).toEqual({ id: 's2', type: 'process', caption: 'In deleted' })
  })
})
