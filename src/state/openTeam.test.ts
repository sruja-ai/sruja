import { beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { githubSignInIs } from '../io/githubSignIn.ts'
import { signInErrorFor } from '../io/signInErrorFor.ts'
import { useDiagrams } from './diagrams.ts'
import type { Toast } from './uiToasts.ts'
import { useUi } from './ui.ts'

/*
 * Opening a team link at startup: the saved Firebase session may not be back yet. The person is told to sign in, not
 * that their sign-in is too old — unless a token was sent and the service said 401.
 */

const MODEL = { version: 1, blocks: [], connections: [] }

function auth(over: Partial<AuthApi> = {}): AuthApi {
  return {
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
  }
}

describe('a team link at startup', () => {
  beforeEach(() => {
    shareServiceIs('https://share.example')
    useUi.setState({ toasts: [] })
    githubSignInIs(false)
  })

  it('says to sign in when there is no token yet, not that the sign-in is too old', async () => {
    firebaseAuthIs(auth({ current: () => null, idToken: async () => null }))
    const toasts: { message: string; action?: { label: string; run: () => void } }[] = []
    useUi.subscribe((state) => {
      toasts.length = 0
      toasts.push(...state.toasts.map((one) => ({ message: one.message, action: one.action })))
    })

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})

    const said = toasts.map((one) => one.message).join(' ')
    expect(said).toContain('Sign in to open this team link')
    expect(said).not.toContain('too old')
    expect(toasts.some((one) => one.action?.label === 'Sign in')).toBe(true)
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
        const headers = new Headers(init?.headers)
        expect(headers.get('Authorization')).toContain('token')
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

  it('signs in and retries the same link when the button is pressed', async () => {
    let signedIn = false
    let token: string | null = null
    firebaseAuthIs(
      auth({
        current: () => (signedIn ? { uid: 'user-1', email: 'a@example.com', hd: 'example.com' } : null),
        idToken: async () => token,
        signInWithGithub: async () => null,
        async signInWithGoogle() {
          signedIn = true
          token = 'token'
          return { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
        },
      }),
    )
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).includes('/s/')) {
        return new Response(JSON.stringify({ diagram: MODEL, expiresAt: '2099-01-01T00:00:00.000Z', title: 'T' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})
    const first = useUi.getState().toasts.find((one) => one.action?.label === 'Sign in')
    expect(first).toBeTruthy()
    first!.action!.run()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(signedIn).toBe(true)
  })

  it('explains a sign-in that did not finish and keeps offering it, also after the window is closed', async () => {
    const signIn = vi.fn<AuthApi['signInWithGoogle']>().mockRejectedValueOnce(signInErrorFor('popup-blocked', 'google')).mockResolvedValueOnce(null)
    firebaseAuthIs(auth({ current: () => null, idToken: async () => null, signInWithGoogle: signIn }))
    // The toast is dismissed by its button, as in the app.
    const pressSignIn = () => {
      const [toast] = useUi.getState().toasts
      useUi.setState({ toasts: [] })
      toast!.action!.run()
    }
    const messages = () => useUi.getState().toasts.map((toast) => toast.message)

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})
    pressSignIn()
    await vi.waitFor(() => expect(messages()).toEqual([expect.stringContaining('Your browser blocked')]))
    pressSignIn()
    await vi.waitFor(() => expect(messages()).toEqual(['Sign in to open this team link.']))
    expect(signIn).toHaveBeenCalledTimes(2)
  })

  it('offers GitHub as well once the service says it accepts it', async () => {
    githubSignInIs(null)
    shareFetchIs(async () => Response.json({ turnstile: null, maxBytes: 1, days: 30, githubSignIn: true }))
    firebaseAuthIs(auth({ current: () => null, idToken: async () => null }))
    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})
    await vi.waitFor(() => expect(useUi.getState().toasts.map((toast) => [toast.message, toast.action?.label, toast.otherAction?.label])).toEqual([
      ['Sign in to open this team link. Sruja reads your GitHub email address, even if it is private.', 'Sign in with Google', 'Sign in with GitHub'],
    ]))
  })

  it('tells a GitHub account that a Workspace link needs Google, and opens it after that sign-in', async () => {
    githubSignInIs(true)
    let isGoogle = false
    firebaseAuthIs(auth({
      current: () => (isGoogle ? { uid: 'one', email: null, hd: 'example.com' } : { uid: 'one', email: null, hd: null, provider: 'github', personalGithub: true }),
      idToken: async () => (isGoogle ? 'google' : 'github'),
      signInWithGoogle: async () => {
        isGoogle = true
        return { uid: 'one', email: null, hd: 'example.com' }
      },
    }))
    const tokens: (string | null)[] = []
    shareFetchIs(async (_url, init) => {
      tokens.push(new Headers(init?.headers).get('Authorization'))
      return isGoogle ? Response.json({ diagram: MODEL, expiresAt: '2099-01-01T00:00:00.000Z', title: 'T' }) : Response.json({ error: 'team' }, { status: 403 })
    })
    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})
    const [toast] = useUi.getState().toasts
    expect(toast).toMatchObject({ message: expect.stringContaining('Sign in with Google instead'), action: { label: 'Sign in with Google' } })
    expect(toast!.otherAction).toBeUndefined()
    toast!.action!.run()
    await vi.waitFor(() => expect(tokens).toContain('Bearer google'))
  })

  it('says a standalone build has no sign-in to give a team link, with no dead action', async () => {
    firebaseAuthIs(
      auth({
        available: false,
        current: () => null,
        idToken: async () => null,
        signInWithGithub: async () => null,
        signInWithGoogle: async () => null,
      }),
    )
    const toasts: Toast[] = []
    useUi.subscribe((state) => {
      toasts.length = 0
      toasts.push(...state.toasts)
    })

    await useDiagrams.getState().openShared({ id: 'abcdefghijklmnop', key: null }, () => {})

    const said = toasts.map((one) => one.message).join(' ')
    // The whole sentence is pinned: it is the one the standalone guide promises.
    expect(said).toContain('Team links need a sign-in, and this build has no sign-in to give.')
    expect(said).not.toContain('Sign in to open this team link')
    expect(toasts.some((one) => one.action !== undefined)).toBe(false)
    // The explanation stays until it is dismissed: opening another diagram must not wipe it.
    expect(toasts.some((one) => one.stays !== true)).toBe(false)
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
