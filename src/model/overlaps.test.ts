import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { absoluteOf } from './groups.ts'
import { spaceInFrame, besideBlock, BESIDE_GAP, clearAt, overlappingIds, overlapsOf, ROW_GAP, SEPARATION_GAP, separateOverlaps } from './overlaps.ts'
import type { Layout, Model, ModelNode } from './types.ts'

const zone = (id: string, parent?: string): ModelNode => ({ ...node(id, 'group'), props: { kind: 'zone' }, ...(parent ? { parent } : {}) })
const block = (id: string, parent?: string): ModelNode => ({ ...node(id, 'service'), ...(parent ? { parent } : {}) })

/** The blocks given, each placed by id as "x,y,w,h". The last two are the usual size when left out. */
function drawn(nodes: ModelNode[], spots: Record<string, string>): Model {
  const m = model(nodes)
  return { ...m, layout: Object.fromEntries(Object.entries(spots).map(([id, spot]) => [id, size(spot)])) }
}

function size(spot: string): Layout {
  const [x = 0, y = 0, w = 200, h = 64] = spot.split(',').map(Number)
  return { x, y, w, h }
}

/** Where a block sits on the canvas, counting in its group. */
const spotOf = (m: Model, id: string) => {
  const { x, y } = absoluteOf(m, id)
  return { x, y }
}

describe('overlapsOf', () => {
  it('names two blocks that cover part of each other, the earlier in the file first', () => {
    expect(overlapsOf(drawn([block('a'), block('b')], { a: '0,0', b: '100,20' }))).toEqual([{ a: 'a', b: 'b' }])
    expect(overlapsOf(drawn([block('b'), block('a')], { b: '0,0', a: '0,0' }))).toEqual([{ a: 'b', b: 'a' }])
  })

  it('says nothing for blocks that only touch, or share a rounding of the canvas', () => {
    expect(overlapsOf(drawn([block('a'), block('b')], { a: '0,0', b: '200,0' }))).toEqual([])
    expect(overlapsOf(drawn([block('a'), block('b')], { a: '0,0', b: '0,64' }))).toEqual([])
    expect(overlapsOf(drawn([block('a'), block('b')], { a: '0,0', b: '199.75,10' }))).toEqual([])
    expect(overlapsOf(drawn([block('a'), block('b')], { a: '0,0', b: '0,0,0,0' }))).toEqual([])
  })

  it('leaves out a block inside its group, and a group inside another', () => {
    expect(overlapsOf(drawn([zone('zone'), block('db', 'zone')], { zone: '0,0,480,320', db: '40,40' }))).toEqual([])
    expect(
      overlapsOf(drawn([zone('outer'), zone('inner', 'outer'), block('db', 'inner')], { outer: '0,0,1000,800', inner: '100,100,480,320', db: '140,140' })),
    ).toEqual([])
  })

  it('names a block that covers a group it is not inside, and two groups that cover each other', () => {
    expect(overlapsOf(drawn([zone('zone'), block('svc')], { zone: '0,0,480,320', svc: '300,200' }))).toEqual([{ a: 'zone', b: 'svc' }])
    // The service belongs to the raw zone, so it is left alone with that one, and named with the zone it sticks into.
    expect(
      overlapsOf(drawn([zone('raw'), zone('curated'), block('svc', 'raw')], { raw: '0,0,400,300', curated: '300,0,400,300', svc: '320,50' })),
    ).toEqual([
      { a: 'raw', b: 'curated' },
      { a: 'curated', b: 'svc' },
    ])
  })

  it('counts in where each group sits on the canvas', () => {
    const m = drawn([zone('g1'), block('a', 'g1'), zone('g2'), block('b', 'g2')], { g1: '0,0,400,300', a: '40,40', g2: '100,50,400,300', b: '40,0' })

    // The service inside the second group sits at (140, 50) on the canvas, over the one at (40, 40).
    expect(spotOf(m, 'b')).toEqual({ x: 140, y: 50 })
    expect(overlapsOf(m)).toEqual([
      { a: 'g1', b: 'g2' },
      { a: 'g1', b: 'b' },
      { a: 'a', b: 'g2' },
      { a: 'a', b: 'b' },
    ])
  })

  it('takes a block whose group is missing to be at the top level', () => {
    const m = drawn([{ ...block('a'), parent: 'gone' }, block('b')], { a: '0,0', b: '0,0' })

    expect(overlapsOf(m)).toEqual([{ a: 'a', b: 'b' }])
  })
})

