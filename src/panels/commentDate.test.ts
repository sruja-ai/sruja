import { describe, expect, it } from 'vitest'
import { commentDate } from './commentDate.ts'

describe('commentDate', () => {
  it('returns the day and time in the language of the reader', () => {
    const at = '2026-12-13T10:15:00.123Z'

    expect(commentDate(at)).toBe(new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))
    expect(commentDate(at)).not.toContain('T10:15')
  })

  it('returns a value that is not a date unchanged', () => {
    expect(commentDate('last Tuesday')).toBe('last Tuesday')
    expect(commentDate('')).toBe('')
  })
})
