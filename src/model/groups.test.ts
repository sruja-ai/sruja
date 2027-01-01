import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { GROUP_KINDS, GROUP_KIND_LABEL, GROUP_NAME_REACH, absoluteOf, addGroup, blocksInside, descendants, dropNode, groupAt, groupKind, groupSelection, innerGroupUnderName, joinsLikeBlock, parentsFirst, rectOf, regionOf, regionLookup, storedOf } from './groups.ts'
import { overlapsOf } from './overlaps.ts'
import type { Model, ModelNode } from './types.ts'

/* A zone holding a database and, deeper in, its own small group; a service outside it. */
const zoned = () => {
  const zone: ModelNode = { ...node('zone-raw', 'group', { kind: 'zone' }), name: 'Raw zone' }
  const inner: ModelNode = { ...node('backup', 'group', { kind: 'network' }), parent: 'zone-raw' }
  const db: ModelNode = { ...node('db1', 'database'), parent: 'zone-raw' }
  const saved: ModelNode = { ...node('archive1', 'database'), parent: 'backup' }
  const m = model([zone, inner, db, saved, node('svc1', 'service')], [edge('svc1', 'db1', {}, 'e1')])
  return {
    ...m,
    layout: {
      'zone-raw': { x: 200, y: 100, w: 400, h: 240 },
      db1: { x: 40, y: 60, w: 200, h: 64 },
      backup: { x: 260, y: 40, w: 120, h: 80 },
      archive1: { x: 20, y: 8, w: 80, h: 48 },
      svc1: { x: 0, y: 0, w: 200, h: 64 },
    },
  }
}

const ids = (m: Model) => m.nodes.map((block) => block.id)

describe('groupKind', () => {
  it('reads the kind of a group, and takes anything else as a plain group', () => {
    expect(groupKind(node('a', 'group', { kind: 'network' }))).toBe('network')
    expect(groupKind(node('r', 'group', { kind: 'region' }))).toBe('region')
    expect(groupKind(node('b', 'group'))).toBe('generic')
    // A kind from a pack that is not here must not be a problem.
    expect(groupKind(node('c', 'group', { kind: 'vpc' }))).toBe('generic')
  })
})

describe('regionOf', () => {
  /* A region holding a zone, which holds a database; a service in the region alone; one in no region. */
  const world = () => {
    const region: ModelNode = { ...node('eu', 'group', { kind: 'region' }), name: 'EU' }
    const zone: ModelNode = { ...node('zone-raw', 'group', { kind: 'zone' }), parent: 'eu', name: 'Raw zone' }
    const db: ModelNode = { ...node('db', 'database'), parent: 'zone-raw' }
    const svc: ModelNode = { ...node('svc', 'service'), parent: 'eu' }
    return model([region, zone, db, svc, node('out', 'service')])
  }

  it('is the nearest group of kind region round a block, through any group inside it', () => {
    expect(regionOf(world(), 'db')?.id).toBe('eu')
    expect(regionOf(world(), 'svc')?.id).toBe('eu')
  })

  it('is none for a block in no region, for one in a zone alone, and for the region itself', () => {
    expect(regionOf(world(), 'out')).toBeUndefined()
    expect(regionOf(world(), 'eu')).toBeUndefined()
    expect(regionOf(zoned(), 'db1')).toBeUndefined()
  })

  it('reuses one lookup for every block in a diagram', () => {
    const diagram = world()
    const lookup = regionLookup(diagram)
    for (const block of diagram.nodes) expect(lookup(block.id)).toBe(regionOf(diagram, block.id))
  })

  it('returns no region for a missing parent or a cycle', () => {
    const orphan = { ...node('svc', 'service'), parent: 'gone' }
    const a = { ...node('a', 'group', { kind: 'zone' }), parent: 'b' }
    const b = { ...node('b', 'group', { kind: 'zone' }), parent: 'a' }
    const lookup = regionLookup(model([orphan, a, b]))
    expect(lookup('svc')).toBeUndefined()
    expect(lookup('a')).toBeUndefined()
  })
})

