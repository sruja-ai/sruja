import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { changedSettings, selectiveRestore } from './selectiveRestore.ts'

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
