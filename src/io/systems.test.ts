import { describe, expect, it } from 'vitest'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { treeProblems } from './systems.ts'
import type { Saved } from './storage.ts'

const system = systemRecord('s1', 'Orders system', 'top')
const other = systemRecord('s2', 'Other system', 'far')

/** The system's top, carrying the two blocks children hang from in these fixtures. */
const top = stored('top', 'Orders system', [node('api', 'service'), node('web', 'service')], { systemId: 's1' })

const childOf = (id: string, name: string, diagramId: string, blockId: string, systemId = 's1'): ReturnType<typeof stored> =>
  stored(id, name, [node('db', 'database')], { systemId, parent: { diagramId, blockId } })

const valid = (): Saved => savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'api')], { systems: { s1: system } })

describe('the tree checker', () => {
  it('passes a system whose diagrams all name a kept system', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when exactly one diagram stands above the others, and it is the one the system names as its root', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when a child names a parent kept in the same system', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when the block a child hangs from is one of the parent diagram\'s blocks', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when two children hang from different blocks of one parent', () => {
    const saved = savedWith(
      [top, childOf('leaf1', 'Payment API, inside', 'top', 'api'), childOf('leaf2', 'Web, inside', 'top', 'web')],
      { systems: { s1: system } },
    )
    expect(treeProblems(saved)).toEqual([])
  })

  it('passes when a chain of diagrams climbs back to the root', () => {
    const mid = stored('mid', 'Orders API, inside', [node('midblock', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const deep = stored('deep', 'The middle, inside', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'mid', blockId: 'midblock' } })
    expect(treeProblems(savedWith([top, mid, deep], { systems: { s1: system } }))).toEqual([])
  })

  it('passes when two systems each hold a diagram of the same name', () => {
    const far = stored('far', 'lake', [node('x', 'service')], { systemId: 's2' })
    const lake = stored('lake1', 'Lake', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    expect(treeProblems(savedWith([top, lake, far], { systems: { s1: system, s2: other } }))).toEqual([])
  })

  it('names a diagram that names no kept system', () => {
    const loose = stored('loose', 'Loose', [node('x', 'service')], { systemId: 'ghost' })
    const saved = savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'api'), loose], { systems: { s1: system } })

    expect(treeProblems(saved)).toEqual([{ rule: 1, ids: ['loose'], detail: expect.any(String) }])
  })

  it('names the diagrams when a system has more than one diagram with no parent', () => {
    const extra = stored('extra', 'Extra', [node('x', 'service')], { systemId: 's1' })

    expect(treeProblems(savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'api'), extra], { systems: { s1: system } }))).toEqual([
      { rule: 2, ids: ['top', 'extra'], detail: expect.any(String) },
    ])
  })

  it('names a child whose parent diagram is not kept, or is kept in another system', () => {
    const lost = childOf('leaf', 'Orders API, inside', 'ghost', 'api')
    const far = stored('far', 'Other system', [node('x', 'service')], { systemId: 's2' })
    const crossing = childOf('far2', 'Far, inside', 'far', 'x')

    expect(treeProblems(savedWith([top, lost], { systems: { s1: system } }))).toEqual([{ rule: 3, ids: ['leaf'], detail: expect.any(String) }])
    expect(treeProblems(savedWith([top, far, crossing], { systems: { s1: system, s2: other } }))).toEqual([{ rule: 3, ids: ['far2'], detail: expect.any(String) }])
  })

  it('names a child whose block is not one of its parent\'s blocks', () => {
    const saved = savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'nope')], { systems: { s1: system } })

    expect(treeProblems(saved)).toEqual([{ rule: 4, ids: ['leaf'], detail: expect.any(String) }])
  })

  it('names the two diagrams that hang from one block of one parent', () => {
    const saved = savedWith(
      [top, childOf('leaf1', 'Payment API, inside', 'top', 'api'), childOf('leaf2', 'Orders API, inside', 'top', 'api')],
      { systems: { s1: system } },
    )

    expect(treeProblems(saved)).toEqual([{ rule: 5, ids: ['leaf1', 'leaf2'], detail: expect.any(String) }])
  })

  it('names the diagrams when following parents goes round in a circle and never reaches the root', () => {
    // The root stands beside the circle, so only the rule about cycles is broken.
    const a = stored('a', 'A', [node('ax', 'service')], { systemId: 's1', parent: { diagramId: 'b', blockId: 'bx' } })
    const b = stored('b', 'B', [node('bx', 'service')], { systemId: 's1', parent: { diagramId: 'a', blockId: 'ax' } })

    expect(treeProblems(savedWith([top, a, b], { systems: { s1: system } }))).toEqual([{ rule: 6, ids: ['a', 'b'], detail: expect.any(String) }])
  })

  it('names the diagrams of one system that share a name, whatever the case', () => {
    const lake1 = stored('lake1', 'Lake', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const lake2 = stored('lake2', 'lake', [node('db2', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'web' } })

    expect(treeProblems(savedWith([top, lake1, lake2], { systems: { s1: system } }))).toEqual([
      { rule: 7, ids: ['lake1', 'lake2'], detail: expect.any(String) },
    ])
  })
})
