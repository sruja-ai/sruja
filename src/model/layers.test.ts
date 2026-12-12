import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Layer, ModelNode } from './types.ts'
import { addLayer, addLayers, bandAt, bandsOf, layerAt, layersOf, moveLayer, removeLayer, setLayer, sortedLayers, updateLayer } from './layers.ts'

/* Two blocks on the left and one on the right, a service above a database, then a cache. */
const drawn = () => {
  const svc: ModelNode = { ...node('svc', 'service'), layer: 'ingestion' }
  const db: ModelNode = { ...node('db', 'database'), layer: 'ingestion' }
  const cache: ModelNode = { ...node('cache', 'cache'), layer: 'storage' }
  const m = model([svc, db, cache], [edge('svc', 'db'), edge('svc', 'cache')])
  const layers: Layer[] = [
    { id: 'storage', name: 'Storage', order: 2, orientation: 'column' },
    { id: 'ingestion', name: 'Ingestion', order: 1, orientation: 'column' },
  ]
  return {
    ...m,
    layers,
    layout: { svc: { x: 100, y: 100, w: 200, h: 64 }, db: { x: 100, y: 300, w: 200, h: 64 }, cache: { x: 700, y: 100, w: 200, h: 64 } },
  }
}

describe('the layers of a diagram', () => {
  it('are listed in the order of their bands, and there are none when the diagram has none', () => {
    expect(layersOf(drawn()).map((layer) => layer.id)).toEqual(['ingestion', 'storage'])
    expect(layersOf(model())).toEqual([])
    // Ones with the same order keep their places.
    expect(sortedLayers([{ id: 'a', name: 'A', order: 1, orientation: 'column' }, { id: 'b', name: 'B', order: 1, orientation: 'column' }]).map((l) => l.id)).toEqual(['a', 'b'])
  })

  it('are added at the end with a free id and a free name, drawn as a column', () => {
    const first = addLayer(model())
    const second = addLayer(first)

    expect(first.layers).toEqual([{ id: 'layer1', name: 'Layer 1', order: 0, orientation: 'column' }])
    expect(second.layers?.map((layer) => [layer.id, layer.name, layer.order])).toEqual([
      ['layer1', 'Layer 1', 0],
      ['layer2', 'Layer 2', 1],
    ])
  })

  it('are renamed and turned, each as its own change, and a change to the same thing is no change', () => {
    const m = drawn()

    expect(updateLayer(m, 'storage', { name: 'Curated zone' }).layers?.[1]?.name).toBe('Curated zone')
    expect(updateLayer(m, 'ingestion', { orientation: 'row' }).layers?.[0]?.orientation).toBe('row')
    expect(updateLayer(m, 'storage', { name: 'Storage', orientation: 'column' })).toBe(m)
    expect(updateLayer(m, 'nowhere', { name: 'No layer' })).toBe(m)
  })

  it('are taken away with the blocks no longer in any layer, and the list itself goes with the last one', () => {
    const one = removeLayer(drawn(), 'storage')

    expect(one.layers?.map((layer) => layer.id)).toEqual(['ingestion'])
    expect(one.nodes.find((block) => block.id === 'cache')).toEqual(node('cache', 'cache'))

    const none = removeLayer(one, 'ingestion')
    expect('layers' in none).toBe(false)
    expect(none.nodes.map((block) => block.layer)).toEqual([undefined, undefined, undefined])
    expect(removeLayer(none, 'ingestion')).toBe(none)
  })

  it('move up and down, and the orders are renumbered along the list', () => {
    const moved = moveLayer(drawn(), 'storage', -1)

    expect(moved.layers?.map((layer) => [layer.id, layer.order])).toEqual([
      ['storage', 0],
      ['ingestion', 1],
    ])
    // Already first, or already last: nothing happens.
    expect(moveLayer(moved, 'storage', -1)).toBe(moved)
    expect(moveLayer(moved, 'ingestion', 1)).toBe(moved)
  })
})

