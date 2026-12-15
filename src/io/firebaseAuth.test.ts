import { describe, expect, it } from 'vitest'
import { leftUnsure, noteUnsure } from './firebaseAuth.ts'
import type { StorageLike } from './storage.ts'

/*
 * A sign-in whose confirm of the Workspace did not go through leaves a note where the browser keeps
 * its notes, so a reload — and every later word of the sign-in — tells the same doubt, and a doubtful
 * account does not look like a personal one.
 */

const notes = (): StorageLike => {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  }
}

describe('the note of a sign-in left unconfirmed', () => {
  it('is not there until a sign-in leaves it', () => {
    const storage = notes()
    expect(leftUnsure(storage)).toBe(false)

    noteUnsure(storage, true)
    expect(leftUnsure(storage)).toBe(true)
  })

  it('is read back where the browser keeps no notes at all', () => {
    expect(leftUnsure(notes())).toBe(false)
  })

  it('is taken away when a sign-in is confirmed, or the person signs out', () => {
    const storage = notes()
    noteUnsure(storage, true)
    noteUnsure(storage, false)
    expect(leftUnsure(storage)).toBe(false)
  })

  // Where the note is written and read is asked of the module itself: the sign-in notes it before it
  // says who is in, the confirmed sign-in and the sign-out take it away, and a user whose claims say
  // nothing of a Workspace reads the note back. None of that is done in a page, so the source is read.
  it('is written at the sign-in, and read wherever the claims say nothing of a Workspace', () => {
    const [auth] = Object.values(import.meta.glob<string>('./firebaseAuth.ts', { eager: true, query: '?raw', import: 'default' }))

    expect(auth).toMatch(/noteUnsure\(pageStorage\(\), true\)/)
    expect(auth).toMatch(/noteUnsure\(pageStorage\(\), false\)/)
    expect(auth).toMatch(/leftUnsure\(\)/)
  })
})
