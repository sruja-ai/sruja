import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { aroundOf, detailStart, extract } from './detail.ts'
import type { Extraction } from './detail.ts'
import type { Layer, Model, ModelNode, Props } from './types.ts'

const INGESTION: Layer = { id: 'ingestion', name: 'Ingestion', order: 0, orientation: 'column' }

/* A collector fed by two sources and feeding a store. */
const collector = (): Model => ({
  ...model(
    [
      { ...node('crm', 'externalSystem'), name: 'CRM', layer: 'ingestion', props: { vendor: 'Salesforce' } },
      { ...node('erp', 'externalSystem'), name: 'Legacy ERP', layer: 'ingestion' },
      { ...node('sts', 'service'), name: 'Storage Transfer Service', layer: 'ingestion', notes: 'Runs nightly.' },
      node('raw', 'database'),
      node('elsewhere', 'service'),
    ],
    [edge('crm', 'sts', {}, 'e1'), edge('erp', 'sts', {}, 'e2'), edge('sts', 'raw', {}, 'e3'), edge('elsewhere', 'raw', {}, 'e5')],
  ),
  layers: [INGESTION],
})

const byId = (m: Model, id: string): ModelNode | undefined => m.nodes.find((block) => block.id === id)
const ids = (m: Model) => m.nodes.map((block) => block.id)
const named = (m: Model, name: string): ModelNode => m.nodes.find((block) => block.name === name)!
const joined = (m: Model, from: string, to: string) => m.edges.filter((link) => link.from === from && link.to === to)

describe('aroundOf', () => {
  it('lists what feeds a block and what it feeds, each once, with what is higher up first', () => {
    const m = collector()
    // The ERP sits lower than the CRM, though it comes after it in the file.
    m.layout = { ...m.layout, erp: { x: 0, y: 300, w: 200, h: 64 }, crm: { x: 0, y: 0, w: 200, h: 64 } }

    expect(aroundOf(m, 'sts')).toEqual({ feeds: [byId(m, 'crm'), byId(m, 'erp')], fed: [byId(m, 'raw')] })
    expect(aroundOf(m, 'raw').feeds).toEqual([byId(m, 'sts'), byId(m, 'elsewhere')])
    expect(aroundOf(m, 'elsewhere').fed).toEqual([byId(m, 'raw')])
  })

  it('counts a block that both feeds and is fed as one that feeds', () => {
    const m = collector()
    m.edges = [...m.edges, edge('raw', 'sts', {}, 'e4')]

    expect(aroundOf(m, 'sts')).toEqual({ feeds: [byId(m, 'crm'), byId(m, 'erp'), byId(m, 'raw')], fed: [] })
  })

  it('gives nothing for a block that is not there', () => {
    expect(aroundOf(collector(), 'nope')).toEqual({ feeds: [], fed: [] })
  })
})

describe('detailStart', () => {
  const m = collector()
  const started = detailStart(m, 'sts', 'dparent', [core])
  const frame = started.nodes[0]!
  const column = (side: 'left' | 'right') =>
    started.nodes.slice(1).filter((block) => ((started.layout[block.id]?.x ?? 0) < started.layout[frame.id]!.x) === (side === 'left'))

  it('begins with a frame named after the block, where its parts go', () => {
    expect(frame.type).toBe('group')
    expect(frame.name).toBe('Storage Transfer Service')
    expect(frame.opens).toBeUndefined()
  })

  it('puts what feeds the block on the left of the frame and what it feeds on the right', () => {
    expect(column('left').map((block) => block.name)).toEqual(['CRM', 'Legacy ERP'])
    expect(column('right').map((block) => block.name)).toEqual(['raw'])
    // Nothing starts off the canvas.
    expect(started.nodes.slice(1).every((block) => (started.layout[block.id]?.x ?? -1) >= 0)).toBe(true)
    // Two in a column do not sit on top of each other.
    const [one, two] = column('left')
    expect(Math.abs(started.layout[one!.id]!.y - started.layout[two!.id]!.y)).toBeGreaterThanOrEqual(64)
  })

  it('keeps each stand-in as it was, and has it open the diagram it came from', () => {
    const crm = named(started, 'CRM')

    expect(crm.type).toBe('externalSystem')
    expect(crm.props).toEqual({ vendor: 'Salesforce' })
    expect(crm.layer).toBe('ingestion')
    expect(crm.parent).toBeUndefined()
    expect(crm.opens).toBe('dparent')
    // It only stands for a block drawn in full elsewhere, so nothing is asked about it here.
    expect(crm.standIn).toEqual({ diagram: 'dparent', block: 'crm' })
    // Every stand-in has its own id: none is the block it stands for.
    expect(started.nodes.some((block) => ['crm', 'erp', 'raw', 'sts'].includes(block.id))).toBe(false)
  })

  it('begins with the frame alone when the blocks around are not wanted', () => {
    const bare = detailStart(m, 'sts', 'dparent', [core], { around: false })

    expect(bare.nodes).toHaveLength(1)
    expect(bare.nodes[0]?.name).toBe('Storage Transfer Service')
    expect(bare.packs).toEqual(m.packs)
    expect(bare.layers).toEqual(m.layers)
  })

  it('draws with the same packs and layers, and joins nothing yet', () => {
    expect(started.packs).toEqual(m.packs)
    expect(started.layers).toEqual(m.layers)
    expect(started.edges).toEqual([])
    expect(started.dismissed).toEqual([])
  })
})

