import { describe, expect, it } from 'vitest'
import { accessReview } from './accessReview.ts'
import type { LinkAccess } from './linkAccess.ts'

const reader = (email: string, bound: boolean) => ({ email, bound })
const publisher = (email: string, accepted: boolean) => ({ email, accepted })
const owned = (over: Partial<NonNullable<LinkAccess['owned']>> = {}): NonNullable<LinkAccess['owned']> =>
  ({ audience: 'named', readers: [], publishers: [], changes: [], ...over })
const access = (over: Partial<LinkAccess> = {}): LinkAccess =>
  ({ part: 'owner', revision: '7', owned: owned(), ...over })

describe('accessReview', () => {
  it('answers only the owner, with the owned info present and a query written', () => {
    expect(accessReview(null, 'ana@x.com')).toBeNull()
    expect(accessReview({ part: 'publisher', owned: owned() }, 'ana@x.com')).toBeNull()
    expect(accessReview({ part: 'owner' }, 'ana@x.com')).toBeNull()
    expect(accessReview(access(), '')).toBeNull()
    expect(accessReview(access(), '   ')).toBeNull()
  })

  it('tells how a named reader reads, and counts a bound duplicate among unbound ones', () => {
    expect(accessReview(access({ owned: owned({ readers: [reader('ana@x.com', true)] }) }), 'ana@x.com')?.reader).toBe('bound')
    expect(accessReview(access({ owned: owned({ readers: [reader('ana@x.com', false)] }) }), 'ana@x.com')?.reader).toBe('unbound')
    expect(accessReview(access({ owned: owned({ readers: [reader('ben@x.com', true)] }) }), 'ana@x.com')?.reader).toBeNull()
    expect(accessReview(access({ owned: owned({ readers: [reader('ana@x.com', false), reader('ANA@X.com', true)] }) }), 'ana@x.com')?.reader).toBe('bound')
  })

  it('tells how a publisher publishes, invited until the invitation is accepted', () => {
    expect(accessReview(access({ owned: owned({ publishers: [publisher('ana@x.com', true)] }) }), 'ana@x.com')?.publisher).toBe('accepted')
    expect(accessReview(access({ owned: owned({ publishers: [publisher('ana@x.com', false)] }) }), 'ana@x.com')?.publisher).toBe('invited')
    expect(accessReview(access({ owned: owned({ publishers: [publisher('ben@x.com', true)] }) }), 'ana@x.com')?.publisher).toBeNull()
    expect(accessReview(access({ owned: owned({ publishers: [publisher('ana@x.com', false), publisher('Ana@X.com', true)] }) }), 'ana@x.com')?.publisher).toBe('accepted')
  })

  it('matches the trimmed query against the stored address, case insensitively and in full', () => {
    const seen = access({ owned: owned({ readers: [reader('ana@x.com', true)] }) })
    expect(accessReview(seen, '  Ana@X.COM  ')?.reader).toBe('bound')
    expect(accessReview(seen, 'ana@x.com.other')?.reader).toBeNull()
  })

  it('says the audience, but being open to the Workspace is not access of its own', () => {
    const open = access({ audience: 'workspace', owned: owned({ audience: 'workspace' }) })
    expect(accessReview(open, 'ana@x.com')).toEqual({ audience: 'workspace', reader: null, publisher: null, offered: false })
    const listed = access({ owned: owned({ audience: 'workspace', readers: [reader('ana@x.com', true)] }) })
    expect(accessReview(listed, 'ana@x.com')?.reader).toBe('bound')
  })

  it('does not take an invitation or an ownership offer for access', () => {
    const invited = access({ owned: owned({ publishers: [publisher('ana@x.com', false)] }) })
    expect(accessReview(invited, 'ana@x.com')).toEqual({ audience: 'named', reader: null, publisher: 'invited', offered: false })
    const offered = access({ owned: owned({ offeredTo: 'ana@x.com' }) })
    expect(accessReview(offered, 'Ana@X.com')?.offered).toBe(true)
    expect(accessReview(offered, 'ana@x.com')?.reader).toBeNull()
  })

  it('reports one person who reads and publishes at once, and says who the offer is for', () => {
    const both = access({ owned: owned({
      readers: [reader('ana@x.com', false)],
      publishers: [publisher('ana@x.com', true)],
      offeredTo: 'ben@x.com',
    }) })
    expect(accessReview(both, 'ana@x.com')).toEqual({ audience: 'named', reader: 'unbound', publisher: 'accepted', offered: false })
    expect(accessReview(both, 'ben@x.com')).toEqual({ audience: 'named', reader: null, publisher: null, offered: true })
  })

  it('carries the four facts alone, never the addresses, the history or the revision', () => {
    const review = accessReview(access({
      revision: '9',
      owned: owned({
        readers: [reader('ana@x.com', true)],
        publishers: [publisher('ana@x.com', true)],
        offeredTo: 'ana@x.com',
        changes: [{ at: '2026-06-15T10:00:00Z', by: 'ana@x.com', kind: 'invited', who: 'ben@x.com' }],
      }),
    }), 'ana@x.com')
    expect(Object.keys(review ?? {}).sort()).toEqual(['audience', 'offered', 'publisher', 'reader'])
    expect(Object.values(review ?? {}).every(value => typeof value === 'string' || typeof value === 'boolean')).toBe(true)
    expect(JSON.stringify(review)).not.toContain('ana@x.com')
    expect(JSON.stringify(review)).not.toContain('revision')
  })
})
