import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Firestore } from '@google-cloud/firestore'
import { faultText } from './http.ts'
import { firestoreLimiter } from './firestoreLimiter.ts'

/*
 * A fault from the Cloud Storage or Firestore client wraps the HTTP response that caused it, whose request config
 * carries the headers the library attached, among them the account's token. What reaches the log must be the words
 * of the fault, never the object.
 */

// The shape such a fault presents: a code, a message, and a config with the request's headers.
const planted = {
  code: 7,
  message: 'Permission denied',
  config: { headers: { authorization: 'Bearer planted-token' } },
}

describe('faultText', () => {
  it('gives the code and message of a backend fault, and none of its config', () => {
    const text = faultText(planted)
    expect(text).toContain('7')
    expect(text).toContain('Permission denied')
    expect(text).not.toContain('planted')
  })

  it('gives the message of a plain Error', () => {
    expect(faultText(new Error('x'))).toBe('x')
  })

  it('gives unknown fault when an error says nothing', () => {
    expect(faultText(new Error(''))).toBe('unknown fault')
  })

  // Pinned as documentation: message text is logged as it is; the helper does not read it for secrets.
  it('gives the message of an Error even when its text holds a token-shaped word', () => {
    expect(faultText(new Error('Bearer planted-token'))).toBe('Bearer planted-token')
  })

  it('gives a string as itself', () => {
    expect(faultText('no line')).toBe('no line')
  })

  // A catch-all log must never make things worse, so even an error that fights being read comes back as words.
  it('gives unknown fault when the message getter throws', () => {
    const hostile = { get message(): string { throw new Error('no') } }
    expect(faultText(hostile)).toBe('unknown fault')
  })

  it('gives unknown fault when a Proxy get trap throws', () => {
    const hostile = new Proxy({}, { get() { throw new Error('no') } })
    expect(faultText(hostile)).toBe('unknown fault')
  })

  // Pinned: a fault without a usable prototype still gives its code and message, which its string conversion would lose.
  it('gives the code and message of a fault with a null prototype', () => {
    const bare = Object.assign(Object.create(null), { code: 7, message: 'Permission denied' })
    expect(faultText(bare)).toBe('7 Permission denied')
  })

  it('gives the code and message even when the string conversion of the fault throws', () => {
    const bare = { code: 7, message: 'Permission denied', toString() { throw new Error('no') } }
    expect(faultText(bare)).toBe('7 Permission denied')
  })

  it('gives unknown fault when the code and message of a fault are empty', () => {
    expect(faultText({ code: '', message: '' })).toBe('unknown fault')
  })
})

describe('when the upload limiter cannot be asked', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('logs the fault without its config and still allows the share', async () => {
    const logged = vi.spyOn(console, 'error')
    // The limiter names the count document before it opens the transaction, so the stub answers `collection` too.
    const limiter = firestoreLimiter({
      collection: () => ({ doc: () => ({}) }),
      runTransaction: () => Promise.reject(planted),
    } as unknown as Firestore)

    expect((await limiter.limit({ key: 'anything' })).success).toBe(true)
    expect(logged).toHaveBeenCalledOnce()
    // What a JSON log sink would record: the whole object before the fix, the words after it.
    const words = JSON.stringify(logged.mock.calls)
    expect(words).toContain('upload limiter unavailable')
    expect(words).not.toContain('planted')
  })
})
