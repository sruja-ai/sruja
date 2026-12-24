import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSaved, DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { DossierSheet } from './DossierSheet.tsx'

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
  useUi.setState({ toasts: [], dossier: true })
})

/** One diagram kept, a zone with an owner and a service that inherits it, carrying a safe and an unsafe link. */
const savedSystem = (over: Partial<Model> = {}): Saved => ({
  version: 3,
  systems: {},
  open: 'top',
  prefs: {},
  diagrams: [
    {
      id: 'top',
      name: 'Payments overview',
      model: {
        ...model([
          { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' }, about: { owner: 'Data team' } },
          {
            ...node('svc1', 'service'),
            name: 'Orders API',
            parent: 'zone1',
            about: { runbook: 'https://wiki.example.com/orders', dashboard: 'javascript:alert(1)' },
          },
        ]),
        ...over,
      },
      viewport: DEFAULT_VIEWPORT,
      savedAt: 1,
      systemId: '',
      parent: null,
    },
  ],
})

const world = (over: Partial<Model> = {}) => {
  saveSaved(savedSystem(over), storage)
  useDiagrams.setState(createDiagramsState(), true)
  const diagrams = savedSystem(over).diagrams
  useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: diagrams.map((diagram) => ({ id: diagram.id, name: diagram.name, savedAt: 1 })) })
  useDiagram.setState({ model: diagrams[0]!.model })
}

describe('the system dossier sheet (roadmap #164)', () => {
  it('lists the system with resolved owners, safe links and the way out as Markdown', () => {
    world()

    const said = renderToStaticMarkup(<DossierSheet />)

    expect(said).toContain('Payments overview')
    expect(said).toContain('Orders API')
    expect(said).toContain('Data team')
    expect(said).toContain('Raw zone')
    expect(said).toContain('href="https://wiki.example.com/orders"')
    // A link that does not open safely is not offered.
    expect(said).not.toContain('javascript:')
    expect(said).toContain('Copy as Markdown')
    expect(said).toContain('Download .md')
  })

  it('says who is responsible for each aspect of a diagram', () => {
    world({ responsibilities: [{ aspect: 'security', responsible: '<b>Asha</b>' }, { aspect: 'security', responsible: 'Ravi' }] })
    const said = renderToStaticMarkup(<DossierSheet />)
    expect(said).toContain('<li>Responsible for security: &lt;b&gt;Asha&lt;/b&gt;</li><li>Responsible for security: Ravi</li>')
  })

  it('shows the unsaved words of the open diagram, not only the last save', () => {
    world()
    useDiagram.setState({
      model: {
        ...useDiagram.getState().model,
        nodes: [...useDiagram.getState().model.nodes, { ...node('svc2', 'service'), name: 'Fresh service' }],
      },
    })

    const said = renderToStaticMarkup(<DossierSheet />)

    expect(said).toContain('Fresh service')
  })

  it('calls each block by its type’s label, and never its key', () => {
    world()

    const said = renderToStaticMarkup(<DossierSheet />)

    expect(said).toContain(' · <span class="dossier__block-type">Service<')
    expect(said).not.toContain('dossier__block-type">service<')
  })

  it('says nothing to read yet when nothing is kept', () => {
    const said = renderToStaticMarkup(<DossierSheet />)

    expect(said).toContain('dossier__empty')
  })
})

describe('the level of a diagram in the dossier sheet (whole-PR review note)', () => {
  it('is said in the words a person reads, as the Markdown says it', () => {
    const [source] = Object.values(import.meta.glob<string>('./DossierSheet.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(source).toContain('LEVEL_LABEL')
    expect(source).not.toMatch(/\{diagram\.level\}/)
  })
})
