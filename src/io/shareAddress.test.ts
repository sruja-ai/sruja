import { describe, expect, it } from 'vitest'
import { sharedLinkIn, versionLinkTo } from './shareAddress.ts'

const ID = 'abcdefghijklmnop'
const KEY = 'k'.repeat(43)

describe('exact version team links', () => {
  it('builds a clean exact-version link without query parameters, anonymous keys, or earlier fragments', () => {
    expect(versionLinkTo(`https://app.sruja.ai/?system=s1&token=secret&email=a@b.example#s=${ID}&k=${KEY}&d=f1`, ID, 2))
      .toBe(`https://app.sruja.ai/#s=${ID}&v=2`)
    expect(versionLinkTo('https://sruja-ai.github.io/sruja/index.html?lang=es', ID, 1))
      .toBe(`https://sruja-ai.github.io/sruja/index.html#s=${ID}&v=1`)
    expect(versionLinkTo('http://127.0.0.1:5173/?utm=test', ID, 12))
      .toBe(`http://127.0.0.1:5173/#s=${ID}&v=12`)
  })

  it('returns null for invalid page URLs, share ids, or version numbers', () => {
    expect(versionLinkTo('not-a-url', ID, 1)).toBeNull()
    expect(versionLinkTo('javascript:alert(1)', ID, 1)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', 'short', 1)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 0)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, -1)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1.5)).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, Number.MAX_SAFE_INTEGER + 1)).toBeNull()
  })

  it('parses valid team version links in any parameter order', () => {
    expect(sharedLinkIn(`#s=${ID}&v=1`)).toEqual({ id: ID, key: null, version: 1 })
    expect(sharedLinkIn(`#v=42&s=${ID}`)).toEqual({ id: ID, key: null, version: 42 })
    expect(sharedLinkIn(`#s=${ID}&v=3&d=main&b=api`)).toEqual({ id: ID, key: null, version: 3 })
    expect(sharedLinkIn(`#s=${ID}`)).toEqual({ id: ID, key: null })
  })

  it('rejects malformed, empty, duplicate, zero, or mixed keyed version links instead of falling back to latest', () => {
    for (const hash of [
      `#s=${ID}&v=`,
      `#s=${ID}&v=0`,
      `#s=${ID}&v=01`,
      `#s=${ID}&v=-1`,
      `#s=${ID}&v=abc`,
      `#s=${ID}&v=1.5`,
      `#s=${ID}&v=1&v=2`,
      `#s=${ID}&v=99999999999999999999`,
      `#s=${ID}&k=${KEY}&v=1`,
    ]) {
      expect(sharedLinkIn(hash), hash).toBeNull()
    }
  })
})