describe('overlappingIds', () => {
  it('lists everything named in at least one pair, once', () => {
    expect(overlappingIds([{ a: 'a', b: 'b' }, { a: 'b', b: 'c' }])).toEqual(new Set(['a', 'b', 'c']))
  })
})

describe('separateOverlaps', () => {
  const below = (bottom: number) => bottom + SEPARATION_GAP

  it('moves what comes later in the file down below what it landed on, with a gap, and leaves the rest as it was', () => {
    const before = drawn([block('a'), block('b')], { a: '0,0', b: '100,20' })
    const next = separateOverlaps(before)

    expect(next.layout).toEqual({ a: { x: 0, y: 0, w: 200, h: 64 }, b: { x: 100, y: below(64), w: 200, h: 64 } })
    expect(overlapsOf(next)).toEqual([])
    expect(before.layout.b).toEqual({ x: 100, y: 20, w: 200, h: 64 })
  })

  it('moves a stack one below the other', () => {
    const next = separateOverlaps(drawn([block('a'), block('b'), block('c')], { a: '0,0', b: '0,0', c: '0,0' }))

    expect(Object.values(next.layout).map(({ y }) => y)).toEqual([0, below(64), below(64) * 2])
    expect(overlapsOf(next)).toEqual([])
  })

  it('goes below the bottom of a tall thing, such as a group it is not inside', () => {
    const next = separateOverlaps(drawn([zone('zone'), block('svc')], { zone: '0,0,480,320', svc: '100,100' }))

    expect(next.layout.svc).toEqual({ x: 100, y: below(320), w: 200, h: 64 })
    expect(overlapsOf(next)).toEqual([])
  })

  it('leaves a locked block where it is, and moves the other one even when it comes first in the file', () => {
    const lockedSecond = drawn([block('a'), { ...block('b'), locked: true }], { a: '0,0', b: '100,20' })
    const lockedFirst = drawn([block('b'), { ...block('a'), locked: true }], { b: '100,20', a: '0,0' })

    // With the second block locked, the first goes below it.
    const secondLocked = separateOverlaps(lockedSecond)
    expect(spotOf(secondLocked, 'a')).toEqual({ x: 0, y: below(20 + 64) })
    expect(spotOf(secondLocked, 'b')).toEqual({ x: 100, y: 20 })

    // With the first block locked, the second goes below it.
    const firstLocked = separateOverlaps(lockedFirst)
    expect(spotOf(firstLocked, 'a')).toEqual({ x: 0, y: 0 })
    expect(spotOf(firstLocked, 'b')).toEqual({ x: 100, y: below(64) })

    expect(overlapsOf(secondLocked)).toEqual([])
    expect(overlapsOf(firstLocked)).toEqual([])
  })

  it('leaves a locked block and a locked group that cover each other as they are, and returns the model given', () => {
    const m = drawn([{ ...zone('zone'), locked: true }, { ...block('svc'), locked: true }], { zone: '0,0', svc: '100,20' })

    expect(separateOverlaps(m)).toBe(m)
    expect(overlapsOf(m)).toEqual([{ a: 'zone', b: 'svc' }])
  })

  it('returns the model given when nothing overlaps', () => {
    const m = drawn([block('a'), block('b')], { a: '0,0', b: '300,0' })

    expect(separateOverlaps(m)).toBe(m)
  })

  it('moves a group with everything in it, changing only the group', () => {
    const before = drawn([block('svc'), zone('zone'), block('db', 'zone')], { svc: '0,0', zone: '100,50,480,320', db: '40,40' })
    const next = separateOverlaps(before)

    expect(next.layout.zone).toEqual({ x: 100, y: below(64), w: 480, h: 320 })
    expect(next.layout.db).toEqual(before.layout.db)
    expect(next.layout.svc).toEqual(before.layout.svc)
    // The database is stored relative to its group, so on the canvas it has moved as far as the group.
    expect(spotOf(next, 'db')).toEqual({ x: 140, y: below(64) + 40 })
    expect(overlapsOf(next)).toEqual([])
  })

  it('keeps a moved block inside its group, with its position stored relative to it', () => {
    const next = separateOverlaps(drawn([zone('zone'), block('a', 'zone'), block('b', 'zone')], { zone: '0,0,1000,800', a: '40,40', b: '100,60' }))

    expect(next.nodes.find((thing) => thing.id === 'b')?.parent).toBe('zone')
    expect(next.layout.b).toEqual({ x: 100, y: below(40 + 64), w: 200, h: 64 })
    expect(overlapsOf(next)).toEqual([])
  })
})