describe('extract', () => {
  /* Two blocks inside a zone, the second in a group of its own, fed by a source and feeding an API. */
  const busy = (secondCall: Props = { call: 'sync' }): Model => ({
    ...model(
      [
        { ...node('zone', 'group', { kind: 'zone' }), name: 'Zone' },
        { ...node('a', 'service'), parent: 'zone', name: 'Collector' },
        { ...node('g', 'group', { kind: 'network' }), parent: 'zone', name: 'Net' },
        { ...node('b', 'database'), parent: 'g', name: 'Store' },
        { ...node('src', 'externalSystem'), name: 'Source' },
        { ...node('api', 'service'), name: 'API' },
        { ...node('bystander', 'service'), name: 'Bystander' },
      ],
      [
        edge('src', 'a', {}, 'e1'),
        edge('a', 'b', {}, 'e2'),
        edge('b', 'api', {}, 'e3'),
        edge('a', 'api', secondCall, 'e4'),
        edge('src', 'b', {}, 'e5'),
        edge('api', 'bystander', {}, 'e6'),
      ],
      ['rule:a', 'rule:api'],
    ),
    layout: {
      zone: { x: 0, y: 0, w: 800, h: 600 },
      a: { x: 100, y: 100, w: 200, h: 64 },
      g: { x: 100, y: 300, w: 400, h: 200 },
      b: { x: 40, y: 40, w: 200, h: 64 },
      src: { x: -400, y: 100, w: 200, h: 64 },
      api: { x: 1000, y: 100, w: 200, h: 64 },
      bystander: { x: 1000, y: 400, w: 200, h: 64 },
    },
  })
  const made = { id: 'dnew', name: 'Ingestion' }
  const from = { id: 'dparent' }
  // The blocks named, moved: the tests are about what moving makes, so it is taken as made.
  const moving = (m: Model, ids: readonly string[]): Extraction => {
    const result = extract(m, ids, made, from, [core])
    if (!result) throw new Error('Nothing was moved.')
    return result
  }

  it('moves the blocks to the new diagram, keeping where they are in relation to each other', () => {
    const { detail } = moving(busy(), ['a', 'b'])

    expect(ids(detail).slice(0, 2)).toEqual(['a', 'b'])
    // Neither group moved, so both blocks are at the top level there.
    expect(detail.nodes[0]?.parent).toBeUndefined()
    expect(detail.nodes[1]?.parent).toBeUndefined()
    // The store was 40 right of and 240 below the collector. It still is.
    expect(detail.layout.b!.x - detail.layout.a!.x).toBe(40)
    expect(detail.layout.b!.y - detail.layout.a!.y).toBe(240)
  })

  it('joins each connection that reached a block outside to a stand-in for it, which opens the diagram it came from', () => {
    const { detail } = moving(busy(), ['a', 'b'])
    const src = named(detail, 'Source')
    const api = named(detail, 'API')

    expect(src.opens).toBe('dparent')
    expect(api.opens).toBe('dparent')
    expect([src.standIn, api.standIn]).toEqual([{ diagram: 'dparent', block: 'src' }, { diagram: 'dparent', block: 'api' }])
    // A stand-in that feeds the blocks is on their left; one that they feed is on their right.
    expect(detail.layout[src.id]!.x).toBeLessThan(detail.layout.a!.x)
    expect(detail.layout[api.id]!.x).toBeGreaterThan(detail.layout.a!.x + 200)
    // What joined two moved blocks is kept as it was.
    expect(detail.edges.find((link) => link.id === 'e2')).toEqual(edge('a', 'b', {}, 'e2'))
    // Each connection to the outside is made again, to the stand-in, carrying what it carried.
    expect(joined(detail, src.id, 'a')).toHaveLength(1)
    expect(joined(detail, src.id, 'b')).toHaveLength(1)
    expect(joined(detail, 'b', api.id)).toHaveLength(1)
    expect(joined(detail, 'a', api.id)[0]?.props).toEqual({ call: 'sync' })
    expect(joined(detail, 'a', api.id)[0]?.id).not.toBe('e4')
  })

  it('leaves one group in the parent that opens the new diagram, where the blocks were, joined as they were', () => {
    const { parent } = moving(busy(), ['a', 'b'])
    const group = named(parent, 'Ingestion')

    // The group the store sat in is left with nothing in it, so it goes too.
    expect(ids(parent)).toEqual(['zone', group.id, 'src', 'api', 'bystander'])
    expect(group.type).toBe('group')
    expect(group.opens).toBe('dnew')
    // It sits inside the zone the blocks were in.
    expect(group.parent).toBe('zone')
    // Between where the blocks were, and no wider than they were together.
    const at = parent.layout[group.id]!
    expect(at.x).toBeGreaterThan(0)
    expect(at.x + at.w).toBeLessThan(800)
    expect(at.y).toBeGreaterThan(0)

    // Two connections from the source to the blocks become one to the group. The two to the API carried different things, so they stay two.
    expect(joined(parent, 'src', group.id)).toHaveLength(1)
    expect(joined(parent, group.id, 'api')).toHaveLength(2)
    expect(parent.edges).toHaveLength(4)
    // The connection that was not touched is as it was.
    expect(parent.edges.find((link) => link.id === 'e6')).toEqual(edge('api', 'bystander', {}, 'e6'))
    // A block that stays keeps its dismissed question; one that moves takes it along.
    expect(parent.dismissed).toEqual(['rule:api'])
  })

  it('joins two connections that carried the same thing as one, and has a step that travelled either travel it', () => {
    const alike: Model = {
      ...busy({}),
      flows: [
        {
          id: 'flow',
          name: 'Nightly load',
          steps: [
            { id: 's1', type: 'message', caption: 'The collector calls the API.', edge: 'e4' },
            { id: 's2', type: 'message', caption: 'The store is written to.', edge: 'e2' },
            { id: 's3', type: 'process', caption: 'The collector works.', nodes: ['a', 'src'] },
          ],
        },
      ],
    }
    const { parent } = moving(alike, ['a', 'b'])
    const steps = parent.flows?.[0]?.steps
    const call = joined(parent, named(parent, 'Ingestion').id, 'api')

    expect(call).toHaveLength(1)
    expect(steps?.[0]?.edge).toBe(call[0]?.id)
    // What joined two blocks that moved is not in this diagram any more.
    expect(steps?.[1]?.edge).toBeUndefined()
    // A step keeps the blocks it still has, and lights the group in place of the one that went.
    expect(steps?.[2]?.nodes).toEqual([named(parent, 'Ingestion').id, 'src'])
  })

  it('has every step that lit a moved block, or marked it down, do so to the group left behind, naming it once', () => {
    const told: Model = {
      ...busy(),
      flows: [
        {
          id: 'flow',
          name: 'Nightly load',
          steps: [
            { id: 's1', type: 'process', caption: 'The collector works.', nodes: ['a', 'src'] },
            { id: 's2', type: 'timeout', caption: 'The store is down.', failedNodes: ['b'] },
            { id: 's3', type: 'process', caption: 'Both work.', nodes: ['a', 'b'] },
            { id: 's4', type: 'message', caption: 'The collector calls the API.', edge: 'e4', parallel: [{ id: 'p1', type: 'process', caption: 'The store is written meanwhile.', nodes: ['b'] }] },
          ],
        },
      ],
    }
    const { parent } = moving(told, ['a', 'b'])
    const group = named(parent, 'Ingestion').id
    const steps = parent.flows?.[0]?.steps

    // The group opens the new diagram, so each of these steps can be switched to go into it.
    expect(named(parent, 'Ingestion').opens).toBe('dnew')
    expect(steps?.[0]?.nodes).toEqual([group, 'src'])
    expect(steps?.[1]?.failedNodes).toEqual([group])
    // Two blocks that moved are one group, named once.
    expect(steps?.[2]?.nodes).toEqual([group])
    // A step inside a parallel group too.
    expect(steps?.[3]?.parallel?.[0]?.nodes).toEqual([group])
  })

  it('takes the questions dismissed for the connections that moved along, and those put aside for ones that crossed the edge go to the ones made in their place', () => {
    const asked: Model = { ...busy(), dismissed: ['rule:a', 'rule:e2', 'rule:e5', 'rule:e3', 'rule:e1', 'rule:api', 'rule:e6'] }
    const { detail, parent } = moving(asked, ['a', 'b'])
    const src = named(detail, 'Source').id
    const api = named(detail, 'API').id

    // What joined the collector to the store kept its id. Each connection to the outside was made again, to a stand-in.
    expect(detail.dismissed).toEqual(['rule:a', 'rule:e2', `rule:${joined(detail, src, 'b')[0]?.id}`, `rule:${joined(detail, 'b', api)[0]?.id}`, `rule:${joined(detail, src, 'a')[0]?.id}`])
    // Nothing is put aside here for what is only in the other diagram now.
    expect(parent.dismissed).toEqual(['rule:e5', 'rule:e3', 'rule:e1', 'rule:api', 'rule:e6'])
  })

  it('takes the questions dismissed for the moved blocks along', () => {
    const { detail } = moving(busy(), ['a', 'b'])

    expect(detail.dismissed).toEqual(['rule:a'])
  })

  it('takes the inside of a chosen group along, and leaves nothing of it in the parent', () => {
    const { detail, parent } = moving(busy(), ['g'])

    expect(ids(detail).slice(0, 2)).toEqual(['g', 'b'])
    expect(named(detail, 'Store').parent).toBe('g')
    expect(ids(parent)).toEqual(['zone', 'a', named(parent, 'Ingestion').id, 'src', 'api', 'bystander'])
    expect(joined(parent, 'a', named(parent, 'Ingestion').id)).toHaveLength(1)
    expect(joined(parent, 'src', named(parent, 'Ingestion').id)).toHaveLength(1)
  })

  it('keeps a block inside a group that moved where it was in the group', () => {
    // Something outside feeds the store, so room is made on the left for its stand-in.
    const { detail } = moving(busy(), ['g'])
    expect(detail.layout.g).toEqual({ x: 280, y: 0, w: 400, h: 200 })
    // The store was 40 right of and 40 below the corner of its group. It still is.
    expect(detail.layout.b).toEqual({ x: 40, y: 40, w: 200, h: 64 })

    // Two move together, so the corner of the area they took up is not the corner of the group, and nothing feeds them.
    const quiet = busy()
    quiet.edges = [edge('b', 'api', {}, 'e3'), edge('a', 'api', {}, 'e4')]
    const both = moving(quiet, ['g', 'a']).detail
    expect(both.layout.a).toEqual({ x: 0, y: 0, w: 200, h: 64 })
    expect(both.layout.g).toEqual({ x: 0, y: 200, w: 400, h: 200 })
    expect(both.layout.b).toEqual({ x: 40, y: 40, w: 200, h: 64 })
  })

  it('brings the layers along, and the one layer of the moved blocks is the layer of the group left behind', () => {
    const layered = busy()
    layered.layers = [INGESTION]
    layered.nodes = layered.nodes.map((block) => (block.id === 'a' || block.id === 'b' ? { ...block, layer: 'ingestion' } : block))
    const { detail, parent } = moving(layered, ['a', 'b'])

    expect(detail.layers).toEqual([INGESTION])
    expect(named(detail, 'Store').layer).toBe('ingestion')
    expect(named(parent, 'Ingestion').layer).toBe('ingestion')
  })

  it('gives nothing when nothing is named, or nothing named is in the diagram', () => {
    expect(extract(busy(), [], made, from, [core])).toBeUndefined()
    expect(extract(busy(), ['nope'], made, from, [core])).toBeUndefined()
  })
})

