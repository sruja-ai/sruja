import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { changedSettings, planRestore, selectiveRestore } from './selectiveRestore.ts'

function drawing(): Model {
  return {
    ...emptyModel(),
    nodes: [
      { id: 'a', name: 'Web', type: 'service', props: { zones: 1, retries: 3 },
        evidence: { zones: { origin: 'inferred', certainty: 'unknown' }, retries: { origin: 'human' } } },
      { id: 'b', name: 'Worker', type: 'service', props: {} },
    ],
    edges: [{ id: 'e', from: 'a', to: 'b', props: { interaction: 'call', call: 'sync' } }],
    layout: { a: { x: 5, y: 10, w: 180, h: 80 } },
  }
}

const pair = (model: Model) => ({ current: { name: 'Now', model }, target: { name: 'Next', model: emptyModel() } })
const node = { side: 'current', kind: 'block', id: 'a' } as const
const edge = { side: 'current', kind: 'connection', id: 'e' } as const

describe('selective revision recovery', () => {
  it('restores only a selected property and its historical evidence', () => {
    const saved = pair(drawing())
    const open = pair(drawing())
    const before = open.current.model.nodes[0]!
    before.name = 'Recent'
    before.props = { zones: 2, retries: 8 }
    before.evidence!.zones = { origin: 'imported', confirmedBy: 'reviewer' }
    const snapshot = structuredClone(open)
    expect(changedSettings(open.current.model, saved.current.model, node)).toEqual(['zones', 'retries'])
    const result = selectiveRestore(open, saved, { ...node, setting: 'zones' })
    expect(result.current.model.nodes[0]).toEqual({ ...before, props: { zones: 1, retries: 8 },
      evidence: { zones: { origin: 'inferred', certainty: 'unknown' }, retries: { origin: 'human' } } })
    expect(result.target).toBe(open.target)
    expect(open).toEqual(snapshot)
  })

  it('restores an absent setting without keeping a newer confirmation', () => {
    const saved = pair(drawing())
    delete saved.current.model.nodes[0]!.props.zones
    delete saved.current.model.nodes[0]!.evidence!.zones
    const value = selectiveRestore(pair(drawing()), saved, { ...node, setting: 'zones' })
    expect(value.current.model.nodes[0]).toEqual(saved.current.model.nodes[0])
  })

  it('keeps historical confirmations tied to the original endpoints', () => {
    const saved = pair(drawing())
    const open = pair(drawing())
    const prior = saved.current.model.edges[0]!
    prior.props.protocol = 'grpc'
    prior.evidence = { protocol: { origin: 'inferred', confirmedBy: 'Ann' } }
    open.current.model.edges[0]!.props.protocol = 'http'
    open.current.model.edges[0]!.to = 'c'
    open.current.model.nodes.push({ id: 'c', name: 'Other', type: 'service', props: {} })
    expect(changedSettings(open.current.model, saved.current.model, edge)).toEqual([])
    expect(() => selectiveRestore(open, saved, { ...edge, setting: 'protocol' })).toThrow(/setting/)
    expect(selectiveRestore(open, saved, edge).current.model.edges[0]).toEqual(prior)
  })

  it('couples interaction with derived call but preserves an unrelated label', () => {
    const open = pair(drawing())
    open.current.model.edges[0]!.label = 'Latest'
    open.current.model.edges[0]!.props = { interaction: 'sends', call: 'async' }
    const saved = pair(drawing())
    expect(changedSettings(open.current.model, saved.current.model, edge)).toEqual(['interaction'])
    const value = selectiveRestore(open, saved, { ...edge, setting: 'interaction' })
    expect(value.current.model.edges[0]).toEqual({ ...saved.current.model.edges[0], label: 'Latest' })
  })

  it('preserves layout and names outside the selection, including the other drawing', () => {
    const open = pair(drawing())
    const saved = pair(drawing())
    saved.current.name = 'Old'
    saved.current.model.layout.a!.x = 300
    saved.current.model.nodes[1]!.name = 'Unselected'
    saved.target.model = drawing()
    const result = selectiveRestore(open, saved, node)
    expect(result.current.name).toBe('Now')
    expect(result.current.model.nodes).toEqual(open.current.model.nodes)
    expect(result.current.model.layout.a!.x).toBe(300)
    expect(result.target).toEqual(open.target)
  })

  it('requires explicit dependency order when removing and recreating linked blocks', () => {
    const open = pair(drawing())
    const saved = pair(drawing())
    saved.current.model.nodes.shift()
    saved.current.model.edges = []
    delete saved.current.model.layout.a
    expect(() => selectiveRestore(open, saved, node)).toThrow(/connections first/)
    const disconnected = selectiveRestore(open, saved, edge)
    expect(selectiveRestore(disconnected, saved, node)).toEqual(saved)
    expect(() => selectiveRestore(saved, open, edge)).toThrow(/endpoint/)
    const added = selectiveRestore(saved, open, node)
    expect(selectiveRestore(added, open, edge).current.model.edges).toEqual(open.current.model.edges)
  })

  it('rejects stale settings, missing parents, cycles, and removal with review records', () => {
    const open = pair(drawing())
    const saved = pair(drawing())
    saved.current.model.nodes[0]!.parent = 'g'
    expect(() => selectiveRestore(open, saved, node)).toThrow(/parent/)
    expect(() => selectiveRestore(open, saved, { ...node, setting: 'absent' })).toThrow(/setting/)
    open.current.model.nodes.push({ id: 'g', name: 'Group', type: 'group', parent: 'a', props: {} })
    saved.current.model.nodes[0]!.type = 'group'
    expect(() => selectiveRestore(open, saved, node)).toThrow(/circular/)
    open.current.model.dismissed = ['rule:e']
    saved.current.model.edges = []
    expect(() => selectiveRestore(open, saved, edge)).toThrow(/review record/)
  })
})

