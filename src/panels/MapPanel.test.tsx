import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MapPanel } from './MapPanel.tsx'
import { createDiagramsState, diagramsKept, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { loadSaved, saveSaved, DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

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
  useUi.setState({ paletteTab: 'map' })
})

describe('the Map tab', () => {
  it('draws the system as a tree, with the level and the questions of each diagram', async () => {
    const saved: Saved = {
      version: 3,
      systems: { s: systemRecord('s', 'Orders platform', 'top') },
      open: 'top',
      prefs: {},
      diagrams: [
        {
          id: 'top',
          name: 'Orders platform',
          model: { ...model([{ ...node('a', 'service'), opens: 'leaf' }]), level: 'system-context' },
          viewport: DEFAULT_VIEWPORT,
          savedAt: 1,
          systemId: 's',
          parent: null,
        },
        {
          id: 'leaf',
          name: 'Orders API',
          model: { ...model([node('db1', 'database')]), level: 'components' },
          viewport: DEFAULT_VIEWPORT,
          savedAt: 2,
          systemId: 's',
          parent: { diagramId: 'top', blockId: 'a' },
        },
        { id: 'other', name: 'Loose', model: model([node('x', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 3, systemId: '', parent: null },
      ],
    }
    saveSaved(saved, storage)
    await useDiagrams.getState().adopt({ id: 'top', name: 'Orders platform', viewport: null, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
    await useDiagram.getState().open(saved.diagrams[0]!.model)
    expect(diagramsKept().map((d) => d.id)).toEqual(['top', 'leaf', 'other'])
    expect(useDiagrams.getState().id).toBe('top')

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="top" />)

    expect(html).toContain('Orders platform')
    expect(html).toContain('Orders API')
    expect(html).toContain('System context')
    // A diagram that hangs in no system stands as one of its own, named after it.
    expect(html).toContain('Loose (1)')
    expect(html).not.toContain('Not linked')
    // The leaf asks about its database, so it carries a count.
    expect(html).toMatch(/map-tree__questions">\d+</)
    expect(loadSaved(storage).saved?.diagrams.map((d) => d.id)).toEqual(['top', 'leaf', 'other'])
  })

  it('says to open a diagram when nothing is on show', () => {
    useDiagrams.setState({ id: '', name: 'Untitled diagram', listing: [], trail: [] })
    const html = renderToStaticMarkup(<MapPanel />)

    expect(html).toContain('Open a diagram')
  })

  it('offers owner filter chips when blocks carry About owner metadata', () => {
    const diagrams = [
      {
        id: 'top',
        name: 'Platform',
        model: { ...model([{ ...node('a', 'service'), opens: 'leaf', about: { owner: 'Payments team' } }]), level: 'system-context' as const },
        viewport: DEFAULT_VIEWPORT,
        savedAt: 1,
        systemId: '',
        parent: null,
      },
      {
        id: 'leaf',
        name: 'Checkout',
        model: { ...model([{ ...node('b', 'service'), about: { owner: 'Checkout team' } }]), level: 'containers' as const },
        viewport: DEFAULT_VIEWPORT,
        savedAt: 2,
        systemId: '',
        parent: null,
      },
    ]
    const html = renderToStaticMarkup(<MapPanel diagrams={diagrams} focus="top" />)
    expect(html).toMatch(/role="group"[^>]*aria-label="Filter map by owner"/)
    expect(html).not.toContain('<' + 'select')
    expect(html).toMatch(/aria-pressed="true"[^>]*>All</)
    expect(html.indexOf('>All<')).toBeLessThan(html.indexOf('>Checkout team<'))
    expect(html.indexOf('>Checkout team<')).toBeLessThan(html.indexOf('>Payments team<'))
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2)
  })

  it('shows no owner chips when no block has an owner', () => {
    const diagrams = [
      {
        id: 'top',
        name: 'Platform',
        model: { ...model([node('a', 'service')]), level: 'system-context' as const },
        viewport: DEFAULT_VIEWPORT,
        savedAt: 1,
        systemId: '',
        parent: null,
      },
    ]
    expect(renderToStaticMarkup(<MapPanel diagrams={diagrams} focus="top" />)).not.toContain('Filter map by owner')
  })

  it('marks diagrams not checked for 90 days in amber', () => {
    const diagrams = [
      {
        id: 'top',
        name: 'Stale service',
        model: { ...model([node('a', 'service')]), checked: { by: 'Asha', at: '2020-01-01' } },
        viewport: DEFAULT_VIEWPORT,
        savedAt: 1,
        systemId: '',
        parent: null,
      },
    ]
    const html = renderToStaticMarkup(<MapPanel diagrams={diagrams} focus="top" />)
    expect(html).toContain('is-stale')
    expect(html).toContain('90d+')
  })
})

describe('the systems in the map', () => {
  it('names each system and how many diagrams it holds, the one visited last first, with its rows beneath', async () => {
    const sysA = systemRecord('sys-a', 'Payments platform', 'a-top')
    const sysB = systemRecord('sys-b', 'Chat system', 'b-top')
    const aTop = stored('a-top', 'Payments platform', [node('pa', 'service')], { systemId: 'sys-a' })
    const aIn = stored('a-in', 'Payments, inside', [node('pdb', 'database')], { systemId: 'sys-a', parent: { diagramId: 'a-top', blockId: 'pa' } })
    const bTop = stored('b-top', 'Chat system', [node('cb', 'service')], { systemId: 'sys-b' })
    const saved = savedWith([bTop, aTop, aIn], { systems: { 'sys-a': sysA, 'sys-b': sysB }, open: 'a-top', lastOpenedSystemId: 'sys-a' })
    saveSaved(saved, storage)
    await useDiagrams.getState().adopt({ id: 'a-top', name: 'Payments platform', viewport: null, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
    await useDiagram.getState().open(saved.diagrams[1]!.model)

    console.log('CUR', useDiagrams.getState().id, 'listing', useDiagrams.getState().listing.length)
    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="a-top" />)

    // The system visited last leads, and each heading says how many diagrams the system holds.
    const atA = html.indexOf('Payments platform (2')
    const atB = html.indexOf('Chat system (1')
    expect(atA).toBeGreaterThan(-1)
    expect(atB).toBeGreaterThan(-1)
    expect(atA).toBeLessThan(atB)
    // The rows of each system follow their heading, and the diagram on show is the one picked.
    expect(html.indexOf('Payments, inside')).toBeGreaterThan(atA)
    // The diagram on show is the one picked, and the Payments root asks the questions of the system.
    expect(html).toContain('aria-selected="true"')
    expect(html.indexOf('aria-selected="true"')).toBeLessThan(html.indexOf('Chat system (1'))
    expect(html).toContain('map-tree__questions')
  })
})
