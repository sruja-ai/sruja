import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { BACKUP_PREFIX, MIGRATED_FLAG, STORAGE_KEY, serializeSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { useOpenSystem } from './useOpenSystem.ts'

function memoryStorage(): StorageLike {
  const bytes = new Map<string, string>()
  return {
    getItem: (key) => bytes.get(key) ?? null,
    setItem: (key, value) => void bytes.set(key, value),
    removeItem: (key) => void bytes.delete(key),
    keys: () => [...bytes.keys()],
  }
}

function Probe({ onValue }: { onValue: (name: string | undefined) => void }) {
  onValue(useOpenSystem()?.name)
  return null
}

describe('useOpenSystem', () => {
  let storage: StorageLike

  beforeEach(() => {
    storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not read storage or trigger a legacy migration backup before a diagram is open', () => {
    const root = stored('a-root', 'A overview', [])
    const legacy = JSON.stringify({ ...savedWith([root]), version: 2 })
    storage.setItem(STORAGE_KEY, legacy)
    const setItem = vi.spyOn(storage, 'setItem')

    let seen: string | undefined = 'unset'
    renderToStaticMarkup(<Probe onValue={(name) => { seen = name }} />)

    expect(seen).toBeUndefined()
    expect(setItem).not.toHaveBeenCalled()
    expect(storage.keys!().filter((key) => key.startsWith(BACKUP_PREFIX))).toEqual([])
    expect(storage.getItem(MIGRATED_FLAG)).toBeNull()
  })

  it('returns the open diagram system once adopted', () => {
    const root = stored('a-root', 'A overview', [], { systemId: 'sys-a' })
    storage.setItem(STORAGE_KEY, serializeSaved(savedWith([root], {
      open: 'a-root',
      systems: { 'sys-a': systemRecord('sys-a', 'Alpha', 'a-root') },
    })))
    useDiagrams.setState({ id: 'a-root', name: 'A overview', listing: [{ id: 'a-root', name: 'A overview', savedAt: 1 }] })

    let seen: string | undefined
    renderToStaticMarkup(<Probe onValue={(name) => { seen = name }} />)

    expect(seen).toBe('Alpha')
  })
})
