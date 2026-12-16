import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MapPanel } from './MapPanel.tsx'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

// The folds a row stands by are read from the ui store as the page draws it, so the stores are read
// as they now stand and not as they were made (testing/drawnOnce.ts), the way the rail's test does.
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

/** The markup of one row: its whole li, so the attributes before its data-id are read with it. */
const rowHtml = (html: string, id: string): string => {
  const at = html.indexOf(`data-id="${id}"`)
  if (at === -1) return ''
  const start = html.lastIndexOf('<li', at)
  const next = html.indexOf('data-id="', at + 1)
  const end = next === -1 ? html.length : html.lastIndexOf('<li', next)
  return html.slice(start, end === -1 ? html.length : end)
}

describe('the folds a row stands by', () => {
  it('folds the diagram on show itself: the row stays, its children go, and the fold is the kept one', () => {
    const top = stored('shut-top', 'Orders platform', [{ ...node('api', 'service'), name: 'Payment API' }], { systemId: 'shut-s' })
    const inOne = stored('shut-in', 'Payment, inside', [node('db', 'database')], { systemId: 'shut-s', parent: { diagramId: 'shut-top', blockId: 'api' } })
    const saved = savedWith([top, inOne], { systems: { 'shut-s': systemRecord('shut-s', 'Orders platform', 'shut-top') }, open: 'shut-top' })
    seed(saved)
    useUi.setState({ mapFolded: { 'shut-s': ['shut-top'] } })

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="shut-top" />)

    // The row on show is the person's own to fold: it stays, still chosen, its children hidden
    // beneath it, and the chevron is the plain working one — the fold it writes is the kept one.
    const row = rowHtml(html, 'shut-top')
    expect(row).toContain('aria-expanded="false"')
    expect(row).toContain('aria-selected="true"')
    expect(html).not.toContain('data-id="shut-in"')
    expect(row).not.toContain('disabled')
    expect(row).not.toContain('aria-disabled')

    // The fold is in the kept folds, so a drawing made of the same save stands folded too.
    const again = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="shut-top" />)
    expect(again).not.toContain('data-id="shut-in"')
    expect(rowHtml(again, 'shut-top')).toContain('aria-expanded="false"')
  })

  it('disables the chevron of a row the filter holds open over its own fold, saying why', () => {
    const top = stored('held-top', 'Orders platform', [{ ...node('hdb', 'service'), name: 'Ledger db' }], { systemId: 'held-s' })
    const inLedger = stored('held-ledger', 'Ledger, inside', [{ ...node('hgate', 'service'), name: 'Gate' }], { systemId: 'held-s', parent: { diagramId: 'held-top', blockId: 'hdb' } })
    const deep = stored('held-deep', 'Gateway inside', [node('hrule', 'service')], { systemId: 'held-s', parent: { diagramId: 'held-ledger', blockId: 'hgate' } })
    const saved = savedWith([top, inLedger, deep], { systems: { 'held-s': systemRecord('held-s', 'Orders platform', 'held-top') }, open: 'held-top' })
    seed(saved)
    useUi.setState({ mapFolded: { 'held-s': ['held-ledger'] } })

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="held-top" filter="gateway" />)

    // The filter keeps the row's child on the page, so the row stands open as shown: the chevron
    // says the fold comes back when the filter clears, and a press there writes nothing. The root,
    // whose fold is not held by anything, keeps the plain working chevron.
    const held = rowHtml(html, 'held-ledger')
    expect(held).toContain('aria-expanded="true"')
    expect(held).toContain('disabled')
    expect(held).toContain('aria-disabled="true"')
    expect(held).toContain('Held open by the filter — it folds when the filter clears')
    const root = rowHtml(html, 'held-top')
    expect(root).toContain('aria-expanded="true"')
    expect(root).not.toContain('disabled')
    expect(root).not.toContain('aria-disabled')
  })
})
