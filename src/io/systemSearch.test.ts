import { describe, expect, it } from 'vitest'
import { systemDiagrams } from './systemMap.ts'
import { appearsIn, searchSystem } from './systemSearch.ts'
import { DEFAULT_VIEWPORT } from './storage.ts'
import type { StoredDiagram } from './storage.ts'
import { diagramsWithLive } from '../state/diagrams.ts'
import { model, node } from '../testing/fixtures.ts'

const diagram = (id: string, name: string, nodes: ReturnType<typeof model>['nodes'], level?: 'system-context' | 'containers' | 'components'): StoredDiagram => ({
  id,
  name,
  model: level === undefined ? model(nodes) : { ...model(nodes), level },
  viewport: DEFAULT_VIEWPORT,
  savedAt: 1,
})

describe('search the whole system', () => {
  const system = [
    diagram('top', 'Orders platform', [{ ...node('a', 'service'), name: 'Orders API', opens: 'leaf' }], 'system-context'),
    diagram('leaf', 'Orders API, inside', [{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders store' }], 'components'),
  ]

  it('finds a block by name in every diagram of the system, with its diagram and level', () => {
    const { hits, total } = searchSystem(system, 'orders')

    expect(total).toBe(3)
    expect(hits.map((hit) => [hit.name, hit.diagramName])).toEqual([
      ['Orders API', 'Orders platform'],
      ['Orders API', 'Orders API, inside'],
      ['Orders store', 'Orders API, inside'],
    ])
    expect(hits[0]?.level).toBe('System context')
    expect(hits[1]?.level).toBe('Components')
  })

  it('finds the same name at both levels, and names each one', () => {
    const { hits } = searchSystem(system, 'orders api')

    expect(hits.map((hit) => hit.diagramId)).toEqual(['top', 'leaf'])
    expect(hits.every((hit) => hit.kind === 'original')).toBe(true)
  })

  it('says nothing when the words match nothing, and nothing when nothing is asked', () => {
    expect(searchSystem(system, 'payments')).toEqual({ hits: [], total: 0 })
    expect(searchSystem(system, '   ')).toEqual({ hits: [], total: 0 })
  })

  it('caps the list at 50 while reporting how many blocks matched in all', () => {
    const many = [
      diagram(
        'big',
        'Big',
        Array.from({ length: 65 }, (_, n) => ({ ...node(`b${n}`, 'service'), name: `Worker ${n}` })),
      ),
    ]

    const { hits, total } = searchSystem(many, 'worker')

    expect(hits).toHaveLength(50)
    expect(total).toBe(65)
  })

  it('scopes to the current system and sees live unsaved edits', () => {
    const saved = [
      ...system,
      diagram('other', 'Other example', [{ ...node('ext', 'service'), name: 'Orders legacy' }], 'system-context'),
    ]
    const liveTop = model([
      { ...node('a', 'service'), name: 'Orders API', opens: 'leaf' },
      { ...node('b', 'service'), name: 'Orders unsaved worker' },
    ])

    const inSystem = systemDiagrams(diagramsWithLive('top', liveTop, saved), 'top')
    const { hits } = searchSystem(inSystem, 'orders')

    expect(hits.map((hit) => [hit.diagramId, hit.name])).toEqual([
      ['top', 'Orders API'],
      ['top', 'Orders unsaved worker'],
      ['leaf', 'Orders API'],
      ['leaf', 'Orders store'],
    ])
  })

  it('comes in quickly for a thousand blocks across fifty diagrams', () => {
    const many: StoredDiagram[] = []
    for (let i = 0; i < 50; i++) {
      many.push(diagram(`d${i}`, `D${i}`, Array.from({ length: 20 }, (_, n) => ({ ...node(`b${n}`, 'service'), name: `Service ${i}-${n}` }))))
    }
    const started = performance.now()
    const { hits, total } = searchSystem(many, 'Service')
    const took = performance.now() - started

    expect(hits).toHaveLength(50)
    expect(total).toBe(1000)
    expect(took).toBeLessThan(50)
  })
})

describe('where a block appears', () => {
  it('lists the original and every stand-in that follows it', () => {
    const system = [
      diagram('top', 'Top', [{ ...node('api', 'service'), name: 'Orders API' }]),
      diagram('leaf', 'Leaf', [
        { id: 's1', type: 'service', name: 'Orders API', props: {}, standIn: { diagram: 'top', block: 'api' }, opens: 'top' },
        { id: 's2', type: 'service', name: 'Orders API', props: {}, standIn: { diagram: 'top', block: 'api' }, opens: 'top' },
      ]),
    ]

    const where = appearsIn(system, { diagramId: 'top', blockId: 'api' })

    expect(where.map((hit) => [hit.diagramName, hit.kind])).toEqual([
      ['Top', 'original'],
      ['Leaf', 'stand-in'],
      ['Leaf', 'stand-in'],
    ])
    // From a stand-in, the original is listed first.
    expect(appearsIn(system, { diagramId: 'leaf', blockId: 's1' }).map((hit) => hit.kind)).toEqual(['original', 'stand-in', 'stand-in'])
    expect(appearsIn(system, { diagramId: 'leaf', blockId: 'nope' })).toEqual([])
  })
})
