import { describe, expect, it } from 'vitest'
import { seal, unseal } from './shareCrypto.ts'

const text = new TextEncoder().encode('{"nodes":[{"id":"svc1","name":"Orders API"}]}')

describe('sealing a shared diagram', () => {
  it('opens again with the key it was sealed with', async () => {
    const sealed = await seal(text)

    expect(await unseal(sealed.bytes, sealed.key)).toEqual({ ok: true, plain: text })
  })

  it('does not open with any other key', async () => {
    const sealed = await seal(text)
    const other = await seal(text)

    expect((await unseal(sealed.bytes, other.key)).ok).toBe(false)
  })

  it('holds none of the diagram in a readable form', async () => {
    const sealed = await seal(text)

    expect(new TextDecoder().decode(sealed.bytes)).not.toContain('Orders')
  })

  it('is different each time, so no two links share a key', async () => {
    const first = await seal(text)
    const second = await seal(text)

    expect(first.key).not.toBe(second.key)
    expect(first.bytes).not.toEqual(second.bytes)
  })

  it('seals again under a key it was given, so that a link can be kept while its diagram changes', async () => {
    const first = await seal(text)
    const again = await seal(new TextEncoder().encode('{"nodes":[]}'), first.key)

    expect(again.key).toBe(first.key)
    expect(again.bytes).not.toEqual(first.bytes)
    expect(await unseal(again.bytes, first.key)).toEqual({ ok: true, plain: new TextEncoder().encode('{"nodes":[]}') })
    // The first seal is whole under the same key, as a link opened before the change still is.
    expect(await unseal(first.bytes, first.key)).toEqual({ ok: true, plain: text })
  })

  it('will not seal under something that is not a key', async () => {
    await expect(seal(text, 'not-a-key')).rejects.toThrow()
  })

  it('keeps to its shape: a byte saying how, twelve that start the sealing, the diagram, and sixteen that prove it whole', async () => {
    const sealed = await seal(text)

    expect(sealed.bytes).toHaveLength(1 + 12 + text.length + 16)
    expect(sealed.key).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('seals every byte value, including the ones a text coding would spoil', async () => {
    const every = new Uint8Array(256).map((_, at) => at)
    const sealed = await seal(every)

    expect(await unseal(sealed.bytes, sealed.key)).toEqual({ ok: true, plain: every })
  })

  it('refuses bytes that are not a whole seal', async () => {
    const sealed = await seal(text)
    const cut = sealed.bytes.slice(0, -1)
    const ofAnotherWay = Uint8Array.from([2, ...sealed.bytes.slice(1)])

    for (const broken of [new Uint8Array(), cut, ofAnotherWay]) {
      expect((await unseal(broken, sealed.key)).ok).toBe(false)
    }
  })

  it('refuses a key that is not a whole key', async () => {
    const sealed = await seal(text)

    expect((await unseal(sealed.bytes, 'not-a-key')).ok).toBe(false)
    expect((await unseal(sealed.bytes, '')).ok).toBe(false)
  })
})