describe('setLayer', () => {
  it('puts a block in a layer, and in none again', () => {
    const m = model([node('svc', 'service'), node('db', 'database')])
    m.layers = [{ id: 'ingestion', name: 'Ingestion', order: 0, orientation: 'column' }]

    const inLayer = setLayer(m, 'svc', 'ingestion')
    expect(inLayer.nodes[0]?.layer).toBe('ingestion')
    expect(inLayer.nodes[1]?.layer).toBeUndefined()
    expect(setLayer(inLayer, 'svc', 'ingestion')).toBe(inLayer)

    const out = setLayer(inLayer, 'svc', null)
    expect(out.nodes[0]).toEqual(node('svc', 'service'))
    expect(setLayer(out, 'svc', null)).toBe(out)
  })

  it('refuses a layer that is not in the diagram', () => {
    const m = model([node('svc', 'service')])

    expect(setLayer(m, 'svc', 'ghost')).toBe(m)
  })
})

describe('bands', () => {
  it('run round the blocks of their layer one way, and across the whole diagram the other', () => {
    expect(bandsOf(drawn()).map((band) => [band.layer.id, band.x, band.y, band.w, band.h, band.blocks])).toEqual([
      // Ingestion holds the two blocks on the left; its band is as tall as the diagram.
      ['ingestion', 72, 72, 256, 320, 2],
      // Storage holds the one on the right, which is as tall as the diagram too, since it sits beside ingestion.
      ['storage', 672, 72, 256, 320, 1],
    ])
  })

  it('run across the diagram for a layer drawn as a row', () => {
    const m = drawn()
    m.layers = [
      { id: 'ingestion', name: 'Ingestion', order: 0, orientation: 'row' },
      { id: 'storage', name: 'Storage', order: 1, orientation: 'column' },
    ]

    // The row stops where the storage column begins, since its own blocks are all to the left of that column.
    // The column does not stop short of the row, because the cache sits as high as the row's blocks.
    expect(bandsOf(m).map((band) => [band.layer.id, band.x, band.y, band.w, band.h])).toEqual([
      ['ingestion', 72, 72, 600, 320],
      ['storage', 672, 72, 256, 320],
    ])
  })

  it('are left out for a layer with no blocks, and for a diagram with none', () => {
    const m = drawn()
    m.nodes[2] = { ...m.nodes[2]!, layer: 'ingestion' }
    expect(bandsOf(m).map((band) => band.layer.id)).toEqual(['ingestion'])
    expect(bandsOf(model())).toEqual([])
  })

  it('are found at a point, the smallest one where they overlap', () => {
    const m = drawn()

    expect(bandAt(m, { x: 150, y: 380 })?.id).toBe('ingestion')
    expect(bandAt(m, { x: 900, y: 300 })?.id).toBe('storage')
    expect(bandAt(m, { x: 500, y: 200 })).toBeUndefined()

    // Two layers whose bands overlap: the smaller band wins where they cross.
    m.nodes = [
      { ...m.nodes[0]!, layer: 'wide' },
      { ...m.nodes[1]!, layer: 'wide' },
      { ...m.nodes[2]!, layer: 'narrow' },
    ]
    m.layers = [
      { id: 'wide', name: 'Wide', order: 0, orientation: 'column' },
      { id: 'narrow', name: 'Narrow', order: 1, orientation: 'column' },
    ] satisfies Layer[]
    m.layout.cache = { x: 250, y: 120, w: 100, h: 64 }
    expect(bandAt(m, { x: 100, y: 150 })?.id).toBe('wide')
    expect(bandAt(m, { x: 260, y: 150 })?.id).toBe('narrow')
  })

  it('say which layer a block lands in when it is put somewhere, by its middle', () => {
    const m = drawn()

    // The cache is the only block in Storage, so that band does not follow it: the cache can leave its layer.
    expect(layerAt(m, 'cache', { x: 700, y: 100 })).toBeNull()
    expect(layerAt(m, 'cache', { x: 100, y: 300 })).toBe('ingestion')
    expect(layerAt(m, 'cache', { x: 500, y: 900 })).toBeNull()
    // The service is not the only block in Ingestion, so that band is still there without it.
    expect(layerAt(m, 'svc', { x: 100, y: 100 })).toBe('ingestion')
  })
})