describe('a clear spot for something new', () => {
  const size = { w: 200, h: 64 }

  it('is the point given when nothing is in the way there', () => {
    expect(clearAt(drawn([block('a'), block('b')], { a: '0,0', b: '300,0' }), { x: 0, y: 100 }, size)).toEqual({ x: 0, y: 100 })
    expect(clearAt(drawn([block('a')], { a: '0,0' }), { x: 0, y: 0 }, size, 'a')).toEqual({ x: 0, y: 0 })
  })

  it('goes a clear row further down when something is in the way, then a row further up, then a row further down again', () => {
    const row = 64 + ROW_GAP
    expect(clearAt(drawn([block('a')], { a: '0,0' }), { x: 0, y: 0 }, size)).toEqual({ x: 0, y: row })
    // Something else is in the way below, so above is nearer.
    expect(clearAt(drawn([block('a'), block('b')], { a: '0,0', b: '0,80' }), { x: 0, y: 0 }, size)).toEqual({ x: 0, y: -row })
    expect(clearAt(drawn([block('a'), block('b')], { a: '0,0', b: '0,-80' }), { x: 0, y: 0 }, size)).toEqual({ x: 0, y: row })
  })

  // A block that touches the one beside it has no room between them for the dots of a link or the badge of its questions.
  it('leaves air between the new thing and what stands beside it', () => {
    // Touching the right edge of the block, with no gap of its own, is not a clear place.
    expect(clearAt(drawn([block('a')], { a: '0,0' }), { x: 200, y: 0 }, size)).toEqual({ x: 200, y: 64 + ROW_GAP })
    // Neither is a crack that nothing can be read in.
    expect(clearAt(drawn([block('a')], { a: '0,0' }), { x: 200 + 8, y: 0 }, size)).toEqual({ x: 208, y: 64 + ROW_GAP })
  })

  it('leaves the usual room between the new thing and what it goes below or above, however tall either is', () => {
    const tall = { w: 200, h: 120 }
    expect(clearAt(drawn([block('a')], { a: '0,0' }), { x: 0, y: 0 }, tall)).toEqual({ x: 0, y: 64 + ROW_GAP })
    expect(clearAt(drawn([block('b')], { b: '0,200' }), { x: 0, y: 150 }, tall)).toEqual({ x: 0, y: 200 - 120 - ROW_GAP })
  })

  it('does not count the groups the thing beside is inside, since the new thing goes there too', () => {
    const m = drawn([zone('zone'), block('a', 'zone')], { zone: '0,0,1000,800', a: '100,100' })

    expect(clearAt(m, { x: 100, y: 100 }, size, 'a')).toEqual({ x: 100, y: 100 })
    // Without naming the block, the zone is in the way like anything else: the nearest clear row is just above it.
    expect(clearAt(m, { x: 100, y: 300 }, size)).toEqual({ x: 100, y: -(64 + ROW_GAP) })
  })

  it('puts a new block to the right of another, on its row, or a clear row further down when that is taken', () => {
    const free = drawn([block('svc')], { svc: '40,60' })
    const taken = drawn([block('svc'), block('other')], { svc: '40,60', other: '340,60' })

    expect(besideBlock(free, 'svc', 'database', [core])).toEqual({ x: 40 + 200 + BESIDE_GAP, y: 60 })
    expect(besideBlock(taken, 'svc', 'database', [core])).toEqual({ x: 340, y: 60 + 64 + ROW_GAP })
    expect(besideBlock(free, 'nowhere', 'database', [core])).toBeUndefined()
  })

  it('makes room for the words of the block being placed', () => {
    // A block with a long name starts wider than the usual, so it clears more than a block with a short one.
    const pack: PackManifest = { ...core, id: 'wide', name: 'Wide', version: '1', palette: [{ ...core.palette[0]!, type: 'wideType', label: 'A block with a very long name' }] }
    const m = drawn([block('svc'), block('far')], { svc: '40,60', far: '580,60' })

    expect(besideBlock(m, 'svc', 'database', [core])).toEqual({ x: 40 + 200 + BESIDE_GAP, y: 60 })
    expect(besideBlock(m, 'svc', 'wideType', [core, pack])).toEqual({ x: 40 + 200 + BESIDE_GAP, y: 60 + 64 + ROW_GAP })
  })

  it('keeps looking until it is below a tall group, rather than giving up inside it', () => {
    // A zone 800 tall is in the way for ten rows, and another one closes the way up for ten more.
    const m = drawn([zone('above'), zone('zone')], { above: '0,-800,1000,800', zone: '0,0,1000,800' })

    const spot = clearAt(m, { x: 100, y: 0 }, size)

    expect(spot).toEqual({ x: 100, y: 800 + ROW_GAP })
    expect(overlapsOf({ ...m, nodes: [...m.nodes, block('new')], layout: { ...m.layout, new: { ...spot, ...size } } })).toEqual([])
  })

  it('takes the size of what is being placed, so a group clears more room than a block', () => {
    // A group is 480 wide, so it reaches, with air to spare, a block at x 560 that a block 200 wide would have missed.
    const m = drawn([block('svc'), block('far')], { svc: '0,0', far: '560,0' })

    expect(besideBlock(m, 'svc', 'database', [core])).toEqual({ x: 200 + BESIDE_GAP, y: 0 })
    expect(besideBlock(m, 'svc', 'group', [core])).toEqual({ x: 200 + BESIDE_GAP, y: 64 + ROW_GAP })
  })
})

describe('default additions inside a detail frame', () => {
  it('makes room for a service and database below the header without overlap', () => {
    const m = drawn([zone('frame')], {frame:'280,0,480,320'})
    const service = spaceInFrame(m, 'frame', {w:300,h:64})!
    expect(service.x).toBeGreaterThan(280)
    expect(service.y).toBeGreaterThanOrEqual(40)
    const next = drawn([zone('frame'), block('orders','frame')], {frame:'280,0,480,320', orders:[service.x-280,service.y,300,64].join(',')})
    const db = spaceInFrame(next, 'frame', {w:200,h:64})!
    expect(db.y).toBeGreaterThan(service.y+64)
    expect(db.y+64).toBeLessThan(320)
    expect(db.x+200).toBeLessThan(760)
  })

  it('never straddles a frame edge or covers another block when space runs out', () => {
    const m = drawn([zone('frame'),block('busy','frame')], {frame:'0,0,480,160',busy:'30,40,420,100'})
    expect(spaceInFrame(m,'frame',{w:200,h:64})).toBeUndefined()
    expect(spaceInFrame(m,'frame',{w:500,h:64})).toBeUndefined()
  })
})
