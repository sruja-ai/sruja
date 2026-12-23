import { describe, expect, it } from 'vitest'
import { edge, model, node, stored } from '../testing/fixtures.ts'
import type { ModelNode } from '../model/types.ts'
import type { StoredDiagram } from './storage.ts'
import { impactOf } from './impact.ts'

/** A service, a queue, a worker and a shared database — with a cycle, a missing linked diagram and an unrelated service. */
const system = (over: { extra?: ModelNode[] } = {}): StoredDiagram[] => {
  const nodes: ModelNode[] = [
    { ...node('client', 'client'), name: 'Storefront' },
    { ...node('orders', 'service'), name: 'Orders API' },
    { ...node('queue', 'queue'), name: 'Order events' },
    { ...node('worker', 'job'), name: 'Fulfilment worker' },
    { ...node('db', 'database'), name: 'Shared orders DB' },
    { ...node('audit', 'service'), name: 'Audit log' },
    { ...node('ghost', 'service'), name: 'Ghost child', opens: 'd_missing' },
    ...(over.extra ?? []),
  ]
  const edges = [
    edge('client', 'orders', { interaction: 'call', call: 'sync', protocol: 'http' }),
    edge('orders', 'queue', { interaction: 'sends' }),
    edge('queue', 'worker', { interaction: 'takes' }),
    edge('worker', 'db', { interaction: 'writes' }),
    edge('worker', 'orders', { interaction: 'call', call: 'sync' }),
    edge('orders', 'db', { interaction: 'read-write', protocol: 'sql' }),
    edge('audit', 'db', { interaction: 'reads' }),
  ]
  return [{ ...stored('main', 'Orders system', nodes), model: model(nodes, edges) }]
}

const names = (paths: { steps: { name: string }[] }[]) => paths.map((path) => path.steps.map((step) => step.name))

/** The system with a block that carries one named view, kept or not. */
const systemWithView = (viewKept: boolean): StoredDiagram[] => {
  const base = system({ extra: [{ ...node('panel', 'service'), name: 'Panel', views: [{ label: 'Deployment', diagram: 'd_view' }] }] })
  return viewKept ? [...base, { ...stored('d_view', 'Deployed', [node('pod1', 'service')]), systemId: '', parent: { diagramId: 'main', blockId: 'panel' } }] : base
}

/** A system whose kept view hangs from the block that names it. */
const viewSystem = (): StoredDiagram[] => [
  stored('main', 'Orders system', [{ ...node('panel', 'service'), name: 'Panel', views: [{ label: 'Deployment', diagram: 'd_view' }] }]),
  { ...stored('d_view', 'Deployed', [node('pod1', 'service')]), systemId: '', parent: { diagramId: 'main', blockId: 'panel' } },
]

/** The system with a block that opens one diagram and carries it again as a view, plus a view that is nowhere. */
const systemWithViews = (viewKept: boolean): StoredDiagram[] => {
  const base = system({
    extra: [
      {
        ...node('viewer', 'service'),
        name: 'Viewer',
        opens: 'd_view',
        views: [
          { label: 'Deployment', diagram: 'd_view' },
          { label: 'Nowhere', diagram: 'd_missing' },
        ],
      },
    ],
  })
  if (!viewKept) return base
  return [...base, { ...stored('d_view', 'Deployed', [node('pod1', 'service')]), systemId: '', parent: { diagramId: 'main', blockId: 'viewer' } }]
}

