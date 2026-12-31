import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { promiseGate } from '../testing/promiseGate.ts'
import type { Account } from './account.ts'

type User = { uid: string; email: string; getIdToken: () => Promise<string>; getIdTokenResult: () => Promise<{ claims: object }> }

const NOTE = 'sruja:auth:signed-in'
const user: User = { uid: 'ana', email: 'ana@example.org', getIdToken: async () => 'token', getIdTokenResult: async () => ({ claims: { hd: 'example.org' } }) }
const signedIn: Account = { state: 'signed-in', who: { uid: 'ana', email: 'ana@example.org', hd: 'example.org' } }
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

let entries: Map<string, string>
let databases: string[]
const initializeApp = vi.fn<() => object>()
let stops: (() => void)[]

beforeEach(() => {
  entries = new Map()
  databases = []
  stops = []
  initializeApp.mockReset().mockReturnValue({})
  vi.stubEnv('VITE_SHARE_SERVICE', 'https://share.example.org')
  vi.stubGlobal('fetch', async () => Response.json({ uid: 'ana', hd: 'example.org' }))
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'key')
  vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'auth.example.org')
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'project')
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  })
  vi.stubGlobal('indexedDB', { databases: async () => databases.map((name) => ({ name })) })
})

afterEach(() => {
  for (const stop of stops) stop()
  vi.doUnmock('firebase/app')
  vi.doUnmock('firebase/auth')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

/** Loads the page again with `saved` as the session Firebase kept, and collects what a follower is told. */
async function visit(saved: User | null = null, signsIn = user) {
  vi.resetModules()
  const auth = { currentUser: saved, authStateReady: async () => {}, onIdTokenChanged: () => {} }
  vi.doMock('firebase/app', () => ({ initializeApp, getApp: () => ({}), getApps: () => [] }))
  vi.doMock('firebase/auth', () => ({
    getAuth: () => auth,
    GoogleAuthProvider: class {
      setCustomParameters = vi.fn()
      static credentialFromResult = () => ({ idToken: 'google' })
    },
    GithubAuthProvider: class {
      static credentialFromResult = () => ({ accessToken: 'github' })
      addScope() {}
    },
    signInWithPopup: async () => {
      auth.currentUser = signsIn
      return { user: signsIn }
    },
    signOut: async () => { auth.currentUser = null },
  }))
  const { firebaseAuth } = await import('../io/firebaseAuth.ts')
  const { followAccount } = await import('./account.ts')
  const follow = () => {
    const told: Account[] = []
    stops.push(followAccount((account) => told.push(account)))
    return told
  }
  // The page has several followers. Each must be told.
  return { api: firebaseAuth(), told: follow(), alsoTold: follow() }
}

it('does not load Firebase for someone who never signed in, and still hears a later sign-in and sign-out', async () => {
  const { api, told, alsoTold } = await visit()
  await settle()
  expect(told).toEqual([{ state: 'signed-out' }])
  expect(alsoTold).toEqual(told)
  expect(entries.get(NOTE)).toBe('0')
  expect(initializeApp).not.toHaveBeenCalled()

  await api.signInWithGoogle()
  expect(told.at(-1)).toEqual(signedIn)
  expect(entries.get(NOTE)).toBe('1')
  await api.signOut()
  expect(told.at(-1)).toEqual({ state: 'signed-out' })
  expect(entries.get(NOTE)).toBe('0')

  initializeApp.mockClear()
  await visit()
  await settle()
  expect(initializeApp).not.toHaveBeenCalled()
})

it('never says signed out while a noted sign-in is being restored', async () => {
  entries.set(NOTE, '1')
  const { told } = await visit(user)
  expect(told).toEqual([])
  await vi.waitFor(() => expect(told.at(-1)).toEqual(signedIn))
  expect(told).not.toContainEqual({ state: 'signed-out' })
})

it('says signed out, and corrects the note, once Firebase finds that the noted session is gone', async () => {
  entries.set(NOTE, '1')
  const { told } = await visit()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ state: 'signed-out' }))
  expect(entries.get(NOTE)).toBe('0')
})

