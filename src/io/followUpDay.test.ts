import { describe, expect, it } from 'vitest'
import { followUpDay } from './followUpDay.ts'

describe('followUpDay', () => {
  it('keeps the local date just after midnight', () => {
    expect(followUpDay(new Date(2026, 0, 1, 0, 15))).toBe('2026-01-01')
  })

  it('keeps the local date just before midnight', () => {
    expect(followUpDay(new Date(2026, 11, 31, 23, 45))).toBe('2026-12-31')
  })
})