describe('where a block sits', () => {
  it('counts in every group a block is inside', () => {
    const m = zoned()

    expect(absoluteOf(m, 'db1')).toEqual({ x: 240, y: 160 })
    expect(absoluteOf(m, 'archive1')).toEqual({ x: 200 + 260 + 20, y: 100 + 40 + 8 })
    expect(rectOf(m, 'archive1')).toEqual({ x: 480, y: 148, w: 80, h: 48 })
  })

  it('counts the blocks inside a group, however deep, leaving out the groups within it', () => {
    // The database and the archive store; the small group between them is not counted.
    expect(blocksInside(zoned(), 'zone-raw')).toBe(2)
    expect(blocksInside(zoned(), 'backup')).toBe(1)
    expect(blocksInside(zoned(), 'svc1')).toBe(0)
  })

  it('lists everything inside a group, down through the groups within it', () => {
    // Each group is followed at once by what is inside it.
    expect(descendants(zoned(), 'zone-raw')).toEqual(['backup', 'archive1', 'db1'])
    expect(descendants(zoned(), 'backup')).toEqual(['archive1'])
  })

  it('takes a block with nothing saved to sit at its corner, a group at the larger size', () => {
    const m = zoned()

    expect(storedOf(m, 'nowhere')).toEqual({ x: 0, y: 0, w: 200, h: 64 })
    expect(storedOf({ ...m, layout: {} }, 'backup')).toEqual({ x: 0, y: 0, w: 480, h: 320 })
  })
})

describe('a group whose name stands over a group inside it', () => {
  it('is found where an inner group starts under the name, badge and all, and not where a block does or the inner group starts lower', () => {
    // The lake and its zones from the GCP data lake: a raw zone 24 under the lake's top, where the name and its badge reach 28.
    const lake: ModelNode = { ...node('lake', 'group', { kind: 'project' }), name: 'Data lake' }
    const raw: ModelNode = { ...node('zone-raw', 'group', { kind: 'zone' }), parent: 'lake', name: 'Raw zone' }
    const curated: ModelNode = { ...node('zone-curated', 'group', { kind: 'zone' }), parent: 'lake', name: 'Curated zone' }
    const bucket: ModelNode = { ...node('cs-curated', 'database'), parent: 'zone-curated' }
    const m = {
      ...model([lake, raw, curated, bucket]),
      layout: {
        lake: { x: 710, y: 288, w: 360, h: 576 },
        'zone-raw': { x: 30, y: 24, w: 300, h: 152 },
        'zone-curated': { x: 30, y: 192, w: 300, h: 152 },
        'cs-curated': { x: 30, y: 4, w: 240, h: 80 },
      },
    }

    expect(innerGroupUnderName(m, 'lake')).toBe(true)
    // A block 4 under the top is not a group: the name stands over it as over any block.
    expect(innerGroupUnderName(m, 'zone-curated')).toBe(false)
    // An inner group starting exactly where the name reaches is clear of it; one a unit higher is not.
    const rawAt = (y: number) => ({ ...m, layout: { ...m.layout, 'zone-raw': { x: 30, y, w: 300, h: 152 } } })
    expect(innerGroupUnderName(rawAt(GROUP_NAME_REACH - 1), 'lake')).toBe(true)
    expect(innerGroupUnderName(rawAt(GROUP_NAME_REACH), 'lake')).toBe(false)
    expect(innerGroupUnderName(m, 'svc1')).toBe(false)
  })
})

