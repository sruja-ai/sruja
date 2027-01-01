import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promiseGate } from '../testing/promiseGate.ts'
import { ownerOf } from './firebaseAuth.ts'
import type { SignedIn } from './firebaseAuth.ts'

function account(uid = 'one', claims: Record<string, unknown> = {}) {
  return {
    uid,
    email: uid + '@example.org',
    getIdToken: vi.fn(async (force?: boolean) => force ? 'refreshed' : 'firebase-id'),
    getIdTokenResult: vi.fn(async () => ({ claims })),
  }
}

type User = ReturnType<typeof account>

const config = { apiKey: 'test-key', authDomain: 'auth.example.org', projectId: 'test-project' }
const request = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubEnv('VITE_FIREBASE_API_KEY', config.apiKey)
  vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', config.authDomain)
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', config.projectId)
  vi.stubEnv('VITE_SHARE_SERVICE', 'https://share.example.org')
  vi.stubGlobal('fetch', request.mockReset())
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  })
})

afterEach(() => {
  vi.doUnmock('firebase/app')
  vi.doUnmock('firebase/auth')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

// Reload only the adapter between visits. The simulated browser storage survives.
async function visit(user = account(), restored: User | null = null) {
  vi.resetModules()
  const app = {}
  const initializeApp = vi.fn(() => app)
  const getApp = vi.fn(() => app)
  vi.doMock('firebase/app', () => ({ initializeApp, getApp, getApps: () => restored ? [app] : [] }))
  let ready = false
  const auth = {
    currentUser: null as User | null,
    async authStateReady() {
      if (!ready) auth.currentUser = restored
      ready = true
    },
    onIdTokenChanged: vi.fn<(notify: (next: User | null) => void) => void>(),
  }
  const popup = vi.fn(async () => {
    auth.currentUser = user
    return { user }
  })
  const credential = vi.fn<() => { idToken: string } | null>(() => ({ idToken: 'google-id' }))
  const githubCredential = vi.fn<() => { accessToken: string } | null>(() => ({ accessToken: 'github-access' }))
  const setCustomParameters = vi.fn()
  const addScope = vi.fn()
  const signOut = vi.fn(async () => { auth.currentUser = null })
  const signInWithCredential = vi.fn(async () => {
    auth.currentUser = user
    return { user }
  })
  vi.doMock('firebase/auth', () => ({
    getAuth: () => auth,
    GoogleAuthProvider: class {
      setCustomParameters = setCustomParameters
      static credentialFromResult = credential
    },
    GithubAuthProvider: class {
      static credentialFromResult = githubCredential
      static credentialFromError = () => githubCredential()
      addScope = addScope
    },
    signInWithPopup: popup,
    signOut,
    signInWithCredential,
  }))
  const { firebaseAuth } = await import('./firebaseAuth.ts')
  return { api: firebaseAuth(), auth, initializeApp, getApp, popup, credential, setCustomParameters, addScope, signOut, signInWithCredential }
}

it('prepares sign-in once without opening a popup or requesting a session', async () => {
  const { api, initializeApp, popup } = await visit()
  expect(initializeApp).not.toHaveBeenCalled()
  await Promise.all([api.prepareSignIn!(), api.prepareSignIn!()])
  expect(initializeApp).toHaveBeenCalledOnce()
  expect(popup).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
  expect(api.current()).toBeNull()
})

it('keeps Firebase unloaded for an incomplete configuration', async () => {
  vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', undefined)
  const { api, initializeApp } = await visit()
  expect(api.available).toBe(false)
  const heard = vi.fn()
  const stop = api.whenChanged(heard)
  stop()
  expect(heard).not.toHaveBeenCalled()
  expect(api.current()).toBeNull()
  expect(await api.signInWithGoogle()).toBeNull()
  expect(await api.idToken()).toBeNull()
  await api.signOut()
  expect(initializeApp).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
})

it('confirms the Google credential with the Firebase token, then refreshes the claim before publishing', async () => {
  const user = account()
  const { api, initializeApp, setCustomParameters, popup } = await visit(user)
  expect(api.available).toBe(true)
  expect(initializeApp).not.toHaveBeenCalled()
  request.mockResolvedValue(Response.json({ uid: user.uid, hd: 'example.org' }))
  const result = await api.signInWithGoogle()
  expect(setCustomParameters).toHaveBeenCalledExactlyOnceWith({ prompt: 'select_account' })
  expect(setCustomParameters).toHaveBeenCalledBefore(popup)
  expect(initializeApp).toHaveBeenCalledExactlyOnceWith(config)
  expect(request).toHaveBeenCalledExactlyOnceWith('https://share.example.org/me/session', {
    method: 'POST',
    headers: { Authorization: 'Bearer firebase-id', 'Content-Type': 'application/json' },
    body: JSON.stringify({ googleIdToken: 'google-id' }),
    signal: expect.any(AbortSignal),
  })
  expect(user.getIdToken.mock.calls).toEqual([[], [true]])
  expect(user.getIdToken.mock.invocationCallOrder[1]).toBeGreaterThan(request.mock.invocationCallOrder[0]!)
  expect(user.getIdTokenResult.mock.invocationCallOrder.at(-1)).toBeGreaterThan(user.getIdToken.mock.invocationCallOrder[1]!)
  expect(result).toEqual({ uid: user.uid, email: user.email, hd: 'example.org' })
  expect(api.current()).toEqual(result)
})

it('keeps a failed session unconfirmed through reload, then clears the note on retry', async () => {
  const user = account()
  const failed = { uid: user.uid, email: user.email, hd: null, sessionFailed: true }
  request.mockRejectedValueOnce(new Error('offline'))
  const first = await visit(user)
  expect(await first.api.signInWithGoogle()).toEqual(failed)
  expect(user.getIdToken.mock.calls).toEqual([[]])

  const next = await visit(user, user)
  await next.api.idToken()
  expect(next.api.current()).toEqual(failed)
  request.mockResolvedValue(Response.json({ uid: user.uid, hd: null }))
  const personal = { uid: user.uid, email: user.email, hd: null }
  expect(await next.api.signInWithGoogle()).toEqual(personal)
  const last = await visit(user, user)
  await last.api.idToken()
  expect(last.api.current()).toEqual(personal)
})

it('waits for restoration, shares initialization and stops notifying an unsubscribed listener', async () => {
  const user = account('two', { hd: 'example.org' })
  const { api, auth, getApp, initializeApp } = await visit(user, user)
  const changed = vi.fn<(who: SignedIn | null) => void>()
  const stop = api.whenChanged(changed)
  expect(changed).toHaveBeenCalledWith(null)
  expect(await Promise.all([api.idToken(), api.idToken(true)])).toEqual(['firebase-id', 'refreshed'])
  expect(getApp).toHaveBeenCalledOnce()
  expect(initializeApp).not.toHaveBeenCalled()
  expect(auth.onIdTokenChanged).toHaveBeenCalledOnce()
  expect(changed).toHaveBeenLastCalledWith({ uid: user.uid, email: user.email, hd: 'example.org' })
  stop()
  changed.mockClear()
  auth.currentUser = null
  auth.onIdTokenChanged.mock.calls[0]![0](null)
  await vi.waitFor(() => expect(api.current()).toBeNull())
  expect(await api.idToken()).toBeNull()
  expect(changed).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
})

it('clears an unconfirmed sign-in on sign-out, including after another visit', async () => {
  const user = account('one', { hd: '' })
  request.mockResolvedValue(Response.json({ error: 'no-session' }, { status: 403 }))
  const { api, auth, signOut } = await visit(user)
  expect(await api.signInWithGoogle()).toMatchObject({ sessionFailed: true })
  await api.signOut()
  expect(signOut).toHaveBeenCalledExactlyOnceWith(auth)
  expect(api.current()).toBeNull()
  expect(await api.idToken()).toBeNull()
  const next = await visit(user, user)
  await next.api.idToken()
  expect(next.api.current()).toEqual({ uid: user.uid, email: user.email, hd: null })
})

it('does not post a session when the popup is closed or supplies no Google credential', async () => {
  const user = account()
  const { api, popup, credential } = await visit(user)
  popup.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' })
  expect(await api.signInWithGoogle()).toBeNull()
  expect(api.current()).toBeNull()
  credential.mockReturnValueOnce(null)
  user.getIdTokenResult.mockRejectedValueOnce(new Error('claims unavailable'))
  expect(await api.signInWithGoogle()).toEqual({ uid: user.uid, email: user.email, hd: null, provider: 'unknown', sessionFailed: true })
  expect(request).not.toHaveBeenCalled()
})

it.each([
  ['auth/popup-blocked', undefined, 'popup-blocked'],
  ['auth/network-request-failed', undefined, 'no-connection'],
  // What Firebase throws when Google's script does not load, as it does offline.
  ['auth/internal-error', { type: 'error' }, 'no-connection'],
  ['auth/internal-error', undefined, 'unknown'],
  ['auth/unauthorized-domain', undefined, 'unknown'],
])('throws for %s with %o as %s, and signs in on the next try', async (code, customData, reason) => {
  const user = account()
  const { api, popup, credential } = await visit(user)
  popup.mockRejectedValueOnce({ code, customData })
  await expect(api.signInWithGoogle()).rejects.toMatchObject({ name: 'SignInError', reason })
  expect(api.current()).toBeNull()
  expect(request).not.toHaveBeenCalled()
  credential.mockReturnValueOnce(null)
  expect(await api.signInWithGoogle()).toMatchObject({ uid: user.uid })
})

it.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'])('returns null for %s', async (code) => {
  const { api, popup } = await visit()
  popup.mockRejectedValueOnce({ code })
  expect(await api.signInWithGoogle()).toBeNull()
})

