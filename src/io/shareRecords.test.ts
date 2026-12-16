import { describe, expect, it } from 'vitest'
import type { StorageLike } from './storage.ts'
import { SHARES_KEY, forgetShare, shareDigest, noteShare, shareOf } from './shareRecords.ts'
import type { ShareRecord } from './shareRecords.ts'
import { refusePageStorage } from '../testing/pageStorage.ts'

function fakeStorage(): StorageLike & { entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const record: ShareRecord = { id: 'abcdefghijklmnop', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2027-12-12T09:30:00.000Z', of: 'abc-123' }

describe('the links this browser made', () => {
  it('remembers the share a diagram was given', () => {
    const storage = fakeStorage()

    expect(noteShare('d1', record, storage)).toBe(true)

    expect(shareOf('d1', storage)).toEqual(record)
  })

  it('says no share was made where none was', () => {
    const storage = fakeStorage()
    noteShare('d1', record, storage)

    expect(shareOf('d1', fakeStorage())).toBeNull()
    expect(shareOf('d2', storage)).toBeNull()
  })

  it('keeps each diagram\u2019s apart, and takes one away without the others', () => {
    const storage = fakeStorage()
    noteShare('d1', record, storage)
    noteShare('d2', { ...record, id: 'qrstuvwxyz123456' }, storage)
    forgetShare('d1', storage)

    expect(shareOf('d1', storage)).toBeNull()
    expect(shareOf('d2', storage)?.id).toBe('qrstuvwxyz123456')
  })

  it('takes the place of the one a diagram had before', () => {
    const storage = fakeStorage()
    noteShare('d1', record, storage)
    const again: ShareRecord = { ...record, expiresAt: '2028-01-01T00:00:00.000Z' }

    noteShare('d1', again, storage)

    expect(shareOf('d1', storage)).toEqual(again)
  })

  it('leaves what is kept under other names alone', () => {
    const storage = fakeStorage()
    storage.setItem('sruja', '{"diagrams":[]}')

    noteShare('d1', record, storage)
    forgetShare('d1', storage)

    expect(storage.entries.get('sruja')).toBe('{"diagrams":[]}')
    expect([...storage.entries.keys()]).toEqual(['sruja', SHARES_KEY])
  })

  it('will not hand back what is not a whole record', () => {
    const whole = JSON.stringify({ d1: record, d2: 'nothing' })
    const broken: [string, ShareRecord | null][] = [
      ['not this', null],
      ['[]', null],
      [JSON.stringify({ d1: { id: record.id } }), null],
      [JSON.stringify({ d1: { ...record, word: 'short' } }), null],
      [JSON.stringify({ d1: { ...record, key: 'k'.repeat(42) } }), null],
      // One that is not whole takes nothing from the one beside it.
      [whole, record],
    ]
    for (const [text, expected] of broken) {
      const storage = fakeStorage()
      storage.setItem(SHARES_KEY, text)

      expect(shareOf('d1', storage), text).toEqual(expected)
    }
  })

  it('says when the browser would not keep it, and goes on saying no share was made', () => {
    const storage = fakeStorage()
    storage.setItem = () => {
      throw new Error('full')
    }

    expect(noteShare('d1', record, storage)).toBe(false)
    expect(shareOf('d1', storage)).toBeNull()
  })

  it('is kept apart from the diagrams, in a name of its own', () => {
    const storage = fakeStorage()
    noteShare('d1', record, storage)

    expect(storage.entries.has(SHARES_KEY)).toBe(true)
    expect(SHARES_KEY.startsWith('sruja:')).toBe(true)
  })

  it('finds no share, and keeps none, when the browser gives a page no storage', () => {
    // As Chrome and Firefox do when set to block what sites keep: the reading of the storage itself throws.
    const giveBack = refusePageStorage()
    try {
      expect(shareOf('d1')).toBeNull()
      expect(noteShare('d1', record)).toBe(false)
      expect(() => forgetShare('d1')).not.toThrow()
    } finally {
      giveBack()
    }
  })
})

describe('the mark of what was shared', () => {
  it('is the same for the same text', () => {
    expect(shareDigest('{"diagrams":[]}')).toBe(shareDigest('{"diagrams":[]}'))
  })

  it('is different once the text changes, wherever the change is', () => {
    const text = '{"diagrams":[{"name":"Orders"},{"name":"Billing"}]}'

    expect(shareDigest(text)).not.toBe(shareDigest(text.replace('Orders', 'Order')))
    expect(shareDigest(text)).not.toBe(shareDigest(text.slice(0, -2) + text.slice(-1)))
    expect(shareDigest('')).not.toBe(shareDigest(text))
  })

  it('is short, and says nothing of the text', () => {
    const markMade = shareDigest('{"diagrams":[{"name":"Orders API","secret-property":"internal-hostname"}]}')

    expect(markMade.length).toBeLessThan(20)
    expect(markMade).not.toMatch(/[Oo]rders/)
    expect(markMade).not.toContain('internal')
  })
})