describe('parentsFirst', () => {
  it('moves a group ahead of the blocks inside it that the file listed first, and no further', () => {
    const first = node('first', 'service')
    const zone = node('zone', 'group')
    const db = { ...node('db', 'database'), parent: 'zone' }

    expect(parentsFirst([first, db, zone]).map((block) => block.id)).toEqual(['first', 'zone', 'db'])
    expect(parentsFirst([db, zone]).map((block) => block.id)).toEqual(['zone', 'db'])
  })

  it('keeps a valid order and releases delayed siblings before the next unrelated block', () => {
    const outer = node('outer', 'group')
    const inner = { ...node('inner', 'group'), parent: outer.id }
    const a = { ...node('a', 'service'), parent: inner.id }
    const b = { ...node('b', 'service'), parent: inner.id }
    const last = node('last', 'service')
    const ordered = [outer, inner, a, b, last]
    expect(parentsFirst(ordered)).toEqual(ordered)
    expect(parentsFirst([a, b, inner, outer, last])).toEqual(ordered)
  })

  it('leaves blocks whose groups are not there, or loop, where they are', () => {
    const a = { ...node('a', 'group'), parent: 'b' }
    const b = { ...node('b', 'group'), parent: 'a' }
    const orphan = { ...node('svc', 'service'), parent: 'gone' }

    expect(parentsFirst([a, b, orphan]).map((block) => block.id)).toEqual(['a', 'b', 'svc'])
  })
})

describe('groupAt', () => {
  it('finds the innermost group at a point', () => {
    const m = zoned()

    expect(groupAt(m, { x: 250, y: 150 })?.id).toBe('zone-raw')
    expect(groupAt(m, { x: 470, y: 150 })?.id).toBe('backup')
    expect(groupAt(m, { x: 100, y: 100 })).toBeUndefined()
    expect(groupAt(m, { x: 601, y: 101 })).toBeUndefined()
  })

  it('prefers the group that is deeper inside the others, even when it is the larger one', () => {
    const outer = node('outer', 'group')
    const wide = { ...node('wide', 'group'), parent: 'outer' }
    const m = model([outer, wide])
    m.layout = { outer: { x: 0, y: 0, w: 1000, h: 1000 }, wide: { x: 100, y: 100, w: 1500, h: 1500 } }

    expect(groupAt(m, { x: 500, y: 500 })?.id).toBe('wide')
  })

  it('leaves out the block named and everything inside it, so a group cannot land in its own contents', () => {
    const m = zoned()

    expect(groupAt(m, { x: 470, y: 150 }, 'zone-raw')).toBeUndefined()
    // The small group can still go back into the zone around it.
    expect(groupAt(m, { x: 470, y: 150 }, 'backup')?.id).toBe('zone-raw')
    expect(groupAt(m, { x: 470, y: 150 }, 'db1')?.id).toBe('backup')
  })
})

describe('dropNode', () => {
  it('puts a block inside the group its middle lands in, with its position stored relative to it', () => {
    const next = dropNode(zoned(), 'svc1', { x: 300, y: 180 })

    expect(next.nodes.find((block) => block.id === 'svc1')?.parent).toBe('zone-raw')
    expect(next.layout.svc1).toEqual({ x: 100, y: 80, w: 200, h: 64 })
  })

  it('leaves a block at the top level when only its corner overlaps a group', () => {
    const next = dropNode(zoned(), 'svc1', { x: 520, y: 300 })

    expect(next.nodes[4]).toEqual(node('svc1', 'service'))
    expect(next.layout.svc1).toEqual({ x: 520, y: 300, w: 200, h: 64 })
  })

  it('takes a block out of its group when it is dropped outside', () => {
    const next = dropNode(zoned(), 'db1', { x: 800, y: 100 })

    expect(next.nodes.find((block) => block.id === 'db1')).toEqual(node('db1', 'database'))
    expect(next.layout.db1).toEqual({ x: 800, y: 100, w: 200, h: 64 })
  })

  it('lists a block after the group it went into, wherever it was before', () => {
    const m = zoned()
    const listedFirst = { ...m, nodes: [...m.nodes.slice(-1), ...m.nodes.slice(0, -1)] }
    const next = dropNode(listedFirst, 'svc1', { x: 300, y: 180 })

    expect(ids(listedFirst)).toEqual(['svc1', 'zone-raw', 'backup', 'db1', 'archive1'])
    // It goes right after the group, ahead of what was already inside it and was listed later.
    expect(ids(next)).toEqual(['zone-raw', 'svc1', 'backup', 'db1', 'archive1'])
  })

  it('is not a change when the block is already in the group it would land in, at that spot', () => {
    const m = zoned()

    expect(dropNode(m, 'db1', { x: 240, y: 160 })).toBe(m)
    expect(dropNode(m, 'svc1', { x: 0, y: 0 })).toBe(m)
    expect(dropNode(m, 'nowhere', { x: 0, y: 0 })).toBe(m)
  })

  it('moves a group without touching what is inside it', () => {
    const before = zoned()
    const next = dropNode(before, 'backup', { x: 480, y: 140 })

    expect(next.layout.backup).toEqual({ x: 280, y: 40, w: 120, h: 80 })
    expect(next.layout.archive1).toEqual(before.layout.archive1)
    expect(absoluteOf(next, 'archive1')).toEqual({ x: 500, y: 148 })
  })
})