it('reports no connection when Firebase does not load, and loads it again on the next try', async () => {
  const user = account()
  const { api, initializeApp, popup, credential } = await visit(user)
  initializeApp.mockImplementationOnce(() => { throw new Error('not loaded') })
  await expect(api.signInWithGoogle()).rejects.toMatchObject({ reason: 'no-connection' })
  expect(popup).not.toHaveBeenCalled()
  credential.mockReturnValueOnce(null)
  expect(await api.signInWithGoogle()).toMatchObject({ uid: user.uid })
})

it('keeps the person and the Workspace note when a sign-out does not go through', async () => {
  const user = account()
  request.mockResolvedValue(Response.json({ error: 'no-session' }, { status: 403 }))
  const { api, signOut } = await visit(user)
  await api.signInWithGoogle()
  signOut.mockRejectedValueOnce(new Error('storage'))
  await expect(api.signOut()).rejects.toThrow('storage')
  expect(api.current()).toMatchObject({ uid: user.uid, sessionFailed: true })
})

describe('a GitHub sign-in', () => {
  const byGithub = { firebase: { sign_in_provider: 'github.com' } }
  const confirmed = { ...byGithub, githubSub: '42', githubEmail: 'ana@mail.example', githubCheckedAt: 1 }

  it('sends the access token once, and keeps it nowhere', async () => {
    const user = account('one', confirmed)
    const { api, addScope } = await visit(user)
    request.mockResolvedValue(Response.json({ uid: user.uid, hd: null }))
    const result = await api.signInWithGithub()
    expect(addScope).toHaveBeenCalledExactlyOnceWith('user:email')
    expect(request).toHaveBeenCalledExactlyOnceWith('https://share.example.org/me/session', {
      method: 'POST',
      headers: { Authorization: 'Bearer firebase-id', 'Content-Type': 'application/json' },
      body: JSON.stringify({ githubAccessToken: 'github-access' }),
      signal: expect.any(AbortSignal),
    })
    expect(user.getIdToken.mock.calls).toEqual([[], [true]])
    expect(result).toEqual({ uid: 'one', email: 'ana@mail.example', hd: null, provider: 'github', personalGithub: true })
    expect(JSON.stringify(result)).not.toContain('github-access')
    expect(localStorage.getItem('sruja:auth:unsure')).toBeNull()
  })

  it('ignores the Google claims of the same user, after a reload too', async () => {
    const user = account('one', { ...confirmed, hd: 'example.org', hdSub: 'g', personalGoogle: true })
    const { api } = await visit(user, user)
    await api.idToken()
    expect(api.current()).toEqual({ uid: 'one', email: 'ana@mail.example', hd: null, provider: 'github', personalGithub: true })
  })

  it('ignores the GitHub claims of the same user after a Google sign-in', async () => {
    const user = account('one', { ...confirmed, firebase: { sign_in_provider: 'google.com' }, personalGoogle: true })
    const { api } = await visit(user, user)
    await api.idToken()
    expect(api.current()).toEqual({ uid: 'one', email: user.email, hd: null, personalGoogle: true })
  })

  it.each([
    ['without a number', { ...confirmed, githubSub: undefined }],
    ['without an address', { ...confirmed, githubEmail: undefined }],
    ['without a time', { ...confirmed, githubCheckedAt: undefined }],
  ])('is not a confirmed account %s', async (_label, claims) => {
    const user = account('one', claims)
    const { api } = await visit(user, user)
    await api.idToken()
    expect(api.current()).toMatchObject({ provider: 'github', sessionFailed: true })
    expect(api.current()).not.toHaveProperty('personalGithub')
  })

  it('stays unconfirmed when the service refuses it, even with older claims', async () => {
    request.mockResolvedValue(Response.json({ error: 'word' }, { status: 403 }))
    const user = account('one', confirmed)
    const { api, signOut } = await visit(user)
    expect(await api.signInWithGithub()).toEqual({ uid: 'one', email: 'ana@mail.example', hd: null, provider: 'github', sessionFailed: true })
    expect(signOut).not.toHaveBeenCalled()
  })

  it('signs out an account without a verified address, which is never shown as signed in', async () => {
    request.mockResolvedValue(Response.json({ error: 'email' }, { status: 403 }))
    const user = account('one', byGithub)
    const { api, auth, popup, signOut } = await visit(user)
    const changed = vi.fn<(who: SignedIn | null) => void>()
    api.whenChanged(changed)
    popup.mockImplementationOnce(async () => {
      auth.currentUser = user
      auth.onIdTokenChanged.mock.calls[0]![0](user)
      return { user }
    })
    await expect(api.signInWithGithub()).rejects.toMatchObject({ reason: 'unverified-email', provider: 'github' })
    expect(signOut).toHaveBeenCalledOnce()
    expect(auth.currentUser).toBeNull()
    expect(changed.mock.calls.every(([who]) => who === null)).toBe(true)
  })

  /** Visits with a GitHub sign-in that Firebase refuses, because its address already signs in with Google. */
  async function refusedByFirebase(answerToJoin: () => Response | Promise<Response>) {
    const visited = await visit(account('one', confirmed))
    await visited.api.idToken()
    visited.popup.mockRejectedValueOnce({ code: 'auth/account-exists-with-different-credential' })
    request.mockImplementation(async (_url, init) => new Headers(init!.headers).has('Authorization') ? Response.json({ uid: 'one', hd: null }) : answerToJoin())
    return visited
  }

  it('joins GitHub to the Google account with the same address, and signs in without a second window', async () => {
    const { api, auth, popup, signInWithCredential } = await refusedByFirebase(() => Response.json({ joined: true }))
    expect(ownerOf(await api.signInWithGithub())).toBe('one null github')
    expect(popup).toHaveBeenCalledOnce()
    expect(signInWithCredential).toHaveBeenCalledExactlyOnceWith(auth, { accessToken: 'github-access' })
    // The first request joins the accounts, and the second confirms the sign-in like any other.
    expect(request.mock.calls.map(([, init]) => [new Headers(init!.headers).get('Authorization'), init!.body])).toEqual([
      [null, JSON.stringify({ githubAccessToken: 'github-access' })],
      ['Bearer firebase-id', JSON.stringify({ githubAccessToken: 'github-access' })],
    ])
  })

  it.each([
    ['refuses', () => Response.json({ error: 'word' }, { status: 401 }), 'use-google'],
    ['cannot be reached', () => Promise.reject(new Error('offline')), 'use-google'],
    ['says the address is not verified', () => Response.json({ error: 'email' }, { status: 403 }), 'unverified-email'],
  ] as const)('signs nobody in when the service %s', async (_label, answer, reason) => {
    const { api, signInWithCredential } = await refusedByFirebase(answer)
    await expect(api.signInWithGithub()).rejects.toMatchObject({ reason, provider: 'github' })
    expect(signInWithCredential).not.toHaveBeenCalled()
    expect(api.current()).toBeNull()
  })

  it('leaves the account of another tab alone when it signed in while the accounts were joined', async () => {
    const { api, auth, signInWithCredential } = await refusedByFirebase(() => {
      auth.currentUser = account('two', googleClaims)
      return Response.json({ joined: true })
    })
    await expect(api.signInWithGithub()).rejects.toMatchObject({ reason: 'use-google' })
    expect(signInWithCredential).not.toHaveBeenCalled()
    expect(ownerOf(api.current())).toBe('two example.org')
  })

  it('returns null for a closed window and names GitHub in other errors', async () => {
    const { api, popup } = await visit()
    popup.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' })
    expect(await api.signInWithGithub()).toBeNull()
    popup.mockRejectedValueOnce({ code: 'auth/popup-blocked' })
    await expect(api.signInWithGithub()).rejects.toMatchObject({ reason: 'popup-blocked', provider: 'github' })
  })

  it('tells who is signed in when the connection is lost after the window closed', async () => {
    const user = account('one', byGithub)
    user.getIdToken.mockRejectedValueOnce({ code: 'auth/network-request-failed' })
    const { api } = await visit(user)
    await expect(api.signInWithGithub()).rejects.toMatchObject({ reason: 'no-connection' })
    expect(api.current()).toMatchObject({ uid: 'one', provider: 'github', sessionFailed: true })
  })

  const googleClaims = { firebase: { sign_in_provider: 'google.com' }, hd: 'example.org' }
  const providerOf = (told: SignedIn | null) => told && (told.provider ?? 'google')

  /** Restores a session with `claims`, and returns the calls a listener gets after that. */
  async function restored(claims: Record<string, unknown>) {
    const user = account('one', claims)
    const visited = await visit(user, user)
    await visited.api.idToken()
    const changed = vi.fn<(who: SignedIn | null) => void>()
    visited.api.whenChanged(changed)
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
    changed.mockClear()
    const tokenChanged = () => visited.auth.onIdTokenChanged.mock.calls[0]![0](user)
    return { ...visited, user, changed, tokenChanged }
  }

  it.each([
    ['Google to GitHub', googleClaims, confirmed, 'github'],
    ['GitHub to Google', confirmed, googleClaims, 'google'],
  ] as const)('tells once of the same uid going from %s, here and in another tab', async (_label, before, after, provider) => {
    request.mockImplementation(async () => Response.json({ uid: 'one', hd: provider === 'google' ? 'example.org' : null }))
    const here = await restored(before)
    here.user.getIdTokenResult.mockResolvedValue({ claims: after })
    await (provider === 'github' ? here.api.signInWithGithub() : here.api.signInWithGoogle())
    expect(here.changed.mock.calls.map(([told]) => providerOf(told))).toEqual([provider])

    const otherTab = await restored(before)
    const earlier = ownerOf(otherTab.api.current())
    otherTab.user.getIdTokenResult.mockResolvedValue({ claims: after })
    otherTab.tokenChanged()
    await vi.waitFor(() => expect(otherTab.changed).toHaveBeenCalledOnce())
    expect(providerOf(otherTab.api.current())).toBe(provider)
    expect(ownerOf(otherTab.api.current())).not.toBe(earlier)
  })

  it.each([['Google', googleClaims], ['GitHub', confirmed]])('says when both providers open the account, after a %s sign-in', async (_label, claims) => {
    const withIdentities = (identities: Record<string, string[]>) => ({ ...claims, firebase: { ...claims.firebase, identities } })
    const one = await restored(withIdentities({ 'google.com': ['1'], email: ['ana@example.org'] }))
    expect(one.api.current()).not.toHaveProperty('hasBothProviders')
    const both = await restored(withIdentities({ 'google.com': ['1'], 'github.com': ['2'] }))
    expect(both.api.current()).toMatchObject({ hasBothProviders: true })
  })

  it('tells nothing for a token refresh that changes nothing', async () => {
    const { user, changed, tokenChanged, api } = await restored(googleClaims)
    tokenChanged()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(user.getIdTokenResult.mock.calls.length).toBeGreaterThan(1)
    expect(changed).not.toHaveBeenCalled()
    expect(api.current()).toMatchObject({ hd: 'example.org' })
  })

  it.each([['Google', googleClaims], ['GitHub', confirmed]])('keeps nothing of a %s sign-in when the claims cannot be read, until they can', async (_label, claims) => {
    const { user, tokenChanged, api } = await restored(claims)
    const before = api.current()
    user.getIdTokenResult.mockRejectedValueOnce(new Error('claims unavailable'))
    tokenChanged()
    await vi.waitFor(() => expect(api.current()).toEqual({ uid: 'one', email: user.email, hd: null, provider: 'unknown', sessionFailed: true }))
    expect(ownerOf(api.current())).not.toBe(ownerOf(before))
    tokenChanged()
    await vi.waitFor(() => expect(api.current()).toEqual(before))
  })

  it.each(['older first', 'newer first'])('publishes only the newest of two reads that end %s', async (order) => {
    const { user, tokenChanged, api, changed } = await restored(googleClaims)
    const [older, newer] = [promiseGate(), promiseGate()]
    user.getIdTokenResult.mockImplementationOnce(() => older.promise.then(() => ({ claims: { ...googleClaims, hd: 'older.example' } })))
    user.getIdTokenResult.mockImplementationOnce(() => newer.promise.then(() => ({ claims: confirmed })))
    tokenChanged()
    tokenChanged()
    for (const gate of order === 'older first' ? [older, newer] : [newer, older]) {
      gate.resolve()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(changed.mock.calls.map(([told]) => providerOf(told))).toEqual(['github'])
    expect(providerOf(api.current())).toBe('github')
  })

  /** Starts a sign-in whose session answer waits, once the provider's window has closed. */
  async function waitingForSession(provider: 'google' | 'github', restoredUser: User | null = null) {
    const user = account('one', provider === 'github' ? confirmed : googleClaims)
    const visited = await visit(user, restoredUser)
    await visited.api.idToken()
    const answer = promiseGate()
    let reply = () => Response.json({ uid: 'one', hd: provider === 'google' ? 'example.org' : null })
    request.mockImplementation(async () => { await answer.promise; return reply() })
    const result = provider === 'github' ? visited.api.signInWithGithub() : visited.api.signInWithGoogle()
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    const replaceWith = (next: User | null) => {
      visited.auth.currentUser = next
      visited.auth.onIdTokenChanged.mock.calls[0]![0](next)
    }
    const refuse = () => { reply = () => Response.json({ error: 'email' }, { status: 403 }) }
    return { ...visited, user, answer, result, replaceWith, refuse }
  }

  it.each(['google', 'github'] as const)('stays signed out when another tab signs out while the service confirms a %s sign-in', async (provider) => {
    const before = account('zero', googleClaims)
    const { api, answer, result, replaceWith } = await waitingForSession(provider, before)
    replaceWith(null)
    await vi.waitFor(() => expect(api.current()).toBeNull())
    answer.resolve()
    expect(await result).toBeNull()
    expect(api.current()).toBeNull()
    expect(await api.idToken()).toBeNull()
  })

  it.each([
    ['another user', account('two', { firebase: googleClaims.firebase, hd: 'two.example' }), { uid: 'two', hd: 'two.example' }],
    ['the same uid with GitHub', account('one', confirmed), { uid: 'one', provider: 'github', hd: null, personalGithub: true }],
  ])('publishes %s when it replaced the sign-in, and returns null', async (_label, next, expected) => {
    const { api, answer, result, replaceWith } = await waitingForSession('google')
    replaceWith(next)
    answer.resolve()
    expect(await result).toBeNull()
    expect(api.current()).toMatchObject(expected)
    expect(api.current()).not.toHaveProperty('sessionFailed')
  })

  it.each([
    ['another user', account('two', { firebase: googleClaims.firebase, hd: 'two.example' }), { uid: 'two', hd: 'two.example' }],
    ['the same uid with GitHub', account('one', confirmed), { uid: 'one', provider: 'github', hd: null, personalGithub: true }],
  ])('publishes %s when it arrives during the last read of the sign-in', async (_label, next, expected) => {
    const { api, user, answer, result, replaceWith } = await waitingForSession('google')
    const lastRead = promiseGate()
    const readsBefore = user.getIdTokenResult.mock.calls.length
    // The first read checks that this sign-in is still the current one. The second is the one that is published.
    user.getIdTokenResult.mockResolvedValueOnce({ claims: googleClaims })
    user.getIdTokenResult.mockImplementationOnce(() => lastRead.promise.then(() => ({ claims: googleClaims })))
    answer.resolve()
    await vi.waitFor(() => expect(user.getIdTokenResult).toHaveBeenCalledTimes(readsBefore + 2))
    replaceWith(next)
    lastRead.resolve()
    expect(await result).toBeNull()
    expect(api.current()).toMatchObject(expected)
    expect(await api.idToken()).toBe(await next.getIdToken())
  })

  it('does not sign out the Google sign-in that replaced a refused GitHub one', async () => {
    const { api, answer, result, replaceWith, refuse, signOut } = await waitingForSession('github')
    refuse()
    replaceWith(account('one', googleClaims))
    answer.resolve()
    expect(await result).toBeNull()
    expect(signOut).not.toHaveBeenCalled()
    expect(ownerOf(api.current())).toBe('one example.org')
  })

  it.each(['one', 'two'])('does not sign out Google user %s who replaced a refused GitHub one while its claims were read', async (uid) => {
    const { api, user, answer, result, replaceWith, refuse, signOut } = await waitingForSession('github')
    const claimsRead = promiseGate()
    const readsBefore = user.getIdTokenResult.mock.calls.length
    user.getIdTokenResult.mockImplementationOnce(() => claimsRead.promise.then(() => ({ claims: confirmed })))
    refuse()
    answer.resolve()
    await vi.waitFor(() => expect(user.getIdTokenResult).toHaveBeenCalledTimes(readsBefore + 1))
    replaceWith(account(uid, googleClaims))
    claimsRead.resolve()
    expect(await result).toBeNull()
    expect(signOut).not.toHaveBeenCalled()
    expect(ownerOf(api.current())).toBe(`${uid} example.org`)
  })

  it('gives out no token of a new sign-in before the listeners know of it', async () => {
    const { api, answer, result } = await waitingForSession('github', account('one', googleClaims))
    const given = vi.fn<(owner: string | null) => void>()
    const token = api.idToken().then(() => given(ownerOf(api.current())))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(given).not.toHaveBeenCalled()
    expect(ownerOf(api.current())).toBe('one example.org')
    answer.resolve()
    await Promise.all([result, token])
    expect(given).toHaveBeenCalledExactlyOnceWith('one null github')
  })

  it.each([['google', { firebase: googleClaims.firebase }], ['github', byGithub]] as const)('leaves a %s account signed in and unconfirmed when the service never answers', async (provider, claims) => {
    const { api } = await visit(account('one', claims))
    await api.idToken()
    vi.useFakeTimers()
    try {
      request.mockImplementation((_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('aborted')))))
      const result = provider === 'github' ? api.signInWithGithub() : api.signInWithGoogle()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await result).toMatchObject({ uid: 'one', sessionFailed: true })
      expect(api.current()).toMatchObject({ uid: 'one', sessionFailed: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the account unconfirmed when the body of the answer never arrives', async () => {
    const { api } = await visit(account('one', byGithub))
    await api.idToken()
    vi.useFakeTimers()
    try {
      request.mockImplementation(async () => new Response(new ReadableStream()))
      const result = api.signInWithGithub()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await result).toMatchObject({ uid: 'one', sessionFailed: true })
    } finally {
      vi.useRealTimers()
    }
  })
})

it('tells of a Google sign-in once, with its Workspace', async () => {
  const user = account('one', { hd: 'example.org' })
  const { api, auth, popup } = await visit(user)
  await api.idToken()
  const changed = vi.fn<(who: SignedIn | null) => void>()
  api.whenChanged(changed)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
  changed.mockClear()
  popup.mockImplementationOnce(async () => {
    auth.currentUser = user
    auth.onIdTokenChanged.mock.calls[0]![0](user)
    return { user }
  })
  request.mockResolvedValue(Response.json({ uid: 'one', hd: 'example.org' }))
  await api.signInWithGoogle()
  expect(changed.mock.calls).toEqual([[{ uid: 'one', email: user.email, hd: 'example.org' }]])
})

it('tells of a sign-out in another tab that came while the window was open', async () => {
  const user = account('one', { hd: 'example.org' })
  const { api, auth, popup } = await visit(user, user)
  await api.idToken()
  popup.mockImplementationOnce(async () => {
    auth.currentUser = null
    auth.onIdTokenChanged.mock.calls[0]![0](null)
    throw { code: 'auth/popup-closed-by-user' }
  })
  expect(await api.signInWithGoogle()).toBeNull()
  expect(api.current()).toBeNull()
})