describe('the level of a diagram begun for a block', () => {
  const at = (level: Model['level']) => detailStart({ ...collector(), ...(level === undefined ? {} : { level }) }, 'sts', 'dparent', [core])

  it('is the level below the one the diagram it comes from is drawn at', () => {
    expect(at('containers').level).toBe('components')
  })

  it('is the component level when the diagram it comes from names no level', () => {
    expect(at(undefined).level).toBe('components')
  })

  it('is none when the diagram it comes from is drawn at the component level: there is nothing below the parts of one process', () => {
    expect('level' in at('components')).toBe(false)
  })
})

it('carries the custom definitions, outlines and sources into a new child diagram', () => {
  const entry = { type: 'ledger', label: 'Ledger', colour: '#4F6BED', category: 'Data', extends: 'database' }
  const visual = {
    blocks: [entry],
    blockShapes: { ledger: 'cylinder' },
    blockSources: { ledger: { library: 'team', name: 'Team', version: '1', checksum: 'recorded' } },
  }
  const parent = { ...collector(), ...visual }
  parent.nodes = parent.nodes.map((one) => one.id === 'raw' ? { ...one, type: entry.type } : one)
  const started = detailStart(parent, 'sts', 'parent', [core])
  const extracted = extract(parent, ['raw'], { id: 'child', name: 'Child' }, { id: 'parent' }, [core])
  expect(started).toMatchObject(visual)
  expect(extracted?.detail).toMatchObject(visual)
})
