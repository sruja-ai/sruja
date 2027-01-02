import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EDIT_HEADER, PERSONAL_LINK_LIMIT, PROOF_HEADER } from '../../src/io/shareProtocol.ts'
import { aFakeDb } from '../test/shareDb.ts'
import { sessionDeps } from './firebaseSession.ts'
import type { Who } from './http.ts'
import { meShares } from './routes/session.ts'
import { answer, type Env } from './service.ts'
import { startSession, type SessionDeps } from './session.ts'
import { shareRecords } from './shareRecords.ts'
import { digest } from './words.ts'

const auth = { verifyIdToken: vi.fn(), getUser: vi.fn(), setCustomUserClaims: vi.fn() }
vi.mock('firebase-admin/app', () => ({ getApps: () => [], initializeApp: vi.fn() }))
vi.mock('firebase-admin/auth', () => ({ getAuth: () => auth }))
vi.mock('google-auth-library', () => ({ OAuth2Client: class {} }))

beforeEach(() => {
  for (const one of Object.values(auth)) one.mockReset()
})

const NOW = Date.now()
const SECONDS = Math.floor(NOW / 1000)
const DAY = 86_400
const confirmed = { githubSub: '42', githubEmail: 'ana@mail.example', githubCheckedAt: SECONDS }
const linked = { providerData: [{ providerId: 'github.com', uid: '42' }], customClaims: confirmed }
const token = (over: Record<string, unknown> = {}) => ({
  uid: 'user-1', auth_time: SECONDS, email: 'claimed@firebase.example', email_verified: true,
  ...confirmed,
  firebase: { sign_in_provider: 'github.com', identities: { 'github.com': ['42'] } }, ...over,
})

describe('the Firebase check of a GitHub sign-in', () => {
  it('uses the address GitHub confirmed, never the one in the Firebase token', async () => {
    auth.verifyIdToken.mockResolvedValue(token())
    auth.getUser.mockResolvedValue(linked)
    expect(await sessionDeps('client', true).verifyFirebase('bearer')).toEqual({
      uid: 'user-1', signInProvider: 'github.com', personalGithub: true, authTime: SECONDS, email: 'ana@mail.example', emailVerified: true,
    })
  })

  it('ignores Google claims left on the same user', async () => {
    auth.verifyIdToken.mockResolvedValue(token({
      hd: 'acme.example', hdSub: 'g', personalGoogle: true, personalGoogleSub: 'g', firebase: { sign_in_provider: 'github.com', identities: { 'github.com': ['42'], 'google.com': ['g'] } },
    }))
    auth.getUser.mockResolvedValue(linked)
    const who = await sessionDeps('client', true).verifyFirebase('bearer')
    expect(who).not.toHaveProperty('hd')
    expect(who).not.toHaveProperty('personalGoogle')
  })

  it.each([
    ['another account was confirmed', { githubSub: '7' }],
    ['no address was confirmed', { githubEmail: undefined }],
    ['no time was kept', { githubCheckedAt: undefined }],
  ])('gives no personal account when %s', async (_label, over) => {
    // The token still carries what was confirmed before. Only the account as it is now counts.
    auth.verifyIdToken.mockResolvedValue(token())
    auth.getUser.mockResolvedValue({ ...linked, customClaims: { ...confirmed, ...over } })
    expect(await sessionDeps('client', true).verifyFirebase('bearer')).toEqual({ uid: 'user-1', signInProvider: 'github.com' })
  })

  it('counts freshness from the older of the sign-in and the check with GitHub', async () => {
    auth.verifyIdToken.mockResolvedValue(token())
    auth.getUser.mockResolvedValue({ ...linked, customClaims: { ...confirmed, githubCheckedAt: SECONDS - 8 * DAY } })
    expect((await sessionDeps('client', true).verifyFirebase('bearer'))?.authTime).toBe(SECONDS - 8 * DAY)
  })

  it('refuses a token whose GitHub account is no longer linked, and every GitHub token while switched off', async () => {
    auth.verifyIdToken.mockResolvedValue(token())
    auth.getUser.mockResolvedValue({ providerData: [{ providerId: 'google.com', uid: 'g' }] })
    expect(await sessionDeps('client', true).verifyFirebase('bearer')).toBeNull()
    auth.getUser.mockResolvedValue(linked)
    expect(await sessionDeps('client').verifyFirebase('bearer')).toBeNull()
    expect(sessionDeps('client')).not.toHaveProperty('verifyGithub')
  })
})

