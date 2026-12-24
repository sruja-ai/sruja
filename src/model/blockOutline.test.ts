import { expect, it } from 'vitest'
import { outlineInsetAt, outlineOf } from './blockOutline.ts'
import { routeLinks } from '../canvas/routing.ts'
import type { Shape } from '../canvas/routing.ts'
import { blockHeight, blockLines } from './blockText.ts'
import { shapeOf } from './blockShapes.ts'

const box = { x: 0, y: 0, w: 140, h: 52 }
const types = [{ type: 'parent', label: 'Parent', colour: '#123456', category: 'Data' }]
const child = { type: 'child', label: 'Child', colour: '#123456', category: 'Data', extends: 'parent' }

it('inherits a custom shape and uses a card for an unknown override or type', () => {
  const model = { blocks: [...types, child], blockShapes: { parent: 'hexagon' } }
  expect(shapeOf(model, 'child')).toBe('hexagon')
  expect(shapeOf({ ...model, blockShapes: { ...model.blockShapes, child: null } }, 'child')).toBe('card')
  expect(shapeOf(model, 'database')).toBe('card')
  expect(shapeOf({ ...model, blocks: [{ ...child, extends: 'child' }] }, 'child')).toBe('card')
})

it.each([
  ['card', [10, 10], [10, 10], [10, 10], [10, 10]],
  ['cylinder', [70, 70], [7, 7], [70, 70], [7, 7]],
  ['hexagon', [10, 10], [26, 26], [10, 10], [26, 26]],
  ['pill', [10, 10], [26, 26], [10, 10], [26, 26]],
  ['document', [0, 0], [0, 10], [10, 0], [0, 0]],
] as const)('calculates %s insets at both ends and the middle', (shape, left, top, right, bottom) => {
  for (const [side, length, [start, end]] of [
    ['left', box.h, left], ['top', box.w, top], ['right', box.h, right], ['bottom', box.w, bottom],
  ] as const) {
    expect(outlineInsetAt(shape, box, side, 0)).toBe(start)
    expect(outlineInsetAt(shape, box, side, length / 2)).toBe(0)
    expect(outlineInsetAt(shape, box, side, length)).toBe(end)
  }
  expect(outlineOf(shape, box.w, box.h).detail !== undefined).toBe(shape === 'cylinder' || shape === 'document')
})

it.each(['cylinder', 'hexagon', 'pill', 'document'] as const)('attaches routes to a %s on all sides', (shape) => {
  const block: Shape = { id: 'block', ...box, shape }
  const west: Shape = { id: 'west', x: -260, y: -30, w: 140, h: 52 }
  const east: Shape = { id: 'east', x: 300, y: -30, w: 140, h: 52 }
  const north: Shape = { id: 'north', x: 90, y: -220, w: 140, h: 52 }
  const south: Shape = { id: 'south', x: 90, y: 220, w: 140, h: 52 }
  const links = [west, east, north, south].map(({ id }) => ({ id, from: id, to: block.id, line: 'smooth' as const, label: 'Requests' }))
  const routes = routeLinks([block, west, east, north, south], links)
  for (const [id, side] of [['west', 'left'], ['east', 'right'], ['north', 'top'], ['south', 'bottom']] as const) {
    const route = routes.get(id)!
    const end = route.points.at(-1)!
    const horizontal = side === 'left' || side === 'right'
    const inset = outlineInsetAt(shape, box, side, horizontal ? end.y : end.x)
    const actual = side === 'left' ? end.x : side === 'right' ? box.w - end.x : side === 'top' ? end.y : box.h - end.y
    expect(Math.abs(actual - inset)).toBeLessThan(0.5)
    expect(route.label).not.toBeNull()
  }
})

it('gives a long name enough room above the cylinder rim and between the sides', () => {
  const name = 'Overnight settlements and international reconciliation'
  const card = blockLines(name, '', box.w)
  const cylinder = blockLines(name, '', box.w, 'cylinder')
  expect(blockHeight(cylinder, 'cylinder')).toBe(blockHeight(card) + 14)
  expect(cylinder.name.length).toBe(3)
})
