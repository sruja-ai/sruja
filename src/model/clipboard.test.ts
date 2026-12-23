import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { ModelNode } from './types.ts'
import { centredOn, copyOf, extentOf, pasted } from './clipboard.ts'
import { boundsOf, rectOf } from './groups.ts'

/* A small diagram: a service reading a database and a cache, a second database on its own. */
const drawn = () => {
  const m = model(
    [node('svc1', 'service', { instances: 2 }), node('db1', 'database'), node('cache1', 'cache'), node('db2', 'database')],
    [edge('svc1', 'db1', {}, 'e1'), edge('svc1', 'cache1', { call: 'async' }, 'e2')],
  )
  return {
    ...m,
    layout: { svc1: { x: 0, y: 0, w: 200, h: 64 }, db1: { x: 300, y: 0, w: 200, h: 64 }, cache1: { x: 300, y: 120, w: 160, h: 56 }, db2: { x: 0, y: 400, w: 200, h: 64 } },
  }
}

/* A zone holding a database, beside a service that is outside it. */
const zoned = () => {
  const zone: ModelNode = { ...node('zone-raw', 'group', { kind: 'zone' }), name: 'Raw zone' }
  const db: ModelNode = { ...node('db1', 'database'), parent: 'zone-raw' }
  const m = model([zone, db, node('svc1', 'service')], [edge('svc1', 'db1', {}, 'e1')])
  return {
    ...m,
    layout: { 'zone-raw': { x: 200, y: 100, w: 400, h: 240 }, db1: { x: 40, y: 60, w: 200, h: 64 }, svc1: { x: 0, y: 0, w: 200, h: 64 } },
  }
}

describe('copyOf', () => {
  it('copies the blocks named, with where they sit, as separate objects', () => {
    const m = drawn()
    const copy = copyOf(m, ['svc1', 'db1'])

    expect(copy.nodes.map((n) => n.id)).toEqual(['svc1', 'db1'])
    expect(copy.nodes[0]?.props).toEqual({ instances: 2 })
    expect(copy.layout).toEqual({ svc1: { x: 0, y: 0, w: 200, h: 64 }, db1: { x: 300, y: 0, w: 200, h: 64 } })
    expect(copy.nodes[0]).not.toBe(m.nodes[0])
  })

  it('keeps the connections between copied blocks, and drops the ones with an end left behind', () => {
    const copy = copyOf(drawn(), ['svc1', 'db1', 'cache1'])

    expect(copy.edges.map((e) => e.id)).toEqual(['e1', 'e2'])
    expect(copyOf(drawn(), ['svc1']).edges).toEqual([])
    expect(copyOf(drawn(), ['svc1', 'db1']).edges.map((e) => e.id)).toEqual(['e1'])
  })

  it('brings the children of a copied group, and nothing else', () => {
    const copy = copyOf(zoned(), ['zone-raw'])

    expect(copy.nodes.map((n) => n.id)).toEqual(['zone-raw', 'db1'])
    expect(copy.nodes[1]?.parent).toBe('zone-raw')
    expect(copy.layout.db1).toEqual({ x: 40, y: 60, w: 200, h: 64 })
  })

  it('turns a child copied without its group into a top-level block, where it already was', () => {
    const copy = copyOf(zoned(), ['db1'])

    expect(copy.nodes.map((n) => n.id)).toEqual(['db1'])
    expect(copy.nodes[0]).not.toHaveProperty('parent')
    expect(copy.layout.db1).toEqual({ x: 240, y: 160, w: 200, h: 64 })
  })

  it('copies nothing when nothing is named', () => {
    expect(copyOf(drawn(), [])).toEqual({ nodes: [], edges: [], layout: {} })
  })
})