it('does not let an old token claim an invitation to an address GitHub no longer verifies', async () => {
  const { call } = world()
  await call(github('owner'), 'PUT', PERSONAL, { ...drawing, audience: 'personal' })
  expect((await call(github('owner'), 'POST', `${PERSONAL}/access`, { action: 'add-reader', email: 'ana@mail.example' })).status).toBe(200)
  auth.verifyIdToken.mockResolvedValue(token())
  let customClaims: Record<string, unknown> = confirmed
  auth.getUser.mockImplementation(async () => ({ ...linked, customClaims }))
  auth.setCustomUserClaims.mockImplementation(async (_uid: string, next: Record<string, unknown>) => { customClaims = next })
  const live = sessionDeps('client', true)

  const back = await startSession({ bearer: 'old', githubAccessToken: 'token' }, { ...live, verifyGithub: async () => ({ id: '42', email: null }) })
  expect(back).toEqual({ ok: false, error: 'email' })
  expect((await call((await live.verifyFirebase('old'))!, 'GET', PERSONAL)).status).toBe(401)
})

describe('POST /me/session with a GitHub token', () => {
  const claims = vi.fn(async (_uid: string, _claims: Record<string, unknown>) => {})
  const deps = (over: Partial<SessionDeps> = {}): SessionDeps => ({
    verifyFirebase: async () => ({ uid: 'user-1', signInProvider: 'github.com' }),
    verifyGoogle: async () => null,
    verifyGithub: async () => ({ id: '42', email: 'ana@mail.example' }),
    findUser: async () => ({ ...linked, customClaims: { role: 'reviewer', githubSub: 'old', githubEmail: 'old@mail.example', githubCheckedAt: 1 } }),
    setCustomClaims: claims,
    ...over,
  })
  const ask = (over?: Partial<SessionDeps>) => startSession({ bearer: 'bearer', githubAccessToken: 'token' }, deps(over), () => NOW)
  beforeEach(() => claims.mockClear())

  it('keeps the account and its address, and every other claim', async () => {
    expect(await ask()).toEqual({ ok: true, value: { uid: 'user-1', hd: null } })
    expect(claims).toHaveBeenCalledWith('user-1', { role: 'reviewer', githubSub: '42', githubEmail: 'ana@mail.example', githubCheckedAt: SECONDS })
  })

  it('removes the old address when GitHub no longer verifies one', async () => {
    expect(await ask({ verifyGithub: async () => ({ id: '42', email: null }) })).toEqual({ ok: false, error: 'email' })
    expect(claims).toHaveBeenCalledWith('user-1', { role: 'reviewer' })
  })

  it.each([
    ['a token of another GitHub account', { verifyGithub: async () => ({ id: '7', email: 'eve@mail.example' }) }],
    ['a token GitHub refuses', { verifyGithub: async () => null }],
    ['a user with no GitHub account', { findUser: async () => ({ providerData: [{ providerId: 'google.com', uid: '42' }] }) }],
    ['a Google sign-in', { verifyFirebase: async () => ({ uid: 'user-1', signInProvider: 'google.com' }) }],
    ['a service with GitHub off', { verifyGithub: undefined }],
  ] as [string, Partial<SessionDeps>][])('refuses %s and writes nothing', async (_label, over) => {
    expect(await ask(over)).toEqual({ ok: false, error: 'word' })
    expect(claims).not.toHaveBeenCalled()
  })
})

const github = (uid: string, over: Partial<Who> = {}): Who =>
  ({ uid, signInProvider: 'github.com', personalGithub: true, authTime: SECONDS, email: `${uid}@acme.example`, emailVerified: true, ...over })
const google = (uid: string): Who =>
  ({ uid, signInProvider: 'google.com', hd: 'acme.example', authTime: SECONDS, email: `${uid}@acme.example`, emailVerified: true })

