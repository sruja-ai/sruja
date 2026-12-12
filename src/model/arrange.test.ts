import { describe, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from './types.ts'
import { alignBlocks, distributeBlocks, orderBlocks, setLocked } from './arrange.ts'

/** Three blocks of different sizes, placed off the lines. */
function scattered(locks: Partial<Record<string, boolean>> = {}): Model {
  const before = model([node('a', 'service'), node('b', 'service'), node('c', 'service')])
  const nodes = before.nodes.map((n) => (locks[n.id] ? { ...n, locked: true } : n))
  return {
    ...before,
    nodes,
    layout: { a: { x: 0, y: 0, w: 200, h: 64 }, b: { x: 100, y: 50, w: 180, h: 60 }, c: { x: 40, y: 120, w: 220, h: 70 } },
  }
}

const placed = (m: Model) => m.nodes.map((n) => { const l = m.layout[n.id]!; return [n.id, l.x, l.y] })

describe('alignBlocks', () => {
  it('lines blocks up on their left edges and leaves their heights alone', () => {
    expect(placed(alignBlocks(scattered(), ['a', 'b', 'c'], 'left'))).toEqual([
      ['a', 0, 0],
      ['b', 0, 50],
      ['c', 0, 120],
    ])
  })

  it('lines blocks up on their right edges, allowing for their widths', () => {
    // The selection reaches to 280 across.
    expect(placed(alignBlocks(scattered(), ['a', 'b', 'c'], 'right')).map(([id, x]) => [id, x])).toEqual([
      ['a', 80],
      ['b', 100],
      ['c', 60],
    ])
  })

  it('centres blocks on the same line, allowing for their sizes', () => {
    // The selection is 280 wide and 190 tall, so its centre is (140, 95).
    expect(placed(alignBlocks(scattered(), ['a', 'b', 'c'], 'centre')).map(([id, x]) => [id, x])).toEqual([
      ['a', 40],
      ['b', 50],
      ['c', 30],
    ])
    expect(placed(alignBlocks(scattered(), ['a', 'b', 'c'], 'middle')).map(([id, , y]) => [id, y])).toEqual([
      ['a', 63],
      ['b', 65],
      ['c', 60],
    ])
  })

  it('lines blocks up on their top and bottom edges', () => {
    expect(placed(alignBlocks(scattered(), ['a', 'b', 'c'], 'top')).map(([id, , y]) => [id, y])).toEqual([
      ['a', 0],
      ['b', 0],
      ['c', 0],
    ])
    expect(placed(alignBlocks(scattered(), ['a', 'b', 'c'], 'bottom')).map(([id, , y]) => [id, y])).toEqual([
      ['a', 126],
      ['b', 130],
      ['c', 120],
    ])
  })

  it('leaves a locked block where it is, and does not measure the line by it', () => {
    expect(placed(alignBlocks(scattered({ c: true }), ['a', 'b', 'c'], 'left'))).toEqual([
      ['a', 0, 0],
      ['b', 0, 50],
      ['c', 40, 120],
    ])
  })

  it('changes nothing with fewer than two blocks it may move', () => {
    const before = scattered()
    expect(alignBlocks(before, ['a'], 'left')).toBe(before)
    expect(alignBlocks(before, ['a', 'b', 'c'], 'left')).not.toBe(before)
  })

  it('leaves the model it was given untouched', () => {
    const before = scattered()
    alignBlocks(before, ['a', 'b', 'c'], 'top')
    expect(placed(before)).toEqual([
      ['a', 0, 0],
      ['b', 100, 50],
      ['c', 40, 120],
    ])
  })
})

describe('distributeBlocks', () => {
  it('spaces blocks evenly between the first and the last, by their centres', () => {
    // Centres across: a 100, b 190, c 150. In order: a (100), c (150), b (190). Even spacing is 45,
    // so the first and the last stay and the one between moves to a centre of 145.
    expect(placed(distributeBlocks(scattered(), ['a', 'b', 'c'], 'horizontal')).map(([id, x]) => [id, x])).toEqual([
      ['a', 0],
      ['b', 100],
      ['c', 35],
    ])
    // Centres down: a 32, b 80, c 155. Even spacing is 61.5, so b moves to a centre of 93.5.
    expect(placed(distributeBlocks(scattered(), ['a', 'b', 'c'], 'vertical')).map(([id, , y]) => [id, y])).toEqual([
      ['a', 0],
      ['b', 63.5],
      ['c', 120],
    ])
  })

  it('changes nothing with fewer than three blocks', () => {
    const before = scattered()
    expect(distributeBlocks(before, ['a', 'b'], 'horizontal')).toBe(before)
  })
})

describe('orderBlocks', () => {
  const ids = (m: Model) => m.nodes.map((n) => n.id)
  const before = model(['a', 'b', 'c', 'd', 'e'].map((id) => node(id, 'service')))

  it('brings blocks to the front and sends them to the back, keeping their order among themselves', () => {
    expect(ids(orderBlocks(before, ['b', 'd'], 'front'))).toEqual(['a', 'c', 'e', 'b', 'd'])
    expect(ids(orderBlocks(before, ['b', 'd'], 'back'))).toEqual(['b', 'd', 'a', 'c', 'e'])
  })

  it('moves blocks one place forward or backward', () => {
    expect(ids(orderBlocks(before, ['b'], 'forward'))).toEqual(['a', 'c', 'b', 'd', 'e'])
    expect(ids(orderBlocks(before, ['c'], 'backward'))).toEqual(['a', 'c', 'b', 'd', 'e'])
    // Two separate chosen blocks each move one place.
    expect(ids(orderBlocks(before, ['b', 'd'], 'forward'))).toEqual(['a', 'c', 'b', 'e', 'd'])
    expect(ids(orderBlocks(before, ['b', 'd'], 'backward'))).toEqual(['b', 'a', 'd', 'c', 'e'])
  })

  it('changes nothing at the edge', () => {
    expect(orderBlocks(before, ['e'], 'front')).toBe(before)
    expect(orderBlocks(before, ['a'], 'back')).toBe(before)
  })
})

describe('setLocked', () => {
  it('locks and unlocks the blocks named, and only those', () => {
    const before = model([node('a', 'service'), node('b', 'service')])

    const locked = setLocked(before, ['b'], true)
    expect(locked.nodes.map((n) => n.locked)).toEqual([undefined, true])

    expect(setLocked(locked, ['b'], false).nodes.map((n) => n.locked)).toEqual([undefined, undefined])
  })

  it('changes nothing when the blocks are already as asked', () => {
    const before = setLocked(model([node('a', 'service')]), ['a'], true)
    expect(setLocked(before, ['a'], true)).toBe(before)
  })
})
