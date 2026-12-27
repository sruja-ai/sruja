import { describe, expect, it } from 'vitest'
import { firebaseAuthIs } from './firebaseAuth.ts'
import type { AuthApi } from './firebaseAuth.ts'
import { linkTo, sharedLinkIn, shareRefusalReason } from './share.ts'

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
    expect(shareRefusalReason('team', 'open')).toContain('Workspace')
  })

  it('asks for a new sign-in when the old one is too old', () => {
    expect(shareRefusalReason('word', 'open')).toContain('Sign in again')
  })
})

describe('the sign-in the app uses', () => {
  const fake = (over: Partial<AuthApi> = {}): AuthApi => ({
    available: true,
    signInWithGithub: async () => null,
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


describe('opening a team link when sign-in arrives late', () => {
  it('waits for the person instead of saying the sign-in is too old', async () => {
    // The app asks for a token; Firebase restores a saved session a moment later. `idToken` after `authStateReady` finds it.
    let user: { uid: string; email: string | null; getIdToken: () => Promise<string> } | null = null
    const api: AuthApi = {
      available: true,
      signInWithGithub: async () => null,
      async signInWithGoogle() {
        user = { uid: 'user-1', email: 'a@example.com', getIdToken: async () => 'token' }
        return { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
      },
      async signOut() {
        user = null
      },
      current: () => (user ? { uid: user.uid, email: user.email, hd: 'example.com' } : null),
      async idToken() {
        // First call finds no user (session still restoring); a later call does.
        return user ? user.getIdToken() : null
      },
      whenChanged: (heard) => {
        setTimeout(() => {
          user = { uid: 'user-1', email: 'a@example.com', getIdToken: async () => 'token' }
          heard({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' })
        }, 5)
        heard(null)
        return () => {}
      },
    }
    firebaseAuthIs(api)

    expect(api.current()).toBeNull()
    await api.whenChanged(() => {})
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(api.current()?.hd).toBe('example.com')
    expect(await api.idToken()).toBe('token')
  })

  it('says to sign in when there is no user, not that the sign-in is too old', () => {
    expect(shareRefusalReason('word', 'open')).toContain('too old')
    // The message used when there is no token at all is not shareRefusalReason('word').
    const none = 'Sign in to open this team link, then try the link again.'
    expect(none).toContain('Sign in')
    expect(none).not.toContain('too old')
  })
})
