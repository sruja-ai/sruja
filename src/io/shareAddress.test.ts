import { describe, expect, it } from 'vitest'
import { isLinkMadeAt, sharedLinkIn } from './shareAddress.ts'
import { versionLinkTo } from './versionLink.ts'

const ID = 'abcdefghijklmnop'
const KEY = 'k'.repeat(43)
const MADE = '2026-12-20T10:00:00.000Z'
const MADE_ENC = encodeURIComponent(MADE)

describe('exact version team links', () => {
  it('validates canonical UTC ISO linkMadeAt timestamps', () => {
    expect(isLinkMadeAt(MADE)).toBe(true)
    for (const bad of ['', '2026-12-20T10:00:00Z', '2026-02-30T10:00:00.000Z', 'not-a-date', '2026-12-20T10:00:00.000+05:30']) {
      expect(isLinkMadeAt(bad), bad).toBe(false)
    }
  })

  it('builds a clean exact-version link pinned to linkMadeAt without query parameters, keys, or earlier fragments', () => {
    expect(versionLinkTo(`https://app.sruja.ai/?system=s1&token=secret&email=a@b.example#s=${ID}&k=${KEY}&d=f1`, ID, 2, MADE))
      .toBe(`https://app.sruja.ai/#s=${ID}&v=2&m=${MADE_ENC}`)
    expect(versionLinkTo('https://sruja-ai.github.io/sruja/index.html?lang=es', ID, 1, MADE))
      .toBe(`https://sruja-ai.github.io/sruja/index.html#s=${ID}&v=1&m=${MADE_ENC}`)
    expect(versionLinkTo('http://127.0.0.1:5173/?utm=test', ID, 12, MADE))
      .toBe(`http://127.0.0.1:5173/#s=${ID}&v=12&m=${MADE_ENC}`)
  })

  it('returns null for invalid page URLs, share ids, version numbers, or linkMadeAt values', () => {
    expect(versionLinkTo('not-a-url', ID, 1, MADE)).toBeNull()
    expect(versionLinkTo('javascript:alert(1)', ID, 1, MADE)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', 'short', 1, MADE)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 0, MADE)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, -1, MADE)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1.5, MADE)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, Number.MAX_SAFE_INTEGER + 1, MADE)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, '')).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, 'not-a-timestamp')).toBeNull()
  })

  it('parses valid pinned team version links as well as ordinary unversioned and sealed links', () => {
    expect(sharedLinkIn(`#s=${ID}&v=1&m=${MADE_ENC}`)).toEqual({ id: ID, key: null, version: 1, linkMadeAt: MADE })
    expect(sharedLinkIn(`#m=${MADE_ENC}&v=42&s=${ID}`)).toEqual({ id: ID, key: null, version: 42, linkMadeAt: MADE })
    expect(sharedLinkIn(`#s=${ID}&v=3&m=${MADE_ENC}&d=main&b=api`)).toEqual({ id: ID, key: null, version: 3, linkMadeAt: MADE })
    expect(sharedLinkIn(`#s=${ID}`)).toEqual({ id: ID, key: null })
    expect(sharedLinkIn(`#s=${ID}&k=${KEY}`)).toEqual({ id: ID, key: KEY })
  })

  it('rejects unpinned, malformed, empty, duplicate, zero, or mixed keyed version links instead of falling back', () => {
    for (const hash of [
      `#s=${ID}&v=1`,
      `#s=${ID}&m=${MADE_ENC}`,
      `#s=${ID}&v=1&m=`,
      `#s=${ID}&v=1&m=bad-date`,
      `#s=${ID}&v=1&m=${MADE_ENC}&m=${encodeURIComponent('2026-12-21T10:00:00.000Z')}`,
      `#s=${ID}&v=&m=${MADE_ENC}`,
      `#s=${ID}&v=0&m=${MADE_ENC}`,
      `#s=${ID}&v=01&m=${MADE_ENC}`,
      `#s=${ID}&v=-1&m=${MADE_ENC}`,
      `#s=${ID}&v=abc&m=${MADE_ENC}`,
      `#s=${ID}&v=1.5&m=${MADE_ENC}`,
      `#s=${ID}&v=1&v=2&m=${MADE_ENC}`,
      `#s=${ID}&v=99999999999999999999&m=${MADE_ENC}`,
      `#s=${ID}&k=${KEY}&v=1`,
      `#s=${ID}&k=${KEY}&m=${MADE_ENC}`,
      `#s=${ID}&k=${KEY}&v=1&m=${MADE_ENC}`,
    ]) {
      expect(sharedLinkIn(hash), hash).toBeNull()
    }
  })
})