describe('addGroup', () => {
  it('adds an empty group at a point, called after the first free number', () => {
    const next = addGroup(zoned(), { x: 0, y: 600 })

    expect(next.nodes.at(-1)).toEqual({ id: 'grp1', type: 'group', name: 'Group 1', props: { kind: 'generic' } })
    expect(next.layout.grp1).toEqual({ x: 0, y: 600, w: 480, h: 320 })
  })

  it('names a group after its kind', () => {
    const next = addGroup(addGroup(zoned(), { x: 0, y: 0 }, { kind: 'zone' }), { x: 0, y: 0 }, { kind: 'zone' })

    expect(next.nodes.filter((group) => group.type === 'group' && group.id.startsWith('grp')).map((group) => [group.id, group.name, group.props])).toEqual([
      ['grp1', 'Zone 1', { kind: 'zone' }],
      ['grp2', 'Zone 2', { kind: 'zone' }],
    ])
  })

  it('calls a new region after its kind, and keeps the kind', () => {
    const next = addGroup(addGroup(model(), { x: 0, y: 0 }, { kind: 'region' }), { x: 0, y: 600 }, { kind: 'region' })

    expect(next.nodes.filter((group) => group.type === 'group').map((group) => [group.name, group.props])).toEqual([
      ['Region 1', { kind: 'region' }],
      ['Region 2', { kind: 'region' }],
    ])
  })

  it('puts the new group inside the group the point is in', () => {
    const next = addGroup(zoned(), { x: 260, y: 160 })

    expect(next.nodes.find((group) => group.id === 'grp1')?.parent).toBe('zone-raw')
    expect(next.layout.grp1).toEqual({ x: 60, y: 60, w: 480, h: 320 })
  })
})

