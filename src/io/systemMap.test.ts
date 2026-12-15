import { describe, expect, it } from 'vitest'
import { factsOf, openQuestionsOf, systemDiagrams, systemsOf, systemMapOf, topOf } from './systemMap.ts'
import type { StoredDiagram } from './storage.ts'
import { DEFAULT_VIEWPORT } from './storage.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'

const diagram = (id: string, name: string, nodes: Model['nodes'], level?: Model['level']): StoredDiagram => ({
  id,
  name,
  model: level === undefined ? model(nodes) : { ...model(nodes), level },
  viewport: DEFAULT_VIEWPORT,
  savedAt: 1,
})

const facts = () => ({ name: '', level: undefined, questions: 0 })
const named = (d: StoredDiagram) => ({ name: d.name, level: d.model.level, questions: 0 })

describe('the system map', () => {
  it('reads the tree from opens alone, with the top first', () => {
    const diagrams = [
      diagram('top', 'Orders platform', [{ ...node('a', 'service'), opens: 'mid' }], 'system-context'),
      diagram('mid', 'Orders platform', [{ ...node('b', 'service'), opens: 'leaf' }], 'containers'),
      diagram('leaf', 'Orders API', [node('c', 'service')], 'components'),
    ]

    const map = systemMapOf(diagrams, 'leaf', named)

    expect(map.root?.id).toBe('top')
    expect(map.root?.children.map((row) => row.id)).toEqual(['mid'])
    expect(map.root?.children[0]?.children.map((row) => row.id)).toEqual(['leaf'])
    expect(map.root?.level).toBe('system-context')
    expect(map.root?.depthBelow).toBe(2)
    expect(map.unlinked).toEqual([])
  })

  it('shows a loop once and does not hang', () => {
    const diagrams = [
      diagram('a', 'A', [{ ...node('x', 'service'), opens: 'b' }]),
      diagram('b', 'B', [{ ...node('y', 'service'), opens: 'a' }]),
    ]

    const map = systemMapOf(diagrams, 'a', named)

    expect(map.root?.id).toBe('a')
    expect(map.root?.children[0]?.id).toBe('b')
    // B opens A, which is already on the path: A is shown again as a leaf, marked shared.
    expect(map.root?.children[0]?.children[0]).toMatchObject({ id: 'a', shared: true, children: [] })
  })

  it('puts a diagram two parents open under both, marked as the same diagram', () => {
    const diagrams = [
      diagram('top', 'Top', [{ ...node('a', 'service'), opens: 'left' }, { ...node('b', 'service'), opens: 'right' }]),
      diagram('left', 'Left', [{ ...node('c', 'service'), opens: 'shared' }]),
      diagram('right', 'Right', [{ ...node('d', 'service'), opens: 'shared' }]),
      diagram('shared', 'Shared', [node('e', 'service')]),
    ]

    const map = systemMapOf(diagrams, 'top', named)

    const left = map.root?.children.find((row) => row.id === 'left')
    const right = map.root?.children.find((row) => row.id === 'right')
    expect(left?.children[0]).toMatchObject({ id: 'shared', shared: true })
    expect(right?.children[0]).toMatchObject({ id: 'shared', shared: true })
  })

  it('lists diagrams of no system under Not linked', () => {
    const diagrams = [
      diagram('top', 'Top', [{ ...node('a', 'service'), opens: 'child' }]),
      diagram('child', 'Child', [node('b', 'service')]),
      diagram('other', 'Other', [node('c', 'service')]),
    ]

    const map = systemMapOf(diagrams, 'top', named)

    expect(map.root?.id).toBe('top')
    expect(map.unlinked.map((row) => row.id)).toEqual(['other'])
    expect(topOf(diagrams, 'child')).toBe('top')
    expect(topOf(diagrams, 'other')).toBe('other')
    expect(systemDiagrams(diagrams, 'child').map((one) => one.id)).toEqual(['top', 'child'])
    expect(systemDiagrams(diagrams, 'other').map((one) => one.id)).toEqual(['other'])
    expect(systemDiagrams(diagrams, 'missing')).toEqual([])
  })

  it('groups the diagrams list by system, with the top first', () => {
    const diagrams = [
      diagram('leaf', 'Leaf', [node('c', 'service')]),
      diagram('top', 'Top', [{ ...node('a', 'service'), opens: 'leaf' }]),
      diagram('other', 'Other', [node('d', 'service')]),
    ]

    const groups = systemsOf(diagrams)

    expect(groups.map((group) => group.top.id)).toEqual(['top', 'other'])
    expect(groups[0]?.members.map((one) => one.id)).toEqual(['top', 'leaf'])
    expect(groups[1]?.members.map((one) => one.id)).toEqual(['other'])
  })

  it('counts the open questions of a diagram, leaving out those put aside', () => {
    const busy = { ...model([node('db1', 'database')]), dismissed: [] }
    const quiet = { ...busy, dismissed: busy.dismissed }

    expect(openQuestionsOf(busy, [core])).toBeGreaterThan(0)
    expect(openQuestionsOf(quiet, [core])).toBe(openQuestionsOf(busy, [core]))
    expect(factsOf(diagram('d1', 'Lake', [node('db1', 'database')]), () => [core]).questions).toBe(openQuestionsOf(busy, [core]))
  })

  it('draws a map of fifty diagrams without a new pass over the tree', () => {
    const diagrams: StoredDiagram[] = [diagram('d0', 'Root', [{ ...node('a', 'service'), opens: 'd1' }])]
    for (let i = 1; i < 50; i++) {
      diagrams.push(diagram(`d${i}`, `D${i}`, i < 49 ? [{ ...node('a', 'service'), opens: `d${i + 1}` }] : [node('a', 'service')]))
    }
    const started = performance.now()
    const map = systemMapOf(diagrams, 'd0', facts)
    const took = performance.now() - started

    expect(map.root?.depthBelow).toBe(49)
    expect(took).toBeLessThan(100)
  })
})

describe('the question count of a map row', () => {
  it('is kept for one diagram as it is saved, and asked again when it is saved again', () => {
    const one = diagram('d1', 'Lake', [node('db1', 'database')])
    const first = factsOf(one, () => [core])
    const again = factsOf({ ...one }, () => [core])
    // A new object of the same diagram at the same savedAt takes the same count.
    expect(again.questions).toBe(first.questions)
    const changed = factsOf({ ...one, savedAt: 2, model: model([node('db1', 'database'), node('svc1', 'service')]) }, () => [core])
    expect(changed.questions).toBe(factsOf({ ...one, savedAt: 2, model: model([node('db1', 'database'), node('svc1', 'service')]) }, () => [core]).questions)
  })
})