function world() {
  const records = shareRecords(aFakeDb(), () => new Date(NOW))
  const put = vi.fn(async () => {})
  const env: Env = {
    RECORDS: records, clientAddress: () => '192.0.2.1', DEPENDANTS: true, REVIEW_WRITES: true, FEEDBACK_WRITES: true,
    SHARES: { head: async () => null, get: async () => null, put, delete: async () => {} },
  }
  const call = async (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const request = new Request(`https://share.example${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: 'Bearer token', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    })
    const response = await answer(request, { ...env, verifyFirebase: async () => who }, () => NOW)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  return { env, records, put, call }
}
const PERSONAL = '/s/personallink0001'
const WORKSPACE = '/s/workspacelink001'
const drawing = { title: 'Checkout', diagram: { nodes: [] }, days: 30 }

describe('what a GitHub account may do', () => {
  it('makes a link for named people, opens one it is named on, and lists its own', async () => {
    const { call, env } = world()
    const [ana, ben] = [github('ana'), github('ben')]
    expect((await call(ana, 'PUT', PERSONAL, { ...drawing, audience: 'personal' })).status).toBe(201)
    expect((await call(ben, 'GET', PERSONAL)).status).toBe(403)
    expect((await call(ana, 'POST', `${PERSONAL}/access`, { action: 'add-reader', email: ben.email })).status).toBe(200)
    expect((await call(ben, 'GET', PERSONAL)).status).toBe(200)

    let text = ''
    const response = { statusCode: 0, setHeader() {}, end(body?: string) { text = body ?? '' } }
    const session = { verifyFirebase: async () => ana, verifyGoogle: async () => null, findUser: async () => null, setCustomClaims: async () => {} }
    await meShares(new Request('https://share.example/me/shares', { headers: { Authorization: 'Bearer token' } }), response, env, session)
    expect(JSON.parse(text).shares).toHaveLength(1)
  })

  it('does not open a link for another person with the same address', async () => {
    const { call } = world()
    const ben = github('ben')
    await call(github('ana'), 'PUT', PERSONAL, { ...drawing, audience: 'personal' })
    await call(github('ana'), 'POST', `${PERSONAL}/access`, { action: 'add-reader', email: ben.email })
    expect((await call(ben, 'GET', PERSONAL)).status).toBe(200)
    expect((await call({ ...google('ben'), uid: 'ben-google' }, 'GET', PERSONAL)).status).toBe(403)
  })

  it.each([
    ['not confirmed', { personalGithub: undefined }], ['confirmed over seven days ago', { authTime: SECONDS - 8 * DAY }],
    ['without a verified address', { emailVerified: false }],
  ] as [string, Partial<Who>][])('refuses an account %s', async (_label, over) => {
    const { call } = world()
    await call(github('ana'), 'PUT', PERSONAL, { ...drawing, audience: 'personal' })
    expect([401, 403]).toContain((await call(github('ana', over), 'GET', PERSONAL)).status)
    expect([401, 403]).toContain((await call(github('ana', over), 'PUT', '/s/personallink0002', { ...drawing, audience: 'personal' })).status)
  })

  it('cannot reach a Workspace link or directory, even with the owner’s user, address and Workspace', async () => {
    const { call } = world()
    const owner = google('ana')
    expect((await call(owner, 'PUT', WORKSPACE, drawing)).status).toBe(201)
    await call(owner, 'PUT', `${WORKSPACE}/listing`)
    const same = github('ana', { hd: 'acme.example' })
    for (const [method, path, body] of [
      ['GET', ''], ['GET', '/head'], ['GET', '/versions'], ['GET', '/versions/1'], ['GET', '/access'], ['GET', '/listing'], ['GET', '/hooks'],
      ['GET', '/feedback'], ['GET', '/review'], ['GET', '/dependants'], ['PUT', '/watch'], ['DELETE', '/watch'], ['PUT', '/listing'], ['DELETE', ''],
      ['POST', '/access', { action: 'set-audience', audience: 'named' }],
    ] as [string, string, unknown?][]) {
      expect([401, 403, 404], `${method} ${path}`).toContain((await call(same, method, WORKSPACE + path, body)).status)
    }
    expect((await call(github('ana'), 'GET', '/directory')).status).toBe(403)
    expect(await call(same, 'POST', `${WORKSPACE}/cancel`)).toEqual({ status: 403, body: { error: 'team' } })
    expect((await call(owner, 'GET', WORKSPACE)).status).toBe(200)
  })

  it('cannot make more links than a personal Google account', async () => {
    const { call } = world()
    for (let n = 0; n < PERSONAL_LINK_LIMIT; n++) await call(github('ana'), 'PUT', `/s/link${String(n).padStart(12, '0')}`, { ...drawing, audience: 'personal' })
    expect((await call(github('ana'), 'PUT', PERSONAL, { ...drawing, audience: 'personal' })).body).toEqual({ error: 'links-full' })
  })

  it('stands as the proof of person on a public upload, and a guest still shows one', async () => {
    const { env, put } = world()
    const upload = (headers: Record<string, string>, who: Who | null) => answer(
      new Request(`https://share.example${PERSONAL}`, { method: 'PUT', body: new Uint8Array(64), headers: { Authorization: who === null ? '' : 'Bearer token', ...headers } }),
      { ...env, TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret', verifyFirebase: async () => who },
    )
    // An accepted sign-in is the proof: the put passes the check and dies at the seal shape instead, and the bucket keeps nothing.
    const signed = await upload({}, github('ana'))
    expect([signed.status, await signed.json()]).toEqual([400, { error: 'shape' }])
    expect(put).not.toHaveBeenCalled()
    // An unsigned put with no proof is refused as before.
    const guest = await upload({ [EDIT_HEADER]: 's'.repeat(43) }, null)
    expect([guest.status, await guest.json()]).toEqual([403, { error: 'proof' }])
    expect(put).not.toHaveBeenCalled()
  })

  it('refuses an unconfirmed GitHub bearer even with a word and a proof, so the app shares as a guest', async () => {
    const { env, put } = world()
    const unconfirmed: Who = { ...github('ana'), personalGithub: undefined }
    const refused = await answer(
      new Request(`https://share.example${PERSONAL}`, { method: 'PUT', body: new Uint8Array(64), headers: { Authorization: 'Bearer token', [EDIT_HEADER]: 's'.repeat(43), [PROOF_HEADER]: 'any' } }),
      { ...env, TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret', verifyFirebase: async () => unconfirmed },
    )
    expect([refused.status, await refused.json()]).toEqual([401, { error: 'word' }])
    expect(put).not.toHaveBeenCalled()
  })

  it('keeps a My-links record for a signed link, follows the word, and takes it away with the link', async () => {
    const { env, records } = world()
    const ANON = '/s/anonymouslinks01'
    const seal = () => { const bytes = new Uint8Array(30); bytes[0] = 1; return bytes }
    const putAnon = async (word: string, who: Who | null) => answer(
      new Request(`https://share.example${ANON}`, { method: 'PUT', body: seal(), headers: { Authorization: who === null ? '' : 'Bearer token', [EDIT_HEADER]: word } }),
      { ...env, TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret', verifyFirebase: async () => who },
    )
    expect((await putAnon('s'.repeat(43), github('ana'))).status).toBe(201)
    expect(await records.get(ANON.slice(3))).toMatchObject({ ownerUid: 'ana', mode: 'link', title: '', wordDigest: await digest('s'.repeat(43)) })
    // A later signed put under another word moves the record's digest with the bucket's. (This world's
    // bucket stub has no head, so every put answers 201; the digest is what shows the replace ran.)
    expect((await putAnon('o'.repeat(43), github('ana'))).status).toBe(201)
    expect((await records.get(ANON.slice(3)))?.wordDigest).toBe(await digest('o'.repeat(43)))
    expect((await records.listFor('ana')).some((one) => one.id === ANON.slice(3))).toBe(true)
  })

  it('is offered only where the service has it on', async () => {
    const { env } = world()
    const config = async (on: boolean) => (await answer(new Request('https://share.example/config'), { ...env, GITHUB_SIGN_IN: on })).json()
    expect(await config(true)).toMatchObject({ githubSignIn: true })
    expect(await config(false)).not.toHaveProperty('githubSignIn')
  })
})
