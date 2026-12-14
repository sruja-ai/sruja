import { describe, expect, it } from 'vitest'
import { refusePageStorage } from '../testing/pageStorage.ts'
import type { StorageLike } from './storage.ts'
import { markTipsShown, putTipsAway, tipsPutAway, tipsStillOpen } from './tips.ts'

function standIn(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

describe('the tips of a first visit', () => {
  it('stay open across a reload once shown, until they are put away', () => {
    const storage = standIn()

    expect(tipsPutAway(storage)).toBe(false)
    expect(tipsStillOpen(storage)).toBe(false)

    markTipsShown(storage)

    expect(tipsPutAway(storage)).toBe(false)
    expect(tipsStillOpen(storage)).toBe(true)

    putTipsAway(storage)

    expect(tipsPutAway(storage)).toBe(true)
    expect(tipsStillOpen(storage)).toBe(false)
  })

  it('are shown again where the browser gives a page no storage, and nothing goes wrong', () => {
    const giveBack = refusePageStorage()
    try {
      expect(() => markTipsShown()).not.toThrow()
      expect(() => putTipsAway()).not.toThrow()
      expect(tipsPutAway()).toBe(false)
      expect(tipsStillOpen()).toBe(false)
    } finally {
      giveBack()
    }
  })

  it('are shown again where what was kept is not a mark that was looked for', () => {
    const storage = standIn()
    storage.setItem('sruja:tips', 'anything else')

    expect(tipsPutAway(storage)).toBe(false)
    expect(tipsStillOpen(storage)).toBe(false)
  })
})
