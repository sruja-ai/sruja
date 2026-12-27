import { describe, expect, it } from 'vitest'
import { findingIn, isLinkMadeAt, sharedLinkIn } from './shareAddress.ts'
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

  it('builds a link to one finding of the version that carries only the ids, and reads it back', () => {
    const page = `https://app.sruja.ai/?token=secret#s=${ID}&k=${KEY}`
    const link = versionLinkTo(page, ID, 2, MADE, { diagram: 'd-main', rule: 'core:noTimeout', target: 'svc 1&2' })
    expect(link).toBe(`https://app.sruja.ai/#s=${ID}&v=2&m=${MADE_ENC}&d=d-main&r=core%3AnoTimeout&t=svc%201%262`)
    expect(findingIn(new URL(link!).hash)).toEqual({ diagram: 'd-main', rule: 'core:noTimeout', target: 'svc 1&2' })
    // A version of one diagram has no diagram id: nothing says one, and the one opened is the one asked about.
    const single = versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { diagram: null, rule: 'noTimeout', target: 'db1' })
    expect(single).toBe(`https://app.sruja.ai/#s=${ID}&v=1&m=${MADE_ENC}&r=noTimeout&t=db1`)
    expect(findingIn(new URL(single!).hash)).toEqual({ diagram: null, rule: 'noTimeout', target: 'db1' })
  })

  it('returns null for a finding with an empty, too long or control-bearing id, and for no finding at all', () => {
    const finding = { diagram: 'd-main', rule: 'noTimeout', target: 'db1' }
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { ...finding, rule: '' })).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { ...finding, target: '' })).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { ...finding, diagram: '' })).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { ...finding, rule: 'x'.repeat(201) })).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { ...finding, target: 'a\u0000b' })).toBeNull()
    expect(versionLinkTo('https://app.sruja.ai/', ID, 1, MADE, { ...finding, rule: 'x'.repeat(200) })).not.toBeNull()
  })

  it('names no finding in an old link, a sealed link, or one that names none', () => {
    expect(findingIn(`#s=${ID}&v=2&m=${MADE_ENC}`)).toBeNull()
    expect(findingIn(`#s=${ID}&v=3&m=${MADE_ENC}&d=main&b=api`)).toBeNull()
    expect(findingIn(`#s=${ID}`)).toBeNull()
    expect(findingIn(`#s=${ID}&k=${KEY}`)).toBeNull()
    expect(findingIn('')).toBeNull()
  })

  it('says malformed, and not another finding, where the finding part is not whole', () => {
    for (const hash of [
      `#s=${ID}&v=1&m=${MADE_ENC}&r=noTimeout`,
      `#s=${ID}&v=1&m=${MADE_ENC}&t=db1`,
      `#s=${ID}&v=1&m=${MADE_ENC}&r=&t=db1`,
      `#s=${ID}&v=1&m=${MADE_ENC}&r=noTimeout&t=`,
      `#s=${ID}&v=1&m=${MADE_ENC}&d=&r=noTimeout&t=db1`,
      `#s=${ID}&v=1&m=${MADE_ENC}&r=noTimeout&r=other&t=db1`,
      `#s=${ID}&v=1&m=${MADE_ENC}&r=noTimeout&t=db1&t=api`,
      `#s=${ID}&v=1&m=${MADE_ENC}&d=d-main&t=db1&t=api`,
      `#s=${ID}&v=1&m=${MADE_ENC}&d=a&d=b&r=noTimeout&t=db1`,
      `#s=${ID}&v=1&m=${MADE_ENC}&r=noTimeout&t=${encodeURIComponent('x'.repeat(201))}`,
      `#s=${ID}&v=1&m=${MADE_ENC}&r=${encodeURIComponent('bad\nrule')}&t=db1`,
      // A finding of no exact version: the latest is never to be opened in its place.
      `#s=${ID}&r=noTimeout&t=db1`,
      `#s=${ID}&v=1&r=noTimeout&t=db1`,
      `#s=${ID}&k=${KEY}&v=1&m=${MADE_ENC}&r=noTimeout&t=db1`,
    ]) {
      expect(findingIn(hash), hash).toBe('malformed')
    }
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
