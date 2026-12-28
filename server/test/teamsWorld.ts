import { expect } from 'vitest'
import { VERSION_HEADER } from '../../src/io/shareProtocol.ts'
import { answer, type Env } from '../src/service.ts'
import { shareRecords } from '../src/shareRecords.ts'
import type { TeamsServiceProvider } from '../src/teamsReviewAuth.ts'
import type { TeamsTransport } from '../src/teamsReviewTransport.ts'
import { aFakeDb } from './shareDb.ts'

/* A team link with Microsoft Teams stood in for, on the in-memory database, driven through the service's own routes. */

export const TENANT = '11111111-1111-4111-8111-111111111111'
export const BOT = '33333333-3333-4333-8333-333333333333'
export const DAY = 86_400_000
const START = Date.UTC(2026, 11, 27)
const DIAGRAM = { version: 1, nodes: [{ id: 'a', name: 'A', type: 'service' }], edges: [] }

/** A synthetic Entra account per person, unless a test sets another one. */
const ENTRA: Record<string, string> = {
  ana: '44444444-4444-4444-8444-444444444444',
  ben: '55555555-5555-4555-8555-555555555555',
  cat: '66666666-6666-4666-8666-666666666666',
  dan: '77777777-7777-4777-8777-777777777777',
}

type SignIn = 'google' | 'github' | 'github-unconfirmed'
let linksMade = 0

/** Makes a link owned by `ana`. A `personal` link takes personal accounts, by Google or GitHub. */
export async function teamsWorld(audience: 'named' | 'workspace' | 'personal') {
  let at = START
  const id = `abcdefghijklmn${String(10 + linksMade++)}`
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(at))
  const posts: string[] = []
  const emails: Record<string, string> = {}
  const signIns: Record<string, SignIn> = {}
  const entra = { ...ENTRA }
  const transport: TeamsTransport = {
    acquireBotToken: async () => ({ ok: true, accessToken: 'synthetic' }),
    lookupUser: async (tenantId, oid) => ({ ok: true, user: { id: oid, tenantId, userType: 'Member', userPrincipalName: 'person@example.org', accountEnabled: true } }),
    createPersonalConversation: async () => ({ ok: true, conversationId: 'conversation' }),
    sendPersonalCard: async (card) => {
      posts.push(card.recipientId)
      return { ok: true, activityId: 'activity' }
    },
  }
  const auth: TeamsServiceProvider['auth'] = {
    botAppId: BOT,
    botId: `28:${BOT}`,
    serviceUrl: 'https://smba.trafficmanager.net/amer/',
    authorizeUrl: ({ state }) => `https://login.microsoftonline.com/x?state=${state}`,
    // The code names the person who signed in to Microsoft.
    exchangeCode: async ({ tenantId, code, expectedNonce }) => ({ ok: true, identity: { tenantId, entraObjectId: entra[code] ?? '', nonce: expectedNonce } }),
  }
  const env = {
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    RECORDS: records,
    REVIEW_WRITES: true,
    TEAMS_NOTIFY: true,
    TEAMS_CALLBACK_ORIGIN: 'https://share.example',
    APP_ORIGIN: 'https://app.example',
    TEAMS: { transport, auth },
    verifyTeamsRecipientAddress: async (uid: string, email: string) => signIns[uid] !== 'github-unconfirmed' && (emails[uid] ?? `${uid}@example.org`) === email,
    clientAddress: () => '192.0.2.1',
  } as unknown as Env

  const whoIs = (uid: string) => {
    const signIn = signIns[uid] ?? 'google'
    if (signIn === 'github-unconfirmed') return { uid, signInProvider: 'github.com' }
    const person = { uid, email: emails[uid] ?? `${uid}@example.org`, emailVerified: true, authTime: at / 1000 }
    if (signIn === 'github') return { ...person, signInProvider: 'github.com', personalGithub: true }
    return { ...person, signInProvider: 'google.com', ...(audience === 'personal' ? { personalGoogle: true } : { hd: 'example.org' }) }
  }
  const call = async (uid: string, method: string, path = '', body?: unknown, version?: number) => {
    const headers = { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json', ...(version === undefined ? {} : { [VERSION_HEADER]: String(version) }) }
    const sent = body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }
    const response = await answer(new Request(`https://share.example/s/${id}${path}`, { method, headers, ...sent }), { ...env, verifyFirebase: async () => whoIs(uid) }, () => at)
    const text = await response.text()
    return { status: response.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null }
  }
  const teams = (uid: string, body: unknown) => call(uid, 'POST', '/teams', body)
  const callback = (query: string) => answer(new Request(`https://share.example/teams/callback?${query}`), env, () => at)

  /** Starts a connect or a bind and returns the state Microsoft would send back. */
  const start = async (uid: string, action: 'connect' | 'bind-start', tenantId = TENANT) => {
    const started = await teams(uid, action === 'connect' ? { action, tenantId } : { action })
    expect(started.status).toBe(200)
    return new URL(String(started.body?.url)).searchParams.get('state') ?? ''
  }
  const connect = async (uid = 'ana') => {
    const state = await start(uid, 'connect')
    expect(await teams(uid, { action: 'finish', code: uid, state })).toMatchObject({ status: 200, body: { connected: true } })
  }
  const bind = async (uid: string) => {
    const state = await start(uid, 'bind-start')
    expect(await teams(uid, { action: 'bind-finish', code: uid, state })).toMatchObject({ status: 200, body: { bound: true } })
  }

  const made = new Date(at).toISOString()
  const access = (uid: string, body: unknown) => call(uid, 'POST', '/access', body)
  const publish = (uid: string, version: number) =>
    call(uid, 'PUT', '', { title: 'Shop', diagram: { ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: `v${version}`, name: 'B', type: 'service' }] }, days: 30 }, version)
  const addReader = async (uid: string) => {
    expect((await access('ana', { action: 'add-reader', email: `${uid}@example.org` })).status).toBe(200)
    expect((await call(uid, 'GET')).status).toBe(200)
  }
  const askReview = async (reviewers: string[], version = 1, by = 'ana') =>
    expect((await call(by, 'POST', '/review', { action: 'request', linkMadeAt: made, version, reviewers: reviewers.map((one) => `${one}@example.org`) })).status).toBe(201)
  const notify = (reviewer: string, version = 1, by = 'ana') => teams(by, { action: 'notify', linkMadeAt: made, version, reviewer: `${reviewer}@example.org` })
  const isBound = async (uid: string) => ((await call(uid, 'GET', '/teams')).body?.myBinding as { bound?: boolean } | undefined)?.bound
  const storedBinding = async (uid: string) => (await db.collection(`shares/${id}/teamsBindings`).doc(uid).get()).data?.()

  const asked = audience === 'workspace' ? {} : { audience }
  expect((await call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, ...asked })).status).toBe(201)

  return {
    id, db, env, records, posts, transport, auth, emails, signIns, entra, made,
    call, teams, callback, start, connect, bind, access, publish, addReader, askReview, notify, isBound, storedBinding,
    wait: (ms: number) => { at += ms },
  }
}

/** A link with Teams connected, and `ben` a reviewer with a linked Teams account. */
export async function readyToNotify(audience: 'named' | 'workspace' | 'personal' = 'named') {
  const world = await teamsWorld(audience)
  if (audience !== 'workspace') await world.addReader('ben')
  await world.askReview(['ben'])
  await world.connect()
  await world.bind('ben')
  return world
}
