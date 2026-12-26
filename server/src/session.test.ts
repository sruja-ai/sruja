import { describe, expect, it } from 'vitest'
import { startSession } from './session.ts'
import type { SessionDeps } from './session.ts'

/*
 * The session is tried out on stand-ins for Google and Firebase: who is asked, what is checked, and whose claim is
 * written. Nothing here talks to either service.
 */

const FIREBASE_TOKEN = 'firebase-id-token'
const GOOGLE_TOKEN = 'google-id-token'

function fakeDeps(over: Partial<SessionDeps> = {}): SessionDeps & { claims: Map<string, unknown> } {
  const claims = new Map<string, unknown>()
  return {
    claims,
    verifyFirebase: async (bearer) => (bearer === FIREBASE_TOKEN ? { uid: 'user-1' } : null),
    verifyGoogle: async (token) => (token === GOOGLE_TOKEN ? { sub: 'google-sub-1', hd: 'example.com' } : null),
    findUser: async (uid) =>
      uid === 'user-1' ? { providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }, { providerId: 'phone', uid: '1' }], customClaims: {} } : null,
    setCustomClaims: async (uid, value) => {
      claims.set(uid, value)
    },
    ...over,
  }
}

const ask = (bearer: string | null, googleIdToken: string | undefined, deps = fakeDeps()) =>
  startSession({ bearer, googleIdToken }, deps)

describe('POST /me/session', () => {
  it('copies the Workspace domain onto the signed-in user', async () => {
    const deps = fakeDeps()
    const back = await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)

    expect(back).toEqual({ ok: true, value: { uid: 'user-1', hd: 'example.com' } })
    expect(deps.claims.get('user-1')).toEqual({ hd: 'example.com' })
  })

  it('leaves a personal Google account with no domain', async () => {
    const deps = fakeDeps({ verifyGoogle: async () => ({ sub: 'google-sub-1' }) })
    const back = await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)

    expect(back).toEqual({ ok: true, value: { uid: 'user-1', hd: null } })
    expect(deps.claims.get('user-1')).toEqual({})
  })

  it('refuses without a Firebase bearer or a Google token', async () => {
    expect((await ask(null, GOOGLE_TOKEN)).ok).toBe(false)
    expect((await ask(FIREBASE_TOKEN, undefined)).ok).toBe(false)
    expect((await ask('', '')).ok).toBe(false)
  })

  it('refuses a Firebase token that does not verify', async () => {
    const deps = fakeDeps({ verifyFirebase: async () => null })

    expect(await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)).toEqual({ ok: false, error: 'word' })
    expect(deps.claims.size).toBe(0)
  })

  it('refuses a Google token that does not verify', async () => {
    const deps = fakeDeps({ verifyGoogle: async () => null })

    expect(await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)).toEqual({ ok: false, error: 'word' })
    expect(deps.claims.size).toBe(0)
  })

  it('refuses a Google account that is not the one linked to this user', async () => {
    // A Google token for someone else must not move the claim, whatever the email might say.
    const deps = fakeDeps({ verifyGoogle: async () => ({ sub: 'other-google-sub', hd: 'example.com' }) })

    expect(await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)).toEqual({ ok: false, error: 'word' })
    expect(deps.claims.size).toBe(0)
  })

  it('refuses when there is no Google provider on the user', async () => {
    const deps = fakeDeps({ findUser: async () => ({ providerData: [{ providerId: 'phone', uid: '1' }] }) })

    expect(await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)).toEqual({ ok: false, error: 'word' })
    expect(deps.claims.size).toBe(0)
  })

  it('never matches by email, and never creates a user', async () => {
    let created = false
    const deps = fakeDeps({
      findUser: async (uid) => {
        if (uid !== 'user-1') created = true
        return null
      },
      setCustomClaims: async () => {
        created = true
      },
    })

    expect(await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)).toEqual({ ok: false, error: 'word' })
    expect(created).toBe(false)
  })

  it('writes the claim only on the caller', async () => {
    const deps = fakeDeps()
    await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)

    expect([...deps.claims.keys()]).toEqual(['user-1'])
  })

  it('keeps other custom claims and only moves hd', async () => {
    const deps = fakeDeps({
      findUser: async () => ({
        providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }],
        customClaims: { role: 'reviewer', hd: 'old.example' },
      }),
    })

    await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)
    expect(deps.claims.get('user-1')).toEqual({ role: 'reviewer', hd: 'example.com' })

    // A personal account clears hd and leaves the rest alone.
    deps.verifyGoogle = async () => ({ sub: 'google-sub-1' })
    await ask(FIREBASE_TOKEN, GOOGLE_TOKEN, deps)
    expect(deps.claims.get('user-1')).toEqual({ role: 'reviewer' })
  })
})

it('marks a confirmed personal sign-in only when enabled and clears it on Workspace sign-in', async () => {
  const deps = fakeDeps({ verifyGoogle: async () => ({ sub: 'google-sub-1' }) })
  await startSession({ bearer: FIREBASE_TOKEN, googleIdToken: GOOGLE_TOKEN }, deps, true)
  expect(deps.claims.get('user-1')).toEqual({ personalGoogle: true })
  const work = fakeDeps({ findUser: async () => ({ providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }], customClaims: { personalGoogle: true } }) })
  await startSession({ bearer: FIREBASE_TOKEN, googleIdToken: GOOGLE_TOKEN }, work, true)
  expect(work.claims.get('user-1')).toEqual({ hd: 'example.com' })
})

it('keeps a confirmed personal account able to manage existing links after creation is disabled', async () => {
  const deps = fakeDeps({
    verifyGoogle: async () => ({ sub: 'google-sub-1' }),
    findUser: async () => ({ providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }], customClaims: { personalGoogle: true } }),
  })
  await startSession({ bearer: FIREBASE_TOKEN, googleIdToken: GOOGLE_TOKEN }, deps, false)
  expect(deps.claims.get('user-1')).toEqual({ personalGoogle: true })
})