describe('atomic revision recovery', () => {
  function nested() {
    const model = drawing()
    model.nodes[0]!.parent = 'inner'
    model.nodes.push({ id: 'inner', name: 'Inner', parent: 'outer', type: 'group', props: {} },
      { id: 'outer', name: 'Outer', type: 'group', props: {} })
    return model
  }

  it('adds missing endpoints and ancestor groups exactly once and keeps existing endpoints', () => {
    const open = pair(drawing())
    open.current.model.nodes.shift()
    open.current.model.edges = []
    open.current.model.nodes[0]!.name = 'Newer worker'
    const plan = planRestore(open, pair(nested()), [edge])
    expect(plan.required).toEqual([node, { ...node, id: 'inner' }, { ...node, id: 'outer' }])
    expect(plan.pair.current.model.nodes[0]!.name).toBe('Newer worker')
    expect(plan.pair.current.model.edges).toEqual(drawing().edges)
    expect(planRestore(open, pair(nested()), [edge, ...plan.required].reverse())).toEqual({ pair: plan.pair, required: [] })
  })

  it('removes dependent children and connections while retaining unrelated work', () => {
    const open = pair(nested())
    const saved = pair(drawing())
    saved.current.model.nodes.shift()
    saved.current.model.edges = []
    open.current.model.nodes[1]!.name = 'Later edit'
    const plan = planRestore(open, saved, [{ ...node, id: 'outer' }])
    expect(plan.required).toEqual([node, { ...node, id: 'inner' }, edge])
    expect(plan.pair.current.model.nodes).toEqual([open.current.model.nodes[1]])
    expect(plan.pair.current.model.edges).toEqual([])
    expect(plan.pair.current.model.layout).toEqual({})
  })

  it('rewires surviving connections to missing endpoints before removal', () => {
    const saved = pair(drawing())
    saved.current.model.nodes[0]!.id = 'c'
    saved.current.model.edges[0]!.from = 'c'
    const plan = planRestore(pair(drawing()), saved, [node])
    expect(plan.required).toEqual([{ ...node, id: 'c' }, edge])
    expect(plan.pair.current.model.edges).toEqual(saved.current.model.edges)
    expect(plan.pair.current.model.nodes.map(row => row.id)).toEqual(['b', 'c'])
    const reviewed = pair(drawing())
    reviewed.current.model.flows = [{ id: 'flow', name: 'Flow', steps: [{ id: 'm', caption: 'Read', type: 'message', edge: 'e' }] }]
    expect(() => planRestore(reviewed, saved, [node])).toThrow(/flow/)
  })

  it('blocks direct and dependent rewires that would inherit a dismissal from the previous route', () => {
    const open = pair(drawing())
    open.current.model.dismissed = ['core-no-timeout:e']
    const saved = pair(drawing())
    saved.current.model.nodes[1]!.id = 'c'
    saved.current.model.edges[0]!.to = 'c'
    const original = structuredClone(open)
    expect(() => planRestore(open, saved, [edge])).toThrow(/review record/)
    expect(() => planRestore(open, saved, [{ ...node, id: 'b' }])).toThrow(/review record/)
    expect(open).toEqual(original)
    open.current.model.dismissed = ['other:a']
    expect(planRestore(open, saved, [edge]).pair.current.model.dismissed).toEqual(['other:a'])
  })

  it('combines both drawings and individual settings with their evidence regardless of input order', () => {
    const open = pair(drawing())
    open.current.model.nodes[0]!.name = 'Latest'
    open.current.model.nodes[0]!.props = { retries: 5, zones: 2, cost: 2 }
    open.current.model.nodes[0]!.evidence!.zones = { origin: 'human', confirmedBy: 'Pat' }
    const saved = pair(drawing())
    saved.target.model = drawing()
    const picks = [{ ...node, setting: 'zones' }, { ...edge, side: 'target' as const }, { ...node, setting: 'retries' }]
    const plan = planRestore(open, saved, picks)
    expect(planRestore(open, saved, picks.reverse())).toEqual(plan)
    expect(plan.pair.current.model.nodes[0]).toEqual({ ...drawing().nodes[0], name: 'Latest', props: { zones: 1, retries: 3, cost: 2 } })
    expect(plan.required).toEqual([{ ...node, side: 'target' }, { ...node, id: 'b', side: 'target' }])
    expect(plan.pair.target.model).toEqual(saved.target.model)
  })

  it('rejects a whole batch when a dependent removal breaks a flow or review', () => {
    const open = pair(nested())
    open.current.model.flows = [{ id: 'f', name: 'Flow', steps: [{ id: 's', caption: 'Send', type: 'message', edge: 'e' }] }]
    const saved = pair(emptyModel())
    saved.target.model = drawing()
    const snapshot = structuredClone(open)
    const restore = () => planRestore(open, saved, [{ ...edge, side: 'target' }, { ...node, id: 'outer' }])
    expect(restore).toThrow(/flow/)
    expect(open).toEqual(snapshot)
    delete open.current.model.flows
    open.current.model.comments = [{ id: 'review', author: 'Reviewer', target: 'e', text: 'Wait', at: 'today' }]
    expect(restore).toThrow(/comment/)
  })

  it('rejects duplicates, mixed scopes and settings that would silently expand into whole blocks', () => {
    const open = pair(nested())
    const saved = pair(drawing())
    saved.current.model.nodes[0]!.props.zones = 7
    const change = { ...node, setting: 'zones' }
    expect(() => planRestore(open, saved, [])).toThrow()
    expect(() => planRestore(open, saved, [node, node])).toThrow()
    expect(() => planRestore(open, saved, [change, node])).toThrow()
    expect(() => planRestore(open, saved, [{ ...node, id: 'outer' }, change])).toThrow(/dependency/)
  })
})

it('does not attach an orphan comment to an item restored by id', () => {
  const open = pair(drawing())
  open.current.model.edges = []
  open.current.model.comments = [{ id: 'c', author: 'Reviewer', target: 'e', text: 'Wait', at: 'today' }]
  expect(() => planRestore(open, pair(drawing()), [edge])).toThrow(/record uses this ID/)
})
