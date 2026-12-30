import { describe, expect, it } from 'vitest'
import { systemDiagrams } from './systemMap.ts'
import { appearsIn, searchSystem } from './systemSearch.ts'
import type { StoredDiagram } from './storage.ts'
import { diagramsWithLive } from '../state/diagrams.ts'
import { model, node, stored } from '../testing/fixtures.ts'

const diagram = (id: string, name: string, nodes: ReturnType<typeof model>['nodes'], level?: 'system-context' | 'containers' | 'components'): StoredDiagram =>
  stored(id, name, nodes, { model: level === undefined ? model(nodes) : { ...model(nodes), level } })

describe('search the whole system', () => {
  const system = [
    diagram('top', 'Orders platform', [{ ...node('a', 'service'), name: 'Orders API', opens: 'leaf' }], 'system-context'),
    { ...diagram('leaf', 'Orders API, inside', [{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders store' }], 'components'), systemId: 's', parent: { diagramId: 'top', blockId: 'a' } },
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

  it('lists the named views a block carries, with the diagram each one shows', () => {
    const withView = [
      diagram('top', 'Orders platform', [{ ...node('a', 'service'), name: 'Orders API', opens: 'leaf', views: [{ label: 'Deployment', diagram: 'view' }] }], 'system-context'),
      { ...diagram('leaf', 'Orders API, inside', [{ ...node('svc1', 'service'), name: 'Orders API' }], 'components'), systemId: 's', parent: { diagramId: 'top', blockId: 'a' } },
      { ...diagram('view', 'Orders deployed', [node('pod1', 'service')]), systemId: 's', parent: { diagramId: 'top', blockId: 'a' } },
    ]

    const { hits } = searchSystem(withView, 'orders api')

    expect(hits[0]?.views).toEqual([{ label: 'Deployment', diagramId: 'view', diagramName: 'Orders deployed' }])
    // The diagram named as a view is not a hit of its own: the block that carries it is where it is found.
    expect(hits.map((hit) => hit.diagramId)).toEqual(['top', 'leaf'])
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

// About matches (roadmap #167): a teammate who knows the team or half a runbook title finds the block.
describe('search by owner, runbook or docs (roadmap #167)', () => {
  const owned = [
    diagram('shop', 'Shop', [
      { ...node('zone1', 'group'), name: 'Checkout zone', about: { owner: 'Checkout team' } },
      { ...node('svc1', 'service'), name: 'Checkout API', parent: 'zone1' },
      { ...node('svc2', 'service'), name: 'Orders API', about: { owner: 'Checkout team' } },
      { ...node('svc3', 'service'), name: 'Billing API', about: { owner: 'Billing team' } },
    ], 'containers'),
    diagram('inside', 'Inside', [
      { ...node('worker1', 'job'), name: 'Recovery worker', about: { runbook: 'https://wiki.example.com/runbooks/checkout-recovery' } },
      { ...node('db1', 'database'), name: 'Replay store', about: { runbook: 'https://wiki.example.com/runbooks/checkout%20recovery' } },
    ], 'components'),
  ]

  it('finds every block a team owns across the system, and says why', () => {
    const { hits, total } = searchSystem(owned, 'checkout team')

    expect(total).toBe(3)
    // The group that says the owner matches too, before the blocks it answers for.
    expect(hits.map((hit) => [hit.name, hit.why])).toEqual([
      ['Checkout zone', 'owner: Checkout team'],
      ['Checkout API', 'owner: Checkout team'],
      ['Orders API', 'owner: Checkout team'],
    ])
  })

  it('finds a runbook by its readable URL words, hyphenated or percent-encoded', () => {
    const { hits, total } = searchSystem(owned, 'checkout recovery')

    expect(total).toBe(2)
    expect(hits.map((hit) => hit.name)).toEqual(['Recovery worker', 'Replay store'])
    expect(hits[0]?.why).toContain('runbook:')
  })

  it('matches uppercase letters that percent-decoding brings back', () => {
    const encoded = [
      diagram('encoded', 'Encoded', [
        { ...node('svc1', 'service'), name: 'Orders API', about: { runbook: 'https://wiki.example.com/runbooks/%43heckout-recovery' } },
        { ...node('svc2', 'service'), name: 'Billing API', about: { runbook: 'https://wiki.example.com/runbooks/%C3%89quipe' } },
        { ...node('svc3', 'service'), name: 'Replay store', about: { runbook: 'https://wiki.example.com/runbooks/checkout%zzrecovery' } },
      ], 'components'),
    ]

    expect(searchSystem(encoded, 'checkout').hits.map((hit) => hit.name)).toEqual(['Orders API', 'Replay store'])
    expect(searchSystem(encoded, 'équipe').hits.map((hit) => hit.name)).toEqual(['Billing API'])
  })

  it('a name hit carries no why', () => {
    const { hits } = searchSystem(owned, 'billing api')
    expect(hits.map((hit) => hit.name)).toEqual(['Billing API'])
    expect(hits[0]?.why).toBeUndefined()
  })

  it('an override removes the inherited owner match and answers as its own', () => {
    const overridden = [
      owned[0]!,
      owned[1]!,
    ]
    overridden[0] = {
      ...owned[0]!,
      model: {
        ...owned[0]!.model,
        nodes: owned[0]!.model.nodes.map((one) => (one.id === 'svc1' ? { ...one, about: { owner: 'Billing team' } } : one)),
      },
    }

    // The group's default still says Checkout team; the block no longer does.
    expect(searchSystem(overridden, 'checkout team').hits.map((hit) => hit.name)).toEqual(['Checkout zone', 'Orders API'])
    const { hits } = searchSystem(overridden, 'billing team')
    expect(hits.map((hit) => [hit.name, hit.why])).toEqual([['Checkout API', 'owner: Billing team'], ['Billing API', 'owner: Billing team']])
  })

  it('name matches come first even when the list is capped', () => {
    const mixed = [
      diagram('mixed', 'Mixed', [
        { ...node('n1', 'service'), name: 'Checkout team page' },
        { ...node('a1', 'service'), name: 'Alpha', about: { owner: 'Checkout team' } },
        { ...node('a2', 'service'), name: 'Beta', about: { owner: 'Checkout team' } },
      ]),
    ]

    const { hits, total } = searchSystem(mixed, 'checkout team', 2)

    expect(total).toBe(3)
    expect(hits.map((hit) => [hit.name, hit.why])).toEqual([
      ['Checkout team page', undefined],
      ['Alpha', 'owner: Checkout team'],
    ])
  })

  it('a block matches once, however many of its fields match', () => {
    const both = [
      diagram('both', 'Both', [
        { ...node('x1', 'service'), name: 'Unrelated', about: { owner: 'Checkout team', runbook: 'https://wiki.example.com/checkout-team' } },
      ]),
    ]

    const { hits, total } = searchSystem(both, 'checkout team')

    expect(total).toBe(1)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.why).toBe('owner: Checkout team')
  })
})
