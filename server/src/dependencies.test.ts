import { expect, it } from 'vitest'
import { DEPENDENCY_LIMIT, linkedSystemIdsOf } from './dependencies.ts'

const idOf = (n: number) => `link${String(n).padStart(12, '0')}`
const nodes = [{ id: 'a', type: 'service' }, { id: 'b', type: 'service' }, { id: 'g', type: 'group' }, { id: 'n', type: 'note' }]

it('reads the systems of a single diagram and of every diagram in a bundle, each once', () => {
  const one = { nodes, linkedSystems: [{ block: 'a', link: idOf(1) }, { block: 'b', link: idOf(2) }] }
  expect(linkedSystemIdsOf(one)).toEqual([idOf(1), idOf(2)])
  const other = { nodes, linkedSystems: [{ block: 'a', link: idOf(2) }, { block: 'b', link: idOf(3) }] }
  expect(linkedSystemIdsOf({ diagrams: [{ id: 'x', model: one }, { id: 'y', model: other }] })).toEqual([idOf(1), idOf(2), idOf(3)])
})

it('leaves out what the app does not take as a link of a block', () => {
  const linkedSystems = [
    null, 'text', { block: 'a' }, { block: 'a', link: 7 }, { block: 'a', link: 'short' }, { block: 'a', link: '../../directories' },
    { block: 'gone', link: idOf(1) }, { block: 'g', link: idOf(2) }, { block: 'n', link: idOf(3) },
    { block: 'a', link: idOf(4) }, { block: 'a', link: idOf(5) },
  ]
  expect(linkedSystemIdsOf({ nodes, linkedSystems })).toEqual([idOf(4)])
  expect(linkedSystemIdsOf({ nodes: [{ type: 'service' }], linkedSystems: [{ link: idOf(1) }] })).toEqual([])
  for (const published of [null, [], 'text', {}, { nodes, linkedSystems: {} }, { diagrams: [null, { model: 3 }] }]) expect(linkedSystemIdsOf(published)).toEqual([])
})

it('stops at the limit of one link', () => {
  const many = Array.from({ length: DEPENDENCY_LIMIT + 5 }, (_, n) => n)
  const published = { nodes: many.map((n) => ({ id: `b${n}` })), linkedSystems: many.map((n) => ({ block: `b${n}`, link: idOf(n) })) }
  expect(linkedSystemIdsOf(published)).toEqual(many.slice(0, DEPENDENCY_LIMIT).map(idOf))
})

it('discards malformed service targets before claiming the local block', () => {
  const linkedSystems = [
    { block: 'a', link: idOf(1), target: { diagram: '../bad', block: 'api' } },
    { block: 'a', link: idOf(2), target: { diagram: 'inner', block: 'api' } },
    { block: 'b', link: idOf(3), target: {} },
  ]
  expect(linkedSystemIdsOf({ nodes, linkedSystems })).toEqual([idOf(2)])
})
