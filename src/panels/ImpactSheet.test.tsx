import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSaved, DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { ImpactSheet } from './ImpactSheet.tsx'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

let storage: StorageLike

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ toasts: [] })
})

/** One diagram: a storefront calling an API, which writes with a worker to a shared store; an unrelated reader beside them. */
const savedSystem = (): Saved => {
  const nodes = [
    { ...node('client', 'client'), name: 'Storefront', about: { owner: 'Web team' } },
    { ...node('orders', 'service'), name: 'Orders API', about: { owner: 'Checkout team' } },
    { ...node('worker', 'job'), name: 'Fulfilment worker' },
    { ...node('queue', 'queue'), name: 'Order events' },
    { ...node('db', 'database'), name: 'Shared orders DB' },
    { ...node('audit', 'service'), name: 'Audit log' },
  ]
  const edges = [
    edge('client', 'orders', { interaction: 'call', call: 'sync' }),
    edge('orders', 'queue', { interaction: 'sends' }),
    edge('queue', 'worker', { interaction: 'takes' }),
    edge('worker', 'db', { interaction: 'writes' }),
    edge('orders', 'db', { interaction: 'read-write' }),
    edge('audit', 'db', { interaction: 'reads' }),
  ]
  return {
    version: 3,
    systems: {},
    open: 'main',
    prefs: {},
    diagrams: [
      { id: 'main', name: 'Orders system', model: model(nodes, edges), viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: '', parent: null },
    ],
  }
}

const world = () => {
  saveSaved(savedSystem(), storage)
  useDiagrams.setState(createDiagramsState(), true)
  const diagrams = savedSystem().diagrams
  useDiagrams.getState().adopt({ id: 'main', name: 'Orders system', viewport: null, listing: diagrams.map((diagram) => ({ id: diagram.id, name: diagram.name, savedAt: 1 })) })
  useDiagram.setState({ model: diagrams[0]!.model })
}

describe('the impact sheet (roadmap #170)', () => {
  it('says who a change could affect, with the path and how it reaches, and the teams beneath', () => {
    world()
    useDiagram.setState({ model: savedSystem().diagrams[0]!.model })
    useUi.setState({ impact: { diagramId: 'main', blockId: 'db' } })

    const said = renderToStaticMarkup(<ImpactSheet />)

    expect(said).toContain('Shared orders DB')
    expect(said).toContain('Orders API')
    expect(said).toContain('Storefront')
    expect(said).toContain('Fulfilment worker')
    // A synchronous call is told apart from queued work.
    expect(said).toContain('waits for an answer')
    expect(said).toContain('writes to')
    // The teams of the affected blocks are resolved, inherited ones included.
    expect(said).toContain('Checkout team')
    expect(said).toContain('Web team')
  })

  it('shows the other direction: what the block leans on', () => {
    world()
    useUi.setState({ impact: { diagramId: 'main', blockId: 'db' } })

    const said = renderToStaticMarkup(<ImpactSheet />)

    expect(said).toContain('what it leans on')
  })

  it('names the journeys the block takes part in, with what they say there', () => {
    world()
    const drawn = savedSystem().diagrams[0]!.model
    const steps = [{ id: 's1', type: 'process' as const, caption: 'The order is kept.', nodes: ['db'] }]
    useDiagram.setState({ model: { ...drawn, flows: [{ id: 'flow1', name: 'Someone orders', steps }] } })
    useUi.setState({ impact: { diagramId: 'main', blockId: 'db' } })

    const said = renderToStaticMarkup(<ImpactSheet />)

    expect(said).toContain('Journeys that use it (1)')
    expect(said).toContain('Someone orders')
    expect(said).toContain('The order is kept.')
  })

  it('says when nothing in the drawing depends on the block', () => {
    world()
    useUi.setState({ impact: { diagramId: 'main', blockId: 'audit' } })

    const said = renderToStaticMarkup(<ImpactSheet />)

    expect(said).toContain('Nothing in this drawing')
  })
})
