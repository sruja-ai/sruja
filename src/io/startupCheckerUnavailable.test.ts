import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { CheckerUnavailableError } from '../model/validate.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { storedDiagram } from './diagrams.ts'
import { restore } from './startup.ts'
import { PREVIOUS_KEY, STORAGE_KEY, UNREADABLE_KEY, serializeSaved } from './storage.ts'
import type { StorageLike } from './storage.ts'

// The browser asks for this file only when the first diagram is checked. Here the request never succeeds.
vi.mock('../model/schema.ts', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})

const entries = new Map<string, string>()
const storage: StorageLike = {
  getItem: (key) => entries.get(key) ?? null,
  setItem: (key, value) => void entries.set(key, value),
  removeItem: (key) => void entries.delete(key),
}

const diagram = (id: string, blocks: number) =>
  storedDiagram(model(Array.from({ length: blocks }, (_, index) => node(`${id}-${index}`, 'service'))), null, { id, name: id }, 1)

beforeEach(() => {
  entries.clear()
  useUi.setState({ toasts: [] })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(storage)
})

describe('restore when the file that checks diagrams cannot be loaded', () => {
  it('rejects and leaves everything saved exactly as it was', async () => {
    storage.setItem(STORAGE_KEY, serializeSaved({ version: 3, open: 'beta', prefs: {}, diagrams: [diagram('alpha', 1), diagram('beta', 2)], systems: {} }))
    storage.setItem(PREVIOUS_KEY, 'an earlier save')
    const before = new Map(entries)

    await expect(restore(storage)).rejects.toBeInstanceOf(CheckerUnavailableError)

    expect(entries).toEqual(before)
    expect(useUi.getState().toasts).toEqual([])
  })

  it('leaves a legacy save and its backup keys unchanged across repeated starts', async () => {
    const raw = JSON.stringify({ version: 2, open: 'alpha', prefs: {}, diagrams: [diagram('alpha', 1), diagram('beta', 1)] })
    storage.setItem('architecture-review-companion', raw)
    const before = new Map(entries)

    for (let retry = 0; retry < 2; retry += 1) {
      await expect(restore(storage)).rejects.toBeInstanceOf(CheckerUnavailableError)
      expect(entries).toEqual(before)
    }
  })

  it('leaves the unreadable primary and both protected copies unchanged when the checker is unavailable', async () => {
    storage.setItem(STORAGE_KEY, '{"version":3,"diagrams":[')
    storage.setItem(PREVIOUS_KEY, serializeSaved({ version: 3, open: 'previous', prefs: {}, diagrams: [diagram('previous', 1)], systems: {} }))
    storage.setItem(UNREADABLE_KEY, serializeSaved({ version: 3, open: 'stash', prefs: {}, diagrams: [diagram('stash', 1)], systems: {} }))
    const before = new Map(entries)

    await expect(restore(storage)).rejects.toBeInstanceOf(CheckerUnavailableError)

    expect(entries).toEqual(before)
    expect(useUi.getState().toasts).toEqual([])
  })

  it('starts as usual when nothing is saved, since there is nothing to check', async () => {
    await expect(restore(storage)).resolves.toMatchObject({ name: 'Untitled system overview' })
  })

  it('leaves the earlier save in place when only that one holds blocks', async () => {
    const earlier = serializeSaved({ version: 3, open: 'alpha', prefs: {}, diagrams: [diagram('alpha', 1)], systems: {} })
    storage.setItem(STORAGE_KEY, serializeSaved({ version: 3, open: 'empty', prefs: {}, diagrams: [storedDiagram(emptyModel(), null, { id: 'empty', name: 'empty' }, 1)], systems: {} }))
    storage.setItem(PREVIOUS_KEY, earlier)

    await expect(restore(storage)).rejects.toBeInstanceOf(CheckerUnavailableError)

    expect(storage.getItem(PREVIOUS_KEY)).toBe(earlier)
  })
})
