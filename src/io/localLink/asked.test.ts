import { describe, expect, it } from 'vitest'
import { localLinkIn } from './asked.ts'

/** A page's head as far as the mark matters: whether it holds the link's meta tag. */
const head = (marked: boolean) => ({ querySelector: (selector: string) => (marked && selector === 'meta[name="sruja-local-link"]' ? {} : null) })
const CODE = 'c'.repeat(43)

describe('a page the local link served', () => {
  it('is known by its mark, and gives the code its address carries', () => {
    expect(localLinkIn({ hash: `#link=${CODE}` }, head(true))).toEqual({ code: CODE })
    // A reload of it has no code left, and still asks: the command hears that a page came without one.
    expect(localLinkIn({ hash: '' }, head(true))).toEqual({ code: null })
  })

  it('is not known without its mark, whatever its address says', () => {
    expect(localLinkIn({ hash: `#link=${CODE}` }, head(false))).toBeNull()
    expect(localLinkIn({ hash: '' }, head(false))).toBeNull()
  })

  it('leaves an address that came for something else alone', () => {
    expect(localLinkIn({ hash: '#s=share-id&k=key' }, head(true))).toBeNull()
    expect(localLinkIn({ hash: '#link=too-short' }, head(true))).toBeNull()
  })
})
