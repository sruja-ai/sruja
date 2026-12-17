import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { model, node } from '../testing/fixtures.ts'

/*
 * The Library's row menu can duplicate a diagram that is not open. The copy is opened, the way
 * duplicating the open one has always opened it.
 */

beforeEach(() => {
  vi.stubGlobal('localStorage', mapStorage())
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
})

describe('duplicating a diagram that is not open', () => {
  it('opens the copy, as duplicating the open one does', async () => {
    // The diagrams live in the browser's storage; the copy is made from what is kept there.
    saveSaved(
      {
        version: 3,
        open: 'd2',
        prefs: {},
        systems: {},
        diagrams: [
          { id: 'd1', name: 'Orders system', savedAt: at(1), viewport: DEFAULT_VIEWPORT, model: model([node('a', 'service')]), systemId: '', parent: null },
          { id: 'd2', name: 'Orders API', savedAt: at(2), viewport: DEFAULT_VIEWPORT, model: model([node('b', 'queue')]), systemId: '', parent: null },
        ],
      },
      localStorage as unknown as Parameters<typeof saveSaved>[1],
    )
    useDiagram.setState({ model: model([node('b', 'queue')]) })
    useDiagrams.setState({
      id: 'd2',
      name: 'Orders API',
      listing: [
        { id: 'd1', name: 'Orders system', savedAt: at(1) },
        { id: 'd2', name: 'Orders API', savedAt: at(2) },
      ],
    })

    await useDiagrams.getState().duplicate('d1')

    const listing = useDiagrams.getState().listing
    expect(listing.some((one) => one.id !== 'd1' && one.name.startsWith('Orders system'))).toBe(true)
    expect(listing.length).toBe(3)
  })

  it('duplicates the open one when no diagram is named, as before', async () => {
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useDiagrams.setState({
      id: 'd1',
      name: 'Orders system',
      listing: [{ id: 'd1', name: 'Orders system', savedAt: at(1) }],
    })

    await useDiagrams.getState().duplicate()

    expect(useDiagrams.getState().listing.length).toBe(2)
  })
})

/** The page's storage as this test keeps it: a map in place of what the browser holds. */
function mapStorage() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}

/** The day a listing row carries, ascending by the number given. */
function at(day: number): number {
  return Date.UTC(2026, 11, day, 12, 0, 0)
}
