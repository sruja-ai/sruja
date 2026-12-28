import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionDeps } from './firebaseSession.ts'

/*
 * The real callers of Google and of Firebase are tried out on stand-ins for both: who each check asks, what a good token
 * answers, and what a bad one loses. Nothing here talks to either service.
 */

const auth = {
  verifyIdToken: vi.fn(),
  getUser: vi.fn(),
  setCustomUserClaims: vi.fn(),
}
const client = { verifyIdToken: vi.fn() }

vi.mock('firebase-admin/app', () => ({ getApps: () => [], initializeApp: vi.fn() }))
vi.mock('firebase-admin/auth', () => ({ getAuth: () => auth }))
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = client.verifyIdToken } }))

beforeEach(() => {
  for (const one of [auth.verifyIdToken, auth.getUser, auth.setCustomUserClaims, client.verifyIdToken]) one.mockReset()
})

describe('the Firebase check of a session bearer token', () => {
  it('answers with who the token says, keeping the host, the time and the way they signed in', async () => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1',
      hd: 'example.com',
      hdSub: 'google-sub-1',
      auth_time: 1760000000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['google-sub-1'] } },
    })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: 'example.com', authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
    // `true` also checks the session was not revoked.
    expect(auth.verifyIdToken).toHaveBeenCalledWith('bearer', true)
  })

  it('drops hd when hdSub differs from the linked Google identity', async () => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1',
      hd: 'example.com',
      hdSub: 'workspace-sub',
      auth_time: 1760000000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['personal-sub'] } },
    })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
    expect(said).not.toHaveProperty('needsSession')
  })

  it('flags missing hdSub with needsSession so legacy users refresh their session', async () => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1',
      hd: 'example.com',
      auth_time: 1760000000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['google-sub-1'] } },
    })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, needsSession: true, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
  })

  it.each([
    ['missing google identity', { hd: 'example.com', hdSub: 'google-sub-1', firebase: { sign_in_provider: 'google.com' } }],
    ['multiple google identities', { hd: 'example.com', hdSub: 'workspace-sub', firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['workspace-sub', 'personal-sub'] } } }],
  ])('drops hd without needsSession when %s', async (_case, claims) => {
    auth.verifyIdToken.mockResolvedValue({ uid: 'user-1', auth_time: 1760000000, ...claims })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
    expect(said).not.toHaveProperty('needsSession')
  })

  it('keeps personalGoogle when personalGoogleSub matches the linked Google identity', async () => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1',
      personalGoogle: true,
      personalGoogleSub: 'personal-sub',
      auth_time: 1760000000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['personal-sub'] } },
    })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, personalGoogle: true, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
  })

  it('omits personalGoogle when personalGoogleSub differs from the linked Google identity', async () => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1',
      personalGoogle: true,
      personalGoogleSub: 'personal-sub',
      auth_time: 1760000000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['other-sub'] } },
    })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
    expect(said).not.toHaveProperty('personalGoogle')
    expect(said).not.toHaveProperty('needsSession')
  })

  it('flags missing personalGoogleSub with needsSession so legacy users refresh their session', async () => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1',
      personalGoogle: true,
      auth_time: 1760000000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['personal-sub'] } },
    })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, needsSession: true, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
    expect(said).not.toHaveProperty('personalGoogle')
  })

  it.each([
    ['missing google identity', { personalGoogle: true, personalGoogleSub: 'personal-sub', firebase: { sign_in_provider: 'google.com' } }],
    ['multiple google identities', { personalGoogle: true, personalGoogleSub: 'personal-sub', firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['personal-sub', 'other-sub'] } } }],
  ])('omits personalGoogle without needsSession when %s', async (_case, claims) => {
    auth.verifyIdToken.mockResolvedValue({ uid: 'user-1', auth_time: 1760000000, ...claims })

    const said = await sessionDeps('client-id').verifyFirebase('bearer')

    expect(said).toEqual({ uid: 'user-1', hd: undefined, authTime: 1760000000, signInProvider: 'google.com', email: undefined, emailVerified: false })
    expect(said).not.toHaveProperty('personalGoogle')
    expect(said).not.toHaveProperty('needsSession')
  })

  it('answers with nothing when the account is gone or the token is not good', async () => {
    auth.verifyIdToken.mockRejectedValue(new Error('disabled'))

    expect(await sessionDeps('client-id').verifyFirebase('bearer')).toBeNull()
  })
})

describe('the Google check of a Drive token', () => {
  it('answers with the account and its host, the audience the Drive client asked for', async () => {
    client.verifyIdToken.mockResolvedValue({ getPayload: () => ({ sub: 'google-sub-1', hd: 'example.com' }) })

    expect(await sessionDeps('client-id').verifyGoogle('google-token')).toEqual({ sub: 'google-sub-1', hd: 'example.com' })
    expect(client.verifyIdToken).toHaveBeenCalledWith({ idToken: 'google-token', audience: 'client-id' })
  })

  it('answers with nothing when the token carries no account', async () => {
    client.verifyIdToken.mockResolvedValue({ getPayload: () => null })

    expect(await sessionDeps('client-id').verifyGoogle('google-token')).toBeNull()
  })
})

describe('reading a user and writing its claims', () => {
  it('says what providers the user has and what claims are written', async () => {
    auth.getUser.mockResolvedValue({
      providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }, {}],
      customClaims: { teams: ['team-1'] },
    })

    expect(await sessionDeps('client-id').findUser('user-1')).toEqual({
      providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }, { providerId: undefined, uid: undefined }],
      customClaims: { teams: ['team-1'] },
    })
  })

  it('answers with nothing when the user cannot be read', async () => {
    auth.getUser.mockRejectedValue(new Error('no such user'))

    expect(await sessionDeps('client-id').findUser('user-1')).toBeNull()
  })

  it('writes the claims the session decided on', async () => {
    await sessionDeps('client-id').setCustomClaims('user-1', { teams: ['team-1'] })

    expect(auth.setCustomUserClaims).toHaveBeenCalledWith('user-1', { teams: ['team-1'] })
  })
})

it('requires the current verified Firebase primary address for a Teams recipient', async () => {
  const verify = sessionDeps('client-id').verifyTeamsRecipientAddress
  auth.getUser.mockResolvedValue({ email: 'Ben@example.com', emailVerified: true, disabled: false })
  expect(await verify('ben', 'ben@example.com')).toBe(true)
  expect(auth.getUser).toHaveBeenCalledWith('ben')
  auth.getUser.mockResolvedValue({ email: 'renamed@example.com', emailVerified: true, disabled: false })
  expect(await verify('ben', 'ben@example.com')).toBe(false)
  auth.getUser.mockResolvedValue({ email: 'ben@example.com', emailVerified: false, disabled: false })
  expect(await verify('ben', 'ben@example.com')).toBe(false)
  auth.getUser.mockResolvedValue({ email: 'ben@example.com', emailVerified: true, disabled: true })
  expect(await verify('ben', 'ben@example.com')).toBe(false)
})
