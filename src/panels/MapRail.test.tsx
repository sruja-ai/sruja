import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MapRail } from './MapRail.tsx'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

// The rail is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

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

/** One way down, three levels deep: the root asks two questions of its own, the middle one asks two, the corner inside asks nothing. */
const seeded = (): Saved => {
  const top = stored('rail-top', 'Orders platform', [node('r1', 'service'), node('r2', 'database')], { systemId: 'rail-s' })
  const mid = stored('rail-mid', 'Payment, inside', [node('m1', 'database')], { systemId: 'rail-s', parent: { diagramId: 'rail-top', blockId: 'r1' } })
  const deep = stored('rail-deep', 'Deep corner', [], { systemId: 'rail-s', parent: { diagramId: 'rail-mid', blockId: 'm1' } })
  return savedWith([top, mid, deep], { systems: { 'rail-s': systemRecord('rail-s', 'Orders platform', 'rail-top') }, open: 'rail-top' })
}

/** The markup of one step of the way: its whole button, so its title and label are read with it. */
const stepHtml = (html: string, id: string): string => {
  const at = html.indexOf(`data-id="${id}"`)
  if (at === -1) return ''
  const start = html.lastIndexOf('<button', at)
  const end = html.indexOf('</button>', at)
  return end === -1 ? html.slice(start) : html.slice(start, end + '</button>'.length)
}

describe('the collapsed rail', () => {
  it('shows the way down as one button per diagram, root first and the diagram on show last, each named with its open questions', async () => {
    seed(seeded())
    await useDiagrams.getState().open('rail-deep')

    const html = renderToStaticMarkup(<MapRail onExpand={() => {}} />)

    // Three levels deep: three steps, no more.
    expect(html.match(/class="map-rail__step"/g) ?? []).toHaveLength(3)
    const top = stepHtml(html, 'rail-top')
    const mid = stepHtml(html, 'rail-mid')
    const deep = stepHtml(html, 'rail-deep')
    // Root first, the diagram on show last.
    expect(html.indexOf(top)).toBeLessThan(html.indexOf(mid))
    expect(html.indexOf(mid)).toBeLessThan(html.indexOf(deep))
    // Every step is named, with its open questions counted the way the switcher's menu counts them; a quiet diagram is named alone.
    expect(top).toContain('title="Orders platform · 2 open questions"')
    expect(top).toContain('aria-label="Orders platform · 2 open questions"')
    expect(mid).toContain('title="Payment, inside · 2 open questions"')
    expect(mid).toContain('aria-label="Payment, inside · 2 open questions"')
    expect(deep).toContain('title="Deep corner"')
    expect(deep).toContain('aria-label="Deep corner"')
    // Only the diagram on show is the page here.
    expect(deep).toContain('aria-current="page"')
    expect(html.match(/aria-current="page"/g) ?? []).toHaveLength(1)
    // Each step is told apart by the first letter of its name.
    expect(top).toContain('>O</button>')
    expect(mid).toContain('>P</button>')
    expect(deep).toContain('>D</button>')
    // The way back to the whole map stands beneath the steps.
    expect(html).toContain('aria-label="Show the map"')
  })

  it('is a plain column: no tree, no hints, no categories', async () => {
    seed(seeded())
    await useDiagrams.getState().open('rail-deep')

    const html = renderToStaticMarkup(<MapRail onExpand={() => {}} />)

    expect(html).toContain('class="map-rail"')
    expect(html).toContain('aria-label="System map"')
    expect(html).not.toContain('role="tree"')
    expect(html).not.toContain('panel-hint')
    expect(html).not.toContain('palette__category')
  })
})