describe('bands that run different ways', () => {
  /* A band across the top with its block on the left, and under it a column on the left and one on the right. */
  const tiled = () => {
    const m = model([{ ...node('gov', 'service'), layer: 'top' }, { ...node('a', 'service'), layer: 'left' }, { ...node('b', 'database'), layer: 'right' }])
    m.layers = [
      { id: 'left', name: 'Left', order: 0, orientation: 'column' },
      { id: 'right', name: 'Right', order: 1, orientation: 'column' },
      { id: 'top', name: 'Top', order: 2, orientation: 'row' },
    ]
    m.layout = { gov: { x: 100, y: 100, w: 200, h: 64 }, a: { x: 100, y: 400, w: 200, h: 64 }, b: { x: 500, y: 400, w: 200, h: 64 } }
    return m
  }

  it('do not lie on top of each other: the ones that run down start under the one that runs across', () => {
    expect(bandsOf(tiled()).map((band) => [band.layer.id, band.x, band.y, band.w, band.h])).toEqual([
      ['left', 72, 192, 256, 300],
      ['right', 472, 192, 256, 300],
      ['top', 72, 72, 656, 120],
    ])
  })

  it('leave the corner between two of them to one of them, never to neither', () => {
    const m = tiled()

    // Over the right column, in the top band's strip: the column stopped short of the band, so the band kept its whole length.
    expect(bandAt(m, { x: 600, y: 100 })?.id).toBe('top')
    // Under the band, in the left column.
    expect(bandAt(m, { x: 130, y: 410 })?.id).toBe('left')
  })

  it('stop at the side of one that runs down, when their own blocks are clear of it', () => {
    // A column with a block above the row's line and one below it, and the row's block to the right of both.
    const m = model([{ ...node('a', 'service'), layer: 'col' }, { ...node('b', 'database'), layer: 'col' }, { ...node('r', 'cache'), layer: 'row' }])
    m.layers = [
      { id: 'col', name: 'Column', order: 0, orientation: 'column' },
      { id: 'row', name: 'Row', order: 1, orientation: 'row' },
    ]
    m.layout = { a: { x: 100, y: 100, w: 200, h: 64 }, b: { x: 100, y: 500, w: 200, h: 64 }, r: { x: 600, y: 300, w: 200, h: 64 } }

    expect(bandsOf(m).map((band) => [band.layer.id, band.x, band.y, band.w, band.h])).toEqual([
      // The row lies among the column's blocks, so the column is left as it was: the whole height of the diagram.
      ['col', 72, 72, 256, 520],
      // The row's block is clear of the column, so the row begins where the column ends.
      ['row', 328, 272, 500, 120],
    ])
  })

  it('are left out for a layer with no blocks, among others', () => {
    const m = tiled()
    m.nodes[2] = { ...m.nodes[2]!, layer: 'left' }

    expect(bandsOf(m).map((band) => band.layer.id)).toEqual(['left', 'top'])
  })
})

describe('addLayers', () => {
  const offered: Layer[] = [
    { id: 'storage', name: 'Storage', order: 0, orientation: 'column' },
    { id: 'serving', name: 'Serving', order: 1, orientation: 'column' },
    { id: 'governance', name: 'Governance', order: 2, orientation: 'row' },
  ]

  it('adds the ones the diagram does not have, after its own and in the order given', () => {
    const next = addLayers(drawn(), offered)

    expect(layersOf(next).map((layer) => [layer.id, layer.order, layer.orientation])).toEqual([
      ['ingestion', 1, 'column'],
      ['storage', 2, 'column'],
      ['serving', 3, 'column'],
      ['governance', 4, 'row'],
    ])
    // The one it already had is left exactly as it was.
    expect(layersOf(next).find((layer) => layer.id === 'storage')).toEqual(drawn().layers[0])
  })

  it('adds them to a diagram with none, starting from the first place', () => {
    expect(layersOf(addLayers(model(), offered)).map((layer) => layer.id)).toEqual(['storage', 'serving', 'governance'])
  })

  it('returns the diagram given when it has them all', () => {
    const m = addLayers(model(), offered)

    expect(addLayers(m, offered)).toBe(m)
  })
})
