import { describe, expect, it } from 'vitest'
import type { StorageLike } from '../storage.ts'
import { refusePageStorage } from '../../testing/pageStorage.ts'
import { FILES_KEY, fileOf, forgetFile, noteFile } from './links.ts'
import type { FileRef } from './types.ts'

function fakeStorage(): StorageLike & { entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const localRef: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '1700000000000' }
const driveRef: FileRef = { provider: 'drive', id: 'drive-42', name: 'payments.json', version: '3' }

describe('the files diagrams came from', () => {
  it('remembers a file ref and replaces it on a second noteFile', () => {
    const storage = fakeStorage()

    expect(noteFile('d1', localRef, storage)).toBe(true)
    expect(fileOf('d1', storage)).toEqual(localRef)

    const updated: FileRef = { ...localRef, version: '1700000005000' }
    expect(noteFile('d1', updated, storage)).toBe(true)
    expect(fileOf('d1', storage)).toEqual(updated)
  })

  it('removes only that diagram when forgetting a file', () => {
    const storage = fakeStorage()
    noteFile('d1', localRef, storage)
    noteFile('d2', driveRef, storage)

    forgetFile('d1', storage)

    expect(fileOf('d1', storage)).toBeNull()
    expect(fileOf('d2', storage)).toEqual(driveRef)
  })

  it('accepts a ref whose version is null', () => {
    const storage = fakeStorage()
    const unversioned: FileRef = { provider: 'drive', id: 'drive-9', name: 'draft.json', version: null }

    expect(noteFile('d1', unversioned, storage)).toBe(true)
    expect(fileOf('d1', storage)).toEqual(unversioned)
  })

  it('returns null without throwing for corrupt JSON or incomplete entries', () => {
    const cases: [string, FileRef | null][] = [
      ['not json {', null],
      ['[]', null],
      [JSON.stringify({ d1: { id: 'f1', name: 'a.json', version: null } }), null],
      [JSON.stringify({ d1: { provider: 'local', name: 'a.json', version: null } }), null],
      [JSON.stringify({ d1: { provider: 'local', id: 'f1', version: null } }), null],
      [JSON.stringify({ d1: { provider: 'local', id: 'f1', name: 'a.json', version: 123 } }), null],
      [JSON.stringify({ d1: localRef, d2: 'broken' }), localRef],
    ]

    for (const [text, expected] of cases) {
      const storage = fakeStorage()
      storage.setItem(FILES_KEY, text)

      expect(() => fileOf('d1', storage)).not.toThrow()
      expect(fileOf('d1', storage), text).toEqual(expected)
    }
  })

  it('reads an entry with an unknown provider as null', () => {
    const storage = fakeStorage()
    storage.setItem(FILES_KEY, JSON.stringify({ d1: { provider: 'dropbox', id: 'x', name: 'a.json', version: null } }))

    expect(fileOf('d1', storage)).toBeNull()
  })

  it('returns false when storage throws on setItem', () => {
    const storage = fakeStorage()
    storage.setItem = () => {
      throw new Error('full')
    }

    expect(noteFile('d1', localRef, storage)).toBe(false)
    expect(fileOf('d1', storage)).toBeNull()
  })

  it('stores entries under sruja:files and degrades cleanly when storage is refused', () => {
    const storage = fakeStorage()
    noteFile('d1', localRef, storage)
    expect(storage.entries.has(FILES_KEY)).toBe(true)
    expect(FILES_KEY).toBe('sruja:files')

    const giveBack = refusePageStorage()
    try {
      expect(fileOf('d1')).toBeNull()
      expect(noteFile('d1', localRef)).toBe(false)
      expect(() => forgetFile('d1')).not.toThrow()
    } finally {
      giveBack()
    }
  })
})
