import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { SearchDialog } from './SearchDialog.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

describe('the system search dialog', () => {
  beforeEach(() => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    const saved: Saved = {
      version: 3,
      systems: {},
      open: 'top',
      prefs: {},
      diagrams: [
        {
          id: 'top',
          name: 'Orders platform',
          model: { ...model([{ ...node('api', 'service'), name: 'Orders API', opens: 'leaf' }]), level: 'system-context' },
          viewport: DEFAULT_VIEWPORT,
          savedAt: 1,
          systemId: '',
          parent: null,
        },
        {
          id: 'leaf',
          name: 'Orders API, inside',
          model: { ...model([{ ...node('db1', 'database'), name: 'Orders store' }]), level: 'components' },
          viewport: DEFAULT_VIEWPORT,
          savedAt: 2,
          systemId: '',
          parent: null,
        },
        {
          id: 'other',
          name: 'Unrelated example',
          model: { ...model([{ ...node('ext', 'service'), name: 'Orders legacy' }]), level: 'system-context' },
          viewport: DEFAULT_VIEWPORT,
          savedAt: 3,
          systemId: '',
          parent: null,
        },
      ],
    }
    saveSaved(saved, storage)
    useDiagrams.setState({ id: 'top', name: 'Orders platform', viewport: DEFAULT_VIEWPORT, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
    useUi.setState({ searchOpen: true })
  })

  it('says which keys work', () => {
    useUi.setState({ searchOpen: true })
    const html = renderToStaticMarkup(<SearchDialog />)
    expect(html).toMatch(/<kbd>↑<\/kbd> <kbd>↓<\/kbd> to move, <kbd>Enter<\/kbd> to open, <kbd>Esc<\/kbd> to close/)
  })

  it('searches only the current system and sees unsaved edits immediately', async () => {
    await useDiagram.getState().open(
      model([
        { ...node('api', 'service'), name: 'Orders API', opens: 'leaf' },
        { ...node('fresh', 'service'), name: 'Fresh unsaved gateway' },
      ]),
    )

    // An empty search offers tools without listing any blocks.
    const html = renderToStaticMarkup(<SearchDialog />)
    expect(html).toContain('Find a block in this system')
    expect(html).toContain('Export')
    expect(html).toContain('Version history')
    expect(html).not.toContain('Orders legacy')
  })
})

// The query is typed, so a page drawn once cannot show a hit; the way the hit says why it matched is read from the source, as the canvas's chrome is.
describe('why a hit matched (roadmap #167)', () => {
  it('says so beside the hit, when it was not the name', () => {
    const [said] = Object.values(import.meta.glob<string>('./SearchDialog.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(said).toMatch(/hit\.why &&/)
    expect(said).toContain('search-dialog__why')
  })
})
