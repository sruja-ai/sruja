import { describe, expect, it } from 'vitest'
import { commentDate } from './commentDate.ts'

describe('commentDate', () => {
  it('returns the day and time in the language of the reader', () => {
    const at = '2026-12-13T10:15:00.123Z'

    expect(commentDate(at)).toBe(new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))
    expect(commentDate(at)).not.toContain('T10:15')
  })

  it.each(['2026-12-13T10:15Z', '2026-12-13T10:15:00+05:30', '2026-12-13T10:15:00', '2028-02-29T00:00:00Z'])('returns a date and time for %s', (at) => {
    expect(commentDate(at)).toBe(new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))
  })

  // Date reads each of these but the last three as some other moment, or as a time nobody wrote.
  it.each(['0', '2026', '2026-12-13', 'Dec 13 2026', '2026-02-30T12:00:00Z', '2026-02-29T12:00:00Z', '2026-04-31T12:00:00+05:30', '2026-12-13T24:00:00Z', '2026-13-01T12:00:00Z', 'last Tuesday', ''])(
    'returns null for "%s", which is no timestamp',
    (at) => {
      expect(commentDate(at)).toBeNull()
    },
  )
})
