import { describe, expect, it } from 'vitest'
import { parseIsoDate } from './isoDate.ts'

describe('parseIsoDate', () => {
  it('accepts February 29 in a leap year', () => {
    expect(parseIsoDate('2024-02-29')).toBe(Date.UTC(2024, 1, 29))
  })

  it('rejects February 29 in a non-leap year', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull()
  })

  it.each([
    '2026-13-01',
    '2026-04-31',
    '2026-1-1',
    '2026-01-01T24:00:00Z',
    '',
    null,
    undefined,
  ])('returns null for %j', (value) => {
    expect(parseIsoDate(value)).toBeNull()
  })

  it.each([
    '2026-01-01T10:00:00+05:30',
    '2026-01-01T10:00:00+0530',
  ])('parses time zone offset %s to UTC epoch ms', (value) => {
    expect(parseIsoDate(value)).toBe(Date.UTC(2026, 0, 1, 4, 30))
  })
})
