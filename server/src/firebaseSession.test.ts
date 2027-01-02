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

  // Firebase keeps the first verified address on a user when another Google account is linked, so the token alone cannot
  // say whose address it is.
  it.each([
    ['the address Google confirmed for the linked account', { personalGoogle: true, personalGoogleSub: 'now-sub', googleEmail: 'ana@home.example' }, 'ana@home.example', true],
    ['the token address where the session was recorded before addresses were kept', { hd: 'work.example', hdSub: 'now-sub' }, 'ana@work.example', true],
    ['nothing when Google confirmed no address', { personalGoogle: true, personalGoogleSub: 'now-sub', googleEmail: '' }, undefined, false],
    ['nothing when the session was confirmed for another Google account', { hd: 'work.example', hdSub: 'work-sub', googleEmail: 'ana@work.example' }, undefined, false],
    ['nothing when no Google account was ever confirmed', {}, undefined, false],
  ])('trusts %s', async (_case, claims, email, emailVerified) => {
    auth.verifyIdToken.mockResolvedValue({
      uid: 'user-1', auth_time: 1760000000, email: 'ana@work.example', email_verified: true, ...claims,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['now-sub'] } },
    })

    expect(await sessionDeps('client-id').verifyFirebase('bearer')).toMatchObject({ uid: 'user-1', email, emailVerified })
  })

  it.each([
    ['the address Google confirmed', 'ana@now.example', 'now-sub', true],
    ['the first address, which Firebase keeps', 'ana@old.example', 'now-sub', false],
    ['the confirmed address of a Google account that is no longer linked', 'ana@now.example', 'later-sub', false],
  ])('takes a Teams recipient by %s: %s', async (_case, address, linked, expected) => {
    auth.getUser.mockResolvedValue({
      disabled: false, email: 'ana@old.example', emailVerified: true,
      providerData: [{ providerId: 'google.com', uid: linked }], customClaims: { hd: 'now.example', hdSub: 'now-sub', googleEmail: 'ana@now.example' },
    })
    expect(await sessionDeps('client-id').verifyTeamsRecipientAddress('user-1', address)).toBe(expected)
  })

  it('reads the address of a user, so that the notice of an added sign-in has somewhere to go', async () => {
    auth.getUser.mockResolvedValue({ email: 'ana@mail.example', emailVerified: true, providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }], customClaims: {} })
    expect(await sessionDeps('client-id').findUser('user-1')).toMatchObject({ email: 'ana@mail.example', emailVerified: true })
  })

  it.each([[true, 'ana@mail.example'], [false, undefined]])('gives the address of a Google ID token only when Google verified it (%s)', async (email_verified, email) => {
    client.verifyIdToken.mockResolvedValue({ getPayload: () => ({ sub: 'google-sub-1', email: 'ana@mail.example', email_verified }) })
    expect((await sessionDeps('client-id').verifyGoogle('token'))?.email).toBe(email)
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

it('requires the current verified Firebase primary address for a Teams recipient whose session predates kept addresses', async () => {
  const same = { providerData: [{ providerId: 'google.com', uid: 'now-sub' }], customClaims: { hd: 'example.com', hdSub: 'now-sub' } }
  const verify = sessionDeps('client-id').verifyTeamsRecipientAddress
  auth.getUser.mockResolvedValue({ ...same, email: 'Ben@example.com', emailVerified: true, disabled: false })
  expect(await verify('ben', 'ben@example.com')).toBe(true)
  expect(auth.getUser).toHaveBeenCalledWith('ben')
  auth.getUser.mockResolvedValue({ ...same, email: 'renamed@example.com', emailVerified: true, disabled: false })
  expect(await verify('ben', 'ben@example.com')).toBe(false)
  auth.getUser.mockResolvedValue({ ...same, email: 'ben@example.com', emailVerified: false, disabled: false })
  expect(await verify('ben', 'ben@example.com')).toBe(false)
  auth.getUser.mockResolvedValue({ ...same, email: 'ben@example.com', emailVerified: true, disabled: true })
  expect(await verify('ben', 'ben@example.com')).toBe(false)
  // The Google account was changed, joined by another, or never confirmed: the address may be someone's from before.
  for (const changed of [
    { providerData: [{ providerId: 'google.com', uid: 'later-sub' }] },
    { providerData: [...same.providerData, { providerId: 'google.com', uid: 'later-sub' }] },
    { customClaims: { hd: 'example.com' } },
    { customClaims: {} },
  ]) {
    auth.getUser.mockResolvedValue({ ...same, ...changed, email: 'ben@example.com', emailVerified: true, disabled: false })
    expect(await verify('ben', 'ben@example.com')).toBe(false)
  }
})

it('rejects a delegated review after Firebase revocation or when the cutoff cannot be verified', async () => {
  const same = { providerData: [{ providerId: 'google.com', uid: 'current' }],
    customClaims: { hd: 'example.com', hdSub: 'current', googleEmail: 'ben@example.com' } }
  const verify = sessionDeps('client-id').verifyTeamsRecipientAddress
  auth.getUser.mockResolvedValue({ ...same, tokensValidAfterTime: new Date(100000).toUTCString() })
  expect(await verify('ben', 'ben@example.com', 99)).toBe(false)
  expect(await verify('ben', 'ben@example.com', 101)).toBe(true)
  auth.getUser.mockResolvedValue(same)
  expect(await verify('ben', 'ben@example.com', 101)).toBe(false)
})