it('finds a session that was saved before the note existed', async () => {
  databases = ['firebaseLocalStorageDb']
  const { told } = await visit(user)
  await vi.waitFor(() => expect(told.at(-1)).toEqual(signedIn))
  expect(told).not.toContainEqual({ state: 'signed-out' })
  expect(entries.get(NOTE)).toBe('1')
})

it('says it could not check when Firebase cannot be loaded, and keeps the note', async () => {
  entries.set(NOTE, '1')
  initializeApp.mockImplementation(() => { throw new Error('offline') })
  const { told } = await visit(user)
  await vi.waitFor(() => expect(told).toEqual([{ state: 'unreachable' }]))
  expect(entries.get(NOTE)).toBe('1')
})

it('hears a sign-in from another tab', async () => {
  entries.set(NOTE, '0')
  const page = new EventTarget()
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page))
  const { told } = await visit(user)
  await settle()
  expect(initializeApp).not.toHaveBeenCalled()
  entries.set(NOTE, '1')
  page.dispatchEvent(Object.assign(new Event('storage'), { key: NOTE }))
  await vi.waitFor(() => expect(told.at(-1)).toEqual(signedIn))
})

it('tells nothing and notes nothing in a build without sign-in', async () => {
  vi.stubEnv('VITE_FIREBASE_API_KEY', '')
  const { told } = await visit()
  await settle()
  expect(told).toEqual([])
  expect(entries.size).toBe(0)
})

it('finds the session after a reload while the service was still confirming the sign-in', async () => {
  const { api } = await visit()
  await settle()
  const session = promiseGate()
  vi.stubGlobal('fetch', () => session.promise.then(() => Response.json({ uid: 'ana', hd: 'example.org' })))
  const signingIn = api.signInWithGoogle()
  await vi.waitFor(() => expect(entries.get(NOTE)).toBe('1'))
  const { told } = await visit(user)
  await vi.waitFor(() => expect(told.at(-1)).toEqual(signedIn))
  session.resolve()
  await signingIn
})

it('does not note a GitHub sign-in that the service refused', async () => {
  const byGithub = { ...user, getIdTokenResult: async () => ({ claims: { firebase: { sign_in_provider: 'github.com' } } }) }
  const { api } = await visit(null, byGithub)
  await settle()
  vi.stubGlobal('fetch', async () => Response.json({ error: 'email' }, { status: 403 }))
  await expect(api.signInWithGithub()).rejects.toMatchObject({ reason: 'unverified-email' })
  expect(entries.get(NOTE)).toBe('0')
})

it('clears the departing account drawing chats on sign-out and preserves guest and unrelated keys', async () => {
  entries.set(NOTE, '1')
  const session = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    get length() { return session.size },
    key: (index: number) => [...session.keys()][index] ?? null,
    getItem: (name: string) => session.get(name) ?? null,
    setItem: (name: string, value: string) => session.set(name, value),
    removeItem: (name: string) => session.delete(name),
  })
  const { api } = await visit(user)
  await vi.waitFor(() => expect(api.current()?.uid).toBe('ana'))
  const anaKey = 'sruja.drawing.v1.' + JSON.stringify(['orders', 'ana example.org'])
  const guestKey = 'sruja.drawing.v1.' + JSON.stringify(['orders', null])
  session.set(anaKey, JSON.stringify({ message: 'Private draft', turns: [], undone: [] }))
  session.set(guestKey, JSON.stringify({ message: 'Guest draft', turns: [], undone: [] }))
  session.set('other', 'keep')
  await api.signOut()
  expect(session.has(anaKey)).toBe(false)
  expect(session.get(guestKey)).toContain('Guest draft')
  expect(session.get('other')).toBe('keep')
})
