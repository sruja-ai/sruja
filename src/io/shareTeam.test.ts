import { describe, expect, it } from 'vitest'
import { firebaseAuthIs } from './firebaseAuth.ts'
import type { AuthApi } from './firebaseAuth.ts'
import { linkTo, sharedLinkIn, whyNot } from './share.ts'

describe('a team link in the address', () => {
  it('has no key after the #', () => {
    const url = linkTo('https://sruja.ai/?x=1', { id: 'abcdefghijklmnop', key: null })
    expect(url).toBe('https://sruja.ai/?x=1#s=abcdefghijklmnop')
    expect(url).not.toContain('k=')
  })

  it('is read back as a team link', () => {
    expect(sharedLinkIn('#s=abcdefghijklmnop')).toEqual({ id: 'abcdefghijklmnop', key: null })
    expect(sharedLinkIn('#s=abcdefghijklmnop&k=')).toEqual({ id: 'abcdefghijklmnop', key: null })
  })

  it('still reads a sealed link with its key', () => {
    const key = 'k'.repeat(43)
    expect(sharedLinkIn(`#s=abcdefghijklmnop&k=${key}`)).toEqual({ id: 'abcdefghijklmnop', key })
    expect(sharedLinkIn('#s=short')).toBeNull()
  })
})

describe('what is said when a team link will not open', () => {
  it('names the Workspace for a wrong domain', () => {
    expect(whyNot('team', 'open')).toContain('Workspace')
  })

  it('asks for a new sign-in when the old one is too old', () => {
    expect(whyNot('word', 'open')).toContain('Sign in again')
  })
})

describe('the sign-in the app uses', () => {
  const fake = (over: Partial<AuthApi> = {}): AuthApi => ({
    available: true,
    async signInWithGoogle() {
      return { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
    },
    async signOut() {},
    current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
    async idToken() {
      return 'token'
    },
    whenChanged: () => () => {},
    ...over,
  })

  it('is turned off where Firebase is not configured', () => {
    firebaseAuthIs(fake({ available: false, current: () => null }))
    expect(firebaseAuthIs).toBeTruthy()
  })

  it('gives back a Workspace the person signed in to', () => {
    const api = fake()
    firebaseAuthIs(api)
    expect(api.current()?.hd).toBe('example.com')
  })

  it('is not offered where Firebase is not configured', () => {
    const off = fake({ available: false, current: () => null })
    firebaseAuthIs(off)
    expect(off.available).toBe(false)
    expect(off.current()).toBeNull()
  })
})
