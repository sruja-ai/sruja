import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { MapPanel } from '../panels/MapPanel.tsx'
import { createDiagramsState, useDiagramStorage, useDiagrams } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { listsBundledPacks } from './packsReady.ts'
import { useUi } from './ui.ts'
import { summariesOf } from '../io/diagrams.ts'
import { saveSaved } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { Saved, StorageLike } from '../io/storage.ts'

/*
 * The bundled packs arrive only when a diagram lists one, and a count taken before they arrived is
 * a count of less (the PR #135 review caught the drill-in markers keeping theirs). Every surface
 * that says a count shares one signal for "the packs are all here", and says its numbers again
 * when it flips — the map row and the review row of one diagram never disagree.
 */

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
  useUi.setState({ paletteTab: 'map', mapFolded: {} })
})

/** Puts a save in the browser's storage, the way the page would have read it. */
const seed = (saved: Saved) => saveSaved(saved, storage)

/** The number the map row of the diagram named says, read off its markup. */
const countIn = (html: string, id: string): number => {
  const at = html.indexOf(`data-id="${id}"`)
  if (at === -1) return -1
  const next = html.indexOf('data-id="', at + 1)
  const row = html.slice(html.lastIndexOf('<li', at), next === -1 ? html.length : html.lastIndexOf('<li', next))
  return Number((/map-tree__questions"[^>]*>(\d+)</.exec(row) ?? ['0', '-1'])[1])
}

describe('listsBundledPacks', () => {
  it('says no while nothing is kept, or while every kept diagram runs on core alone', () => {
    expect(listsBundledPacks([])).toBe(false)
    expect(listsBundledPacks([stored('h-root', 'Health overview', [node('b1', 'service')])])).toBe(false)
  })

  it('says yes when one kept diagram lists a pack besides core', () => {
    const child = stored('h-in', 'Records, inside', [], {
      model: {
        ...model([node('pdb', 'database', { dataClass: 'personal' })]),
        packs: [
          { id: core.id, version: core.version },
          { id: healthcare.id, version: healthcare.version },
        ],
      },
    })

    expect(listsBundledPacks([stored('h-root', 'Health overview', [node('b1', 'service')]), child])).toBe(true)
  })
})

describe('the counts after the packs arrive', () => {
  // That a drawn page says the new number is read here; that a page kept open says it too cannot be
  // drawn once — a component that stays mounted keeps its memo — so the wiring of the surfaces is
  // read from the source, as the canvas's other chrome is.
  it('wires every counting surface to the one signal for the packs being here', () => {
    const marker = Object.values(import.meta.glob<string>('../canvas/nodes/OpensMarker.tsx', { eager: true, query: '?raw', import: 'default' }))[0]
    const map = Object.values(import.meta.glob<string>('../panels/MapPanel.tsx', { eager: true, query: '?raw', import: 'default' }))[0]
    const rail = Object.values(import.meta.glob<string>('../panels/MapRail.tsx', { eager: true, query: '?raw', import: 'default' }))[0]
    const switcher = Object.values(import.meta.glob<string>('../panels/SystemSwitcher.tsx', { eager: true, query: '?raw', import: 'default' }))[0]

    // The marker's count is worked out once per marker: the packs being there is part of its once.
    expect(marker).toMatch(/usePacksReady\(\)/)
    expect(marker).toMatch(/\[child, packsReady\]/)
    // What the marker's tooltip says of what lies beneath is the same kind of once.
    expect(marker).toMatch(/const packsReady = usePacksReady\(\)[\s\S]{0,600}\[opens, standIn, kept, packsReady\]/)
    // The map's tree and the rail and the switcher say their counts again on the same signal.
    expect(map).toMatch(/usePacksReady\(\)/)
    expect(rail).toMatch(/usePacksReady\(\)/)
    expect(switcher).toMatch(/usePacksReady\(\)/)
    // And the review rides the same signal, not one of its own.
    expect(Object.values(import.meta.glob<string>('./systemReview.ts', { eager: true, query: '?raw', import: 'default' }))[0]).toMatch(/usePacksReady\(\)/)
  })

  it('says a count asked afresh with what the arrived pack asks', async () => {
    const sys = systemRecord('sys-h', 'Health', 'h-root')
    const root = stored('h-root', 'Health overview', [node('b1', 'service')], { systemId: 'sys-h' })
    const child = stored('h-in', 'Records, inside', [], {
      systemId: 'sys-h',
      parent: { diagramId: 'h-root', blockId: 'b1' },
      model: {
        ...model([node('pdb', 'database', { dataClass: 'personal' })]),
        packs: [
          { id: core.id, version: core.version },
          { id: healthcare.id, version: healthcare.version },
        ],
      },
    })
    const saved = savedWith([root, child], { open: 'h-root', systems: { 'sys-h': sys } })
    seed(saved)
    useDiagramStorage(storage)
    useDiagrams.setState({ listing: summariesOf(saved), id: 'h-root', name: 'Health overview' })
    await useDiagram.getState().open(root.model)

    const before = countIn(renderToStaticMarkup(<MapPanel />), 'h-in')
    expect(before).toBeGreaterThan(0)

    await packRegistry.whenLoaded()

    const after = countIn(renderToStaticMarkup(<MapPanel />), 'h-in')
    expect(after).toBeGreaterThan(before)
  })
})