describe('impactOf (roadmap #170)', () => {
  it('splits the dependents of a shared store into direct and indirect, each with its path and how it reaches', () => {
    const result = impactOf(system(), 'main', 'db')

    expect(names(result.dependents)).toEqual([
      ['Orders API'],
      ['Fulfilment worker'],
      ['Audit log'],
      ['Storefront', 'Orders API'],
    ])
    // Each step carries the connection that joins it to the next one, the last to the store asked about.
    const kinds = result.dependents.map((path) => path.steps[0]?.edgeKind)
    expect(kinds).toEqual(['read-write', 'write', 'read', 'sync'])
    // The calls between Orders API, the queue and the worker go round; the circle is named once.
    expect(result.cycles).toEqual([['Orders API', 'Order events', 'Fulfilment worker']])
  })

  it('reads the consumer of a queue as the one that depends on it, though the arrow points at the consumer', () => {
    const queue = impactOf(system(), 'main', 'queue')
    expect(names(queue.dependents)).toEqual([['Orders API'], ['Fulfilment worker'], ['Storefront', 'Orders API']])
    expect(queue.dependents.map((path) => path.steps[0]?.edgeKind)).toEqual(['event', 'queued', 'sync'])
    expect(names(queue.dependencies)).toEqual([])
    expect(names(impactOf(system(), 'main', 'worker').dependents)).toEqual([])
    expect(names(impactOf(system(), 'main', 'worker').dependencies)).toContainEqual(['Order events'])
  })

  it('reads a connection saved before connections said what they do as the rest of the app does', () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => node(id, 'service'))
    const old = [{ ...stored('main', 'Old', nodes), model: model(nodes, [edge('a', 'd', { call: 'sync' }), edge('b', 'd', { call: 'async' }), edge('c', 'd', { interaction: 'unspecified' })]) }]
    expect(impactOf(old, 'main', 'd').dependents.map((path) => path.steps[0]?.edgeKind)).toEqual(['sync', 'event', 'unclear'])
  })

  it('names a block’s linked views once, and only when their diagram is not kept here', () => {
    expect(impactOf(systemWithViews(false), 'main', 'viewer').missing).toEqual([
      { diagramId: 'd_view', from: 'Viewer' },
      { diagramId: 'd_missing', from: 'Viewer' },
    ])
    // A view kept here is followed by the tree it hangs in, so it is not also named as missing.
    expect(impactOf(systemWithViews(true), 'main', 'viewer').missing).toEqual([{ diagramId: 'd_missing', from: 'Viewer' }])
  })

  it('offers a kept view as a place to look, without making it a dependency', () => {
    expect(impactOf(systemWithView(false), 'main', 'panel').views).toEqual([])

    const kept = impactOf(systemWithView(true), 'main', 'panel')

    expect(kept.views).toEqual([{ diagramId: 'd_view', from: 'Panel', label: 'Deployment' }])
    // Navigation, not an edge: no path is invented between the block and the view.
    expect(kept.dependents).toEqual([])
    expect(kept.dependencies).toEqual([])
  })

  it('does not bridge from a named view up to the block it hangs beside', () => {
    const result = impactOf(viewSystem(), 'd_view', 'pod1')

    // A view is beside the block, not inside it: neither direction may claim the block as a path.
    expect(names(result.dependents)).toEqual([])
    expect(names(result.dependencies)).toEqual([])
  })

  it('follows the dependencies the other way, and does not wander into unrelated blocks', () => {
    const result = impactOf(system(), 'main', 'client')

    expect(names(result.dependencies)).toEqual([
      ['Orders API'],
      ['Order events', 'Orders API'],
      ['Shared orders DB', 'Orders API'],
    ])
    expect(names(result.dependencies).flat()).not.toContain('Audit log')
  })

  it('reports a cycle once, without walking it forever', () => {
    const result = impactOf(system(), 'main', 'queue')

    expect(result.cycles.length).toBe(1)
    expect(result.cycles[0]).toEqual(['Orders API', 'Order events', 'Fulfilment worker'])
    // Every dependent is still named once.
    const seen = result.dependents.flatMap((path) => path.steps.map((step) => step.name))
    expect(seen).toContain('Orders API')
  })

  it('merges a stand-in with its original, so a caller through the stand-in is counted once', () => {
    const standIn = { ...node('si', 'service'), name: 'Orders API', standIn: { diagram: 'main', block: 'orders' }, opens: 'main' }
    const caller = { ...node('far', 'service'), name: 'Far caller' }
    const elsewhere = { ...stored('elsewhere', 'Elsewhere', [standIn, caller]), model: model([standIn, caller], [edge('far', 'si', { interaction: 'call', call: 'sync' })]) }
    const result = impactOf([...system(), elsewhere], 'main', 'db')

    const throughStandIn = result.dependents.filter((path) => path.steps.some((step) => step.diagramId === 'elsewhere'))
    expect(throughStandIn).toHaveLength(1)
    expect(names(throughStandIn)).toEqual([['Far caller', 'Orders API']])
    // The path names where the caller is drawn, and the original it really reaches.
    expect(throughStandIn[0]?.steps.map((step) => step.diagramId)).toEqual(['elsewhere', 'main'])
  })

  it('gives a stand-in the callers and dependencies of its original', () => {
    const standIn = { ...node('si', 'service'), name: 'Orders API', standIn: { diagram: 'main', block: 'orders' }, opens: 'main' }
    const all = [...system(), stored('elsewhere', 'Elsewhere', [standIn])]

    expect(impactOf(all, 'elsewhere', 'si')).toEqual(impactOf(all, 'main', 'orders'))
    expect(names(impactOf(all, 'elsewhere', 'si').dependents)).toContainEqual(['Storefront'])
  })

  it('says when a linked diagram is not here, and asks nothing of it', () => {
    const result = impactOf(system(), 'main', 'ghost')

    expect(result.dependents).toEqual([])
    expect(result.dependencies).toEqual([])
    expect(result.missing).toEqual([{ diagramId: 'd_missing', from: 'Ghost child' }])
  })

  it('treats sitting inside a group as containment, never as a runtime dependency', () => {
    const grouped = system({ extra: [{ ...node('zone', 'group'), name: 'Orders zone', props: { kind: 'zone' } }] })
    grouped[0]!.model.nodes = grouped[0]!.model.nodes.map((one) => (one.id === 'orders' ? { ...one, parent: 'zone' } : one))

    const result = impactOf(grouped, 'main', 'zone')

    expect(result.dependents).toEqual([])
    expect(result.dependencies).toEqual([])
  })

  it('answers an incomplete model with nothing to say, without throwing', () => {
    const bare = [{ ...stored('bare', 'Bare', [node('alone', 'service')]), model: model([node('alone', 'service')]) }]

    expect(impactOf(bare, 'bare', 'alone')).toEqual({ dependents: [], dependencies: [], missing: [], cycles: [], views: [] })
    expect(impactOf(system(), 'main', 'nobody')).toEqual({ dependents: [], dependencies: [], missing: [], cycles: [], views: [] })
  })
})

describe('cycles and the block asked about (whole-PR review)', () => {
  it('an unrelated block does not inherit the system-wide cycle', () => {
    const result = impactOf(system(), 'main', 'audit')

    expect(result.cycles).toEqual([])
    // Its own reading is untouched.
    expect(names(result.dependencies)).toEqual([['Shared orders DB']])
  })
})

describe('cycles and namesakes (residual from the PR review)', () => {
  it('a block of the same name elsewhere does not inherit the cycle: the ring is matched by identity', () => {
    const twin = { ...node('twin', 'service'), name: 'Orders API' }
    const elsewhere = { ...stored('far', 'Far away', [twin]), model: model([twin]) }

    const result = impactOf([...system(), elsewhere], 'far', 'twin')

    expect(result.cycles).toEqual([])
  })
})