describe('groupSelection', () => {
  // The billing fixture of the diagramming review (P2.1): the API and the queue are selected, and
  // the store they keep sits between them, under the rectangle the group would draw.
  const billing = () => {
    const m = model([node('svc1', 'service'), node('db1', 'database'), node('queue1', 'queue')])
    m.layout = { svc1: { x: 200, y: 100, w: 200, h: 64 }, db1: { x: 600, y: 60, w: 200, h: 64 }, queue1: { x: 560, y: 280, w: 200, h: 64 } }
    return m
  }

  it('draws a group round the blocks named, a little outside them, and leaves the model as it was', () => {
    const m = model([node('svc1', 'service'), node('db1', 'database')])
    m.layout = { svc1: { x: 100, y: 100, w: 200, h: 64 }, db1: { x: 400, y: 300, w: 160, h: 80 } }

    const next = groupSelection(m, ['svc1', 'db1'])

    expect(next.nodes.map((block) => [block.id, block.parent])).toEqual([
      ['grp1', undefined],
      ['svc1', 'grp1'],
      ['db1', 'grp1'],
    ])
    expect(next.layout).toEqual({
      grp1: { x: 60, y: 60, w: 540, h: 360 },
      svc1: { x: 40, y: 40, w: 200, h: 64 },
      db1: { x: 340, y: 240, w: 160, h: 80 },
    })
    expect(m.nodes.map((block) => block.parent)).toEqual([undefined, undefined])
  })

  // Membership is what was selected: a block that was left out but sits under the rectangle the
  // group draws is moved out from under it, in the same step, so the drawing says what is in (P2.1).
  it('moves what was not selected out from under the new group', () => {
    const next = groupSelection(billing(), ['svc1', 'queue1'])

    expect(next.nodes.find((block) => block.id === 'db1')?.parent).toBeUndefined()
    // The group's rectangle covers it no longer: it stands just below, clear.
    const frame = rectOf(next, 'grp1')
    const db = rectOf(next, 'db1')
    expect(frame.y + frame.h).toBeLessThanOrEqual(db.y)
    // It moved straight down, keeping its place across the canvas, and nothing sits on anything.
    expect(db.x).toBe(600)
    expect(overlapsOf(next)).toEqual([])
  })

  // A stray that is a group, with one of its own under the frame and one clear of it: the group
  // travels, and what it holds travels with it once, not once each (the P2 review).
  it('moves a stray group and what it holds once', () => {
    const m = model([
      node('svc1', 'service'),
      node('queue1', 'queue'),
      { ...node('side', 'group'), props: { kind: 'generic' } },
      { ...node('inner1', 'service'), parent: 'side' },
      { ...node('inner2', 'cache'), parent: 'side' },
    ])
    m.layout = {
      svc1: { x: 200, y: 100, w: 200, h: 64 },
      queue1: { x: 560, y: 280, w: 200, h: 64 },
      side: { x: 200, y: 360, w: 400, h: 260 },
      inner1: { x: 40, y: 0, w: 200, h: 64 },
      inner2: { x: 40, y: 200, w: 200, h: 64 },
    }

    const next = groupSelection(m, ['svc1', 'queue1'])

    // The new group's frame runs to 384 down the canvas, with the room round it: the side group and
    // its first member dip under it, the second does not. Every one of the three moves the same
    // distance - the group once, its members with it.
    const moved = absoluteOf(next, 'side').y - absoluteOf(m, 'side').y
    expect(moved).toBeGreaterThan(0)
    expect(absoluteOf(next, 'inner1').y - absoluteOf(m, 'inner1').y).toBe(moved)
    expect(absoluteOf(next, 'inner2').y - absoluteOf(m, 'inner2').y).toBe(moved)
    // What the stray group holds is still inside it.
    const frame = rectOf(next, 'side')
    const inside = rectOf(next, 'inner1')
    expect(frame.x).toBeLessThanOrEqual(inside.x)
    expect(frame.y).toBeLessThanOrEqual(inside.y)
    expect(inside.x + inside.w).toBeLessThanOrEqual(frame.x + frame.w)
    expect(inside.y + inside.h).toBeLessThanOrEqual(frame.y + frame.h)
    expect(overlapsOf(next)).toEqual([])
  })

  // The room the strays are moved to is chosen clear: what already stood below the frame is not
  // landed on, or the warning the grouping removed comes back about a different pair (P2 review).
  it('pushes the strays past what already stood below', () => {
    const m = billing()
    const withCache = { ...m, nodes: [...m.nodes, node('cache1', 'cache')], layout: { ...m.layout, cache1: { x: 600, y: 430, w: 200, h: 64 } } }

    const next = groupSelection(withCache, ['svc1', 'queue1'])

    // The database moved out from under, and not onto the cache: nothing sits on anything.
    expect(next.layout.db1!.y).toBeGreaterThanOrEqual(withCache.layout.cache1!.y + 64)
    expect(overlapsOf(next)).toEqual([])
    // The cache that stood below is where it was.
    expect(next.layout.cache1).toEqual(withCache.layout.cache1)
  })

  // A stray that belongs to a zone which itself stays clear of the frame keeps its zone: the zone
  // grows to hold it where it now stands, as a group takes the room its members need (PR review).
  it('grows the zone a stray belongs to, so it still holds it', () => {
    const m = billing()
    const zone = { ...node('zone', 'group'), props: { kind: 'generic' } }
    const zoned = {
      ...m,
      nodes: [zone, ...m.nodes.map((block) => (block.id === 'db1' ? { ...block, parent: 'zone' } : block))],
      // The zone stands clear of the frame, to its right; the store sits inside the frame, sticking
      // out of the zone's left side, as it was put there.
      layout: { ...m.layout, zone: { x: 830, y: 100, w: 400, h: 300 }, db1: { x: -230, y: -40, w: 200, h: 64 } },
    }

    const next = groupSelection(zoned, ['svc1', 'queue1'])

    // The store moved below the frame; the zone grew and holds it still.
    const db = rectOf(next, 'db1')
    const zoneFrame = rectOf(next, 'zone')
    expect(db.y).toBeGreaterThanOrEqual(424)
    expect(zoneFrame.y).toBeLessThanOrEqual(db.y)
    expect(db.y + db.h).toBeLessThanOrEqual(zoneFrame.y + zoneFrame.h)
    expect(next.layout.zone!.h).toBeGreaterThan(300)
    expect(next.nodes.find((block) => block.id === 'db1')?.parent).toBe('zone')
  })

  // The grown zone itself is moved past what it then covers, or the grouping ends in a warning
  // about a different pair again (the PR review's second gap).
  it('pushes a grown zone past what it grows onto', () => {
    const m = billing()
    const zone = { ...node('zone', 'group'), props: { kind: 'generic' } }
    const cache = node('cache1', 'cache')
    const zoned = {
      ...m,
      nodes: [zone, cache, ...m.nodes.map((block) => (block.id === 'db1' ? { ...block, parent: 'zone' } : block))],
      layout: {
        ...m.layout,
        zone: { x: 830, y: 100, w: 400, h: 300 },
        db1: { x: -230, y: -40, w: 200, h: 64 },
        // The cache stands clear of the frame, where the zone will grow to: just under its grown bottom.
        cache1: { x: 900, y: 340, w: 200, h: 64 },
      },
    }

    const next = groupSelection(zoned, ['svc1', 'queue1'])

    // The zone grew, and grew clear: nothing sits on anything, and the cache did not move.
    expect(overlapsOf(next)).toEqual([])
    expect(next.layout.cache1).toEqual(zoned.layout.cache1)
    // The zone still holds the store it keeps.
    const db = rectOf(next, 'db1')
    const zoneFrame = rectOf(next, 'zone')
    expect(db.y + db.h).toBeLessThanOrEqual(zoneFrame.y + zoneFrame.h)
  })

  // A zone inside another zone: the grown zone's place is read from the canvas, not from its
  // holder's coordinates, or the push misses what it covers and the warning comes back (PR review,
  // round 2).
  it('pushes a zone that sits inside another zone, by its place on the canvas', () => {
    const m = billing()
    const outer = { ...node('outer', 'group'), props: { kind: 'generic' } }
    const inner = { ...node('inner', 'group'), props: { kind: 'generic' }, parent: 'outer' }
    const cache = node('cache1', 'cache')
    const zoned = {
      ...m,
      nodes: [outer, inner, cache, ...m.nodes.map((block) => (block.id === 'db1' ? { ...block, parent: 'inner' } : block))],
      // Both zones stand clear of the frame, to the right; the store sits in the frame, sticking out
      // of the inner zone's left side; the cache stands under where the inner zone grows to.
      layout: {
        ...m.layout,
        outer: { x: 830, y: 100, w: 900, h: 600 },
        inner: { x: 30, y: 0, w: 1400, h: 300 },
        db1: { x: -260, y: -40, w: 200, h: 64 },
        cache1: { x: 1760, y: 500, w: 200, h: 64 },
      },
    }

    const next = groupSelection(zoned, ['svc1', 'queue1'])

    // The inner zone grew, and was pushed past the cache by its place on the canvas.
    const frame = rectOf(next, 'inner')
    expect(frame.y).toBeGreaterThanOrEqual(564)
    // The cache did not move, nothing sits on anything, and the store is still in the inner zone.
    expect(next.layout.cache1).toEqual(zoned.layout.cache1)
    expect(overlapsOf(next)).toEqual([])
    // The store stuck out of the zone's sides before the move, as it was put there; what the move
    // changed is the bottom, so that is what must hold.
    const db = rectOf(next, 'db1')
    expect(db.y).toBeGreaterThanOrEqual(frame.y)
    expect(db.y + db.h).toBeLessThanOrEqual(frame.y + frame.h)
  })

  it('leaves a locked block under the new group where it is', () => {
    const m = billing()
    const locked = { ...m, nodes: m.nodes.map((block) => (block.id === 'db1' ? { ...block, locked: true } : block)) }
    const next = groupSelection(locked, ['svc1', 'queue1'])

    expect(next.layout.db1).toEqual(locked.layout.db1)
  })

  it('wraps only the outermost blocks: a selected group brings its contents, and nothing moves twice', () => {
    const m = zoned()
    const next = groupSelection(m, ['zone-raw', 'svc1', 'db1', 'backup'])

    expect(ids(next)).toEqual(['grp1', 'zone-raw', 'backup', 'db1', 'archive1', 'svc1'])
    expect(next.nodes.find((block) => block.id === 'zone-raw')?.parent).toBe('grp1')
    expect(next.nodes.find((block) => block.id === 'db1')?.parent).toBe('zone-raw')
    expect(next.layout.db1).toEqual(m.layout.db1)
    // The group was drawn round the zone, at (200, 100), and the service, at (0, 0).
    expect(next.layout.grp1).toEqual({ x: -40, y: -40, w: 680, h: 420 })
    expect(next.layout['zone-raw']).toEqual({ x: 240, y: 140, w: 400, h: 240 })
    expect(absoluteOf(next, 'db1')).toEqual(absoluteOf(m, 'db1'))
  })

  it('puts the group inside the group the blocks all share, and otherwise at the top level', () => {
    const m = zoned()
    const inside = groupSelection(m, ['db1'])
    const across = groupSelection(m, ['db1', 'svc1'])

    expect(inside.nodes.find((block) => block.id === 'grp1')?.parent).toBe('zone-raw')
    expect(inside.nodes.find((block) => block.id === 'grp1')).toBe(inside.nodes[2])
    expect(inside.layout.grp1).toEqual({ x: 0, y: 20, w: 280, h: 144 })
    expect(inside.layout.db1).toEqual({ x: 40, y: 40, w: 200, h: 64 })
    expect('parent' in (across.nodes.find((block) => block.id === 'grp1') ?? {})).toBe(false)
  })

  it('changes nothing when no block is named', () => {
    const m = zoned()

    expect(groupSelection(m, [])).toBe(m)
  })
})

describe('joinsLikeBlock', () => {
  it('takes a block, and a group that opens another diagram, as something a connection can be drawn to, and no other group', () => {
    expect(joinsLikeBlock(node('svc1', 'service'))).toBe(true)
    // Such a group stands for blocks drawn in full elsewhere: the connections that reached them reach it.
    expect(joinsLikeBlock({ ...node('sources', 'group', { kind: 'generic' }), opens: 'the-other' })).toBe(true)
    // A frame for other blocks is not joined itself.
    expect(joinsLikeBlock(node('zone-raw', 'group', { kind: 'zone' }))).toBe(false)
  })
})

describe('the kinds of group', () => {
  it('include the cluster a deployment view draws blocks inside (spec 12)', () => {
    expect(groupKind(node('c', 'group', { kind: 'cluster' }))).toBe('cluster')
    expect(GROUP_KIND_LABEL.cluster).toBe('Cluster')
    // A cluster holds blocks to run them, like a region: its edge is a whole line.
    expect(GROUP_KINDS).toContain('cluster')
  })
})
