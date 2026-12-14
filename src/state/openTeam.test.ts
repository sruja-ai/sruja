import { beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { useDiagrams } from './diagrams.ts'
import { useUi } from './ui.ts'

/*
 * Opening a team link at startup: the saved Firebase session may not be back yet. The person is told to sign in, not
 * that their sign-in is too old — unless a token was sent and the service said 401.
 */

const MODEL = { version: 1, blocks: [], connections: [] }

function auth(over: Partial<AuthApi> = {}): AuthApi {
  return {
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
  }
}

describe('a team link at startup', () => {
  beforeEach(() => {
    shareServiceIs('https://share.example')
    useUi.setState({ toasts: [] })
  })

  it('says to sign in when there is no token yet, not that the sign-in is too old', async () => {
    firebaseAuthIs(auth({ current: () => null, idToken: async () => null }))
    const toasts: { message: string }[] = []
    useUi.subscribe((state) => {
      toasts.push(...state.toasts.map((one) => ({ message: one.message })))
    })

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})

    const said = toasts.map((one) => one.message).join(' ')
    expect(said).toContain('Sign in to open this team link')
    expect(said).not.toContain('too old')
  })

  it('opens when a token is there, and never says the sign-in is too old', async () => {
    const session: { token: string | null } = { token: 'token' }
    firebaseAuthIs(
      auth({
        current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
        idToken: async () => session.token,
      }),
    )
    const opened: string[] = []
    useUi.subscribe((state) => {
      for (const one of state.toasts) opened.push(one.message)
    })
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).includes('/s/')) {
        expect(String(init.headers?.Authorization ?? (init.headers as Record<string, string>)?.authorization)).toContain('token')
        return new Response(JSON.stringify({ diagram: MODEL, expiresAt: '2099-01-01T00:00:00.000Z', title: 'T' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})

    expect(opened.join(' ')).not.toContain('too old')
    expect(opened.join(' ')).not.toContain('Sign in to open')
  })

  it('says the sign-in is too old only when a token was sent and the service said 401', async () => {
    firebaseAuthIs(auth({ idToken: async () => 'token' }))
    const opened: string[] = []
    useUi.subscribe((state) => {
      for (const one of state.toasts) opened.push(one.message)
    })
    shareFetchIs((async () => new Response(JSON.stringify({ error: 'word' }), { status: 401 })) as unknown as typeof fetch)

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})

    expect(opened.join(' ')).toContain('too old')
  })
})
