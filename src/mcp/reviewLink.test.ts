import { describe, expect, it } from 'vitest'
import { reviewLinkIn } from './reviewLink.ts'

const id = 'Ab3-_'.repeat(8) + 'xyz'

describe('review links an assistant repeated', () => {
  it.each(['temporary', 'draft'] as const)('opens an exact %s link', kind => {
    expect(reviewLinkIn(kind + '=' + id)).toEqual({ kind, id })
  })

  it.each(['.', ')', '**', '_', '`', '%60', '%22', '%E2%80%9D.', '%3E', '%20', '。'])('ignores %s after the link', extra => {
    expect(reviewLinkIn('draft=' + id + extra)).toEqual({ kind: 'draft', id })
  })

  it.each(['draft=', 'draft=' + id.slice(1), 'temporary=' + id.slice(0, 20) + '...', 'draft=' + id + 'a', 'draft=' + id + '.more', 'draft=' + id + '%', 'draft=.' + id])(
    'reports %s as damaged instead of guessing', request => expect(reviewLinkIn(request)).toBe('damaged'))

  it.each(['', 'setup', 'try', 'redirect_uri=x&state=draft=' + id, 'drafts=' + id])('leaves %s to the rest of the page', request => {
    expect(reviewLinkIn(request)).toBeNull()
  })
})