describe('pasted', () => {
  it('keeps the ids of a cut when it is asked to, so what the block is inside of stays attached', () => {
    const cut = copyOf(model([node('zap1', 'service')]), ['zap1'])
    const emptied = model([node('db1', 'database')])

    const back = pasted(cut, emptied, [core], undefined, true)

    expect(back.nodeIds).toEqual(['zap1'])
    // Without the ask, the paste gives the fresh id the diagram would name next.
    const fresh = pasted(cut, emptied, [core])
    expect(fresh.nodeIds).toEqual(['svc1'])
  })

  it('takes the old opens field off what it pastes', () => {
    const clip = copyOf(model([{ ...node('zap1', 'service'), opens: 'gone' }]), ['zap1'])

    const out = pasted(clip, model([node('other', 'service')]), [core], undefined, true)

    const placed = out.model.nodes.find((one) => one.id === 'zap1')!
    expect('opens' in placed).toBe(false)
  })

  it('takes the named views off what it pastes, with the diagram they open left behind', () => {
    const clip = copyOf(model([{ ...node('zap1', 'service'), views: [{ label: 'Deployment', diagram: 'gone' }] }]), ['zap1'])
    const { model: after } = pasted(clip, drawn(), [core])
    const placed = after.nodes.find((one) => one.id === 'zap1' || one.name === 'zap1')!

    expect('views' in placed).toBe(false)
  })

  it('gives everything new ids, moves the set a little, and leaves the rest of the diagram alone', () => {
    const m = drawn()
    const result = pasted(copyOf(m, ['svc1', 'db1']), m, [core])

    expect(result.nodeIds).toEqual(['svc2', 'db3'])
    expect(result.edgeIds).toEqual(['e3'])
    const next = result.model
    expect(next.nodes.map((n) => n.id)).toEqual(['svc1', 'db1', 'cache1', 'db2', 'svc2', 'db3'])
    expect(next.nodes[4]?.name).toBe('svc1')
    expect(next.nodes[5]?.props).toEqual({})
    expect(next.edges[2]).toEqual({ id: 'e3', from: 'svc2', to: 'db3', props: {} })
    expect(next.layout.svc2).toEqual({ x: 20, y: 20, w: 200, h: 64 })
    expect(next.layout.db3).toEqual({ x: 320, y: 20, w: 200, h: 64 })
    expect(m.nodes).toHaveLength(4)
  })

  it('places the top-left corner of the set at a point when one is given', () => {
    const m = drawn()
    const result = pasted(copyOf(m, ['svc1', 'db1']), m, [core], { x: 1000, y: 500 })

    expect(result.model.layout.svc2).toEqual({ x: 1000, y: 500, w: 200, h: 64 })
    expect(result.model.layout.db3).toEqual({ x: 1300, y: 500, w: 200, h: 64 })
  })

  it('keeps a group and what is inside it together, at one more step in', () => {
    const m = zoned()
    const result = pasted(copyOf(m, ['zone-raw']), m, [core])

    expect(result.nodeIds).toEqual(['grp1', 'db2'])
    const next = result.model
    expect(next.nodes.at(-1)?.parent).toBe('grp1')
    expect(next.layout.grp1).toEqual({ x: 220, y: 120, w: 400, h: 240 })
    expect(next.layout.db2).toEqual({ x: 40, y: 60, w: 200, h: 64 })
  })

  it('keeps a block\'s layer and lock', () => {
    const m = { ...drawn(), nodes: [{ ...drawn().nodes[0]!, layer: 'ingestion', locked: true }, ...drawn().nodes.slice(1)] }
    const result = pasted(copyOf(m, ['svc1']), m, [core])

    expect(result.model.nodes.at(-1)).toMatchObject({ layer: 'ingestion', locked: true })
  })

  it('leaves out a connection whose end did not come along', () => {
    const m = drawn()
    const clip = copyOf(m, ['svc1', 'db1', 'cache1'])

    const result = pasted({ ...clip, nodes: clip.nodes.slice(0, 2) }, m, [core])

    expect(result.edgeIds).toEqual(['e3'])
  })

  it('changes nothing when the clipboard holds nothing', () => {
    const m = drawn()

    expect(pasted({ nodes: [], edges: [], layout: {} }, m, [core])).toEqual({ model: m, nodeIds: [], edgeIds: [] })
  })

  it('gives a block whose type it does not know an id from its own type', () => {
    const m = drawn()
    const clip = copyOf({ ...m, nodes: [{ ...m.nodes[0]!, id: 'thing', type: 'mainframe' }] }, ['thing'])

    const result = pasted(clip, m, [core])

    expect(result.nodeIds).toEqual(['mainframe1'])
  })
})

describe('centring a pasted set', () => {
  it('measures what the set covers from the corner it is pasted at', () => {
    // The service starts at (0, 0) and the database ends at x 500; the cache ends at y 176.
    const copied = copyOf(drawn(), ['svc1', 'db1', 'cache1'])

    expect(extentOf(copied)).toEqual({ w: 500, h: 176 })
    expect(centredOn(copied, { x: 1000, y: 500 })).toEqual({ x: 750, y: 412 })
  })

  it('measures a set by what is at its top level, and nothing gives an empty extent', () => {
    const zone: ModelNode = node('zone', 'group')
    const inside: ModelNode = { ...node('db', 'database'), parent: 'zone' }
    const m = model([zone, inside, node('svc', 'service')])
    m.layout = { zone: { x: 100, y: 100, w: 480, h: 320 }, db: { x: 40, y: 40, w: 200, h: 64 }, svc: { x: 700, y: 0, w: 200, h: 64 } }

    expect(extentOf(copyOf(m, ['zone', 'svc']))).toEqual({ w: 800, h: 420 })
    expect(extentOf(copyOf(m, []))).toEqual({ w: 0, h: 0 })
  })

  it('lands the set with its middle at the point', () => {
    const zone: ModelNode = node('zone', 'group')
    const inside: ModelNode = { ...node('db', 'database'), parent: 'zone' }
    const m = model([zone, inside, node('svc', 'service')])
    m.layout = { zone: { x: 100, y: 100, w: 480, h: 320 }, db: { x: 40, y: 40, w: 200, h: 64 }, svc: { x: 700, y: 0, w: 200, h: 64 } }
    const centre = { x: 2000, y: 1000 }

    const { model: placed, nodeIds } = pasted(copyOf(m, ['zone', 'svc']), model(), [core], centredOn(copyOf(m, ['zone', 'svc']), centre))
    const box = boundsOf(nodeIds.map((id) => rectOf(placed, id)))!

    expect({ x: box.x + box.w / 2, y: box.y + box.h / 2 }).toEqual(centre)
  })

  it('brings a cut back beside a connection drawn meanwhile, with every id still used once', () => {
    const m = drawn()
    const cut = copyOf(m, ['svc1', 'db1', 'cache1'])
    const left = { ...m, nodes: [node('db2', 'database'), node('svc9', 'service')], edges: [edge('svc9', 'db2', {}, 'e1')] }

    const { model: back, nodeIds, edgeIds } = pasted(cut, left, [core], undefined, true)

    expect(nodeIds.toSorted()).toEqual(['cache1', 'db1', 'svc1'])
    expect(edgeIds).toEqual(['e3', 'e2'])
    expect(new Set(back.edges.map((one) => one.id)).size).toBe(back.edges.length)
  })
})
