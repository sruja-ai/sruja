import { describe, expect, it } from 'vitest'
import type { ShareRecord, ShareStore, Watcher } from '../records.ts'
import type { Env } from '../service.ts'
import type { SessionDeps } from '../session.ts'
import { meSession, meShares, meWatching } from './session.ts'

/*
 * The /me routes the way main.ts serves them: a request, a Node answer written through, and stand-ins
 * for the session and the records, as the session and share suites stand in for theirs. Nothing here
 * talks to Firebase or a bucket. The list behind /me/watching is held by the service suite; what is
 * asked here is the answering — the preflight, the bearer, and the word each refusal gives.
 */

type MeEnv = Omit<Env, 'clientAddress'>

const FIREBASE_TOKEN = 'firebase-id-token'
const PASSWORD_TOKEN = 'password-id-token'
const GOOGLE_TOKEN = 'google-id-token'
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()

/** The Node answer these routes write through, keeping what was written so a test can read it back. */
class Answer {
  statusCode = 0
  body: string | undefined
  readonly headers: Record<string, string> = {}
  setHeader(name: string, value: string): void {
    this.headers[name] = value
  }
  end(body?: string): void {
    this.body = body
  }
}

/** The session's stand-in: one Firebase user, one Google account already linked to them. */
const session = (): SessionDeps => ({
  verifyFirebase: async (bearer) => (bearer === FIREBASE_TOKEN ? { uid: 'user-1', hd: 'example.com', authTime: NOW / 1000, signInProvider: 'google.com' } : null),
  verifyGoogle: async (token) => (token === GOOGLE_TOKEN ? { sub: 'google-sub-1', hd: 'example.com' } : null),
  findUser: async (uid) => (uid === 'user-1' ? { providerData: [{ providerId: 'google.com', uid: 'google-sub-1' }] } : null),
  setCustomClaims: async () => {},
})

/** The session's stand-in with the same Firebase user signed in by a provider the owner paths do not take. */
const passwordSession = (): SessionDeps => ({
  ...session(),
  verifyFirebase: async (bearer) => (bearer === PASSWORD_TOKEN ? { uid: 'user-1', hd: 'example.com', authTime: NOW / 1000, signInProvider: 'password' } : null),
})

/** The records these routes read, kept in maps the way the service suite's fake store keeps them. */
function records(of: Record<string, ShareRecord>, watching: Record<string, Watcher>): ShareStore {
  const store: Pick<ShareStore, 'get' | 'listFor' | 'watchingFor'> = {
    get: async (id) => of[id] ?? null,
    listFor: async (ownerUid) => Object.values(of).filter((one) => one.ownerUid === ownerUid),
    watchingFor: async (uid) =>
      Object.entries(watching)
        .filter(([key]) => key.endsWith(`/${uid}`))
        .map(([key, watcher]) => ({ id: key.split('/')[0]!, watcher })),
  }
  return store as never
}

/** One team link, published three days ago and kept for its ninety days, unless the caller says else. */
const teamLink = (id: string, over: Partial<ShareRecord> = {}): ShareRecord => ({
  id,
  ownerUid: 'user-1',
  mode: 'team',
  teamDomain: 'example.com',
  title: 'Checkout',
  version: 2,
  note: 'Payments now writes to the outbox',
  summary: '+ Outbox (queue)',
  publishedAt: new Date(NOW - 3 * DAY),
  createdAt: new Date(NOW - 30 * DAY),
  updatedAt: new Date(NOW - 3 * DAY),
  expiresAt: new Date(NOW + 87 * DAY),
  ...over,
})

/** One watcher of a link: signed in yesterday, last having opened it at its first version. */
const watcher = (): Watcher => ({ uid: 'user-1', since: new Date(NOW - DAY), lastSeenVersion: 1, expiresAt: new Date(NOW + 87 * DAY) })

/**
 * The store of a person who made three live links and one that ran out, and watches five: two live team
 * links, the one that ran out, an anonymous one, and one whose record is gone.
 */
const myStore = (): ShareStore =>
  records(
    {
      live1: teamLink('live1'),
      live2: teamLink('live2', { title: 'Orders', publishedAt: new Date(NOW) }),
      anon: teamLink('anon', { title: 'Anonymous share', mode: 'link' }),
      ranOut: teamLink('ranOut', { expiresAt: new Date(NOW - DAY) }),
    },
    {
      'live1/user-1': watcher(),
      'live2/user-1': watcher(),
      'anon/user-1': watcher(),
      'ranOut/user-1': watcher(),
      'gone/user-1': watcher(),
    },
  )

/** The settings the /me routes read, with the records given and one page allowed. */
const env = (store?: ShareStore): MeEnv => ({ SHARES: undefined!, ALLOWED_ORIGINS: 'http://localhost:5173', SHARE_DAYS: '365', RECORDS: store })

/** A request to a /me route, sent from the one page allowed unless the caller's headers say another. */
const asks = (path: string, init: RequestInit = {}): Request => {
  const headers = new Headers(init.headers)
  if (!headers.has('origin')) headers.set('origin', 'http://localhost:5173')
  return new Request(`https://share.example${path}`, { ...init, headers })
}

const signedIn = { Authorization: `Bearer ${FIREBASE_TOKEN}` }

describe('GET /me/shares', () => {
  it('answers a browser that asks first with what it may send, and nothing else', async () => {
    const answer = new Answer()

    await meShares(asks('/me/shares', { method: 'OPTIONS' }), answer, env(), session())

    expect(answer.statusCode).toBe(204)
    expect(answer.body).toBeUndefined()
    expect(answer.headers).toMatchObject({
      'Access-Control-Allow-Origin': 'http://localhost:5173',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    })
  })

  it('takes the first name when the Origin header repeats, and names no page that is not allowed', async () => {
    const repeated = new Headers()
    repeated.append('origin', 'http://localhost:5173')
    repeated.append('origin', 'https://elsewhere.example')
    const answer = new Answer()

    await meShares(asks('/me/shares', { method: 'OPTIONS', headers: repeated }), answer, env(), session())
    expect(answer.headers['Access-Control-Allow-Origin']).toBe('http://localhost:5173')

    const away = new Answer()
    await meShares(asks('/me/shares', { method: 'OPTIONS', headers: { origin: 'https://elsewhere.example' } }), away, env(), session())
    expect(away.headers['Access-Control-Allow-Origin']).toBeUndefined()
    expect(away.headers.Vary).toBe('Origin')
  })

  it('says unknown when there is no session behind the routes, or a method they do not answer', async () => {
    const noSession = new Answer()
    await meShares(asks('/me/shares', { headers: signedIn }), noSession, env(), null)
    expect([noSession.statusCode, noSession.body]).toEqual([404, JSON.stringify({ error: 'unknown' })])

    const posted = new Answer()
    await meShares(asks('/me/shares', { method: 'POST', headers: signedIn }), posted, env(), session())
    expect(posted.statusCode).toBe(404)
  })

  it('asks for the word when the bearer is not a Firebase token that verifies', async () => {
    const answer = new Answer()

    await meShares(asks('/me/shares', { headers: { Authorization: 'Bearer not-a-token' } }), answer, env(myStore()), session())

    expect([answer.statusCode, answer.body]).toEqual([401, JSON.stringify({ error: 'word' })])
  })

  it('asks for the word when the token verifies by another provider, as it does when there is none', async () => {
    const answer = new Answer()

    await meShares(asks('/me/shares', { headers: { Authorization: `Bearer ${PASSWORD_TOKEN}` } }), answer, env(myStore()), passwordSession())

    expect([answer.statusCode, answer.body]).toEqual([401, JSON.stringify({ error: 'word' })])
  })

  // Left at 200, the team links would be missing without a word, and an owner would take it that nobody can open anything.
  it.each([
    ['is over seven days old', { authTime: (NOW - 8 * DAY) / 1000 }],
    ['was never confirmed for its Google account', { needsSession: true }],
  ])('asks for a new sign-in when this one %s, for the links made and the links watched', async (_case, over) => {
    const old: SessionDeps = { ...session(), verifyFirebase: async () => ({ uid: 'user-1', hd: 'example.com', authTime: NOW / 1000, signInProvider: 'google.com', ...over }) }
    for (const route of [meShares, meWatching]) {
      const res = new Answer()
      await route(new Request('https://share.example/me', { headers: { Authorization: `Bearer ${FIREBASE_TOKEN}` } }), res, { SHARES: undefined!, RECORDS: records({}, {}) }, old)
      expect([res.statusCode, JSON.parse(res.body!)]).toEqual([401, { error: 'word' }])
    }
  })

  it('lists this person’s live links with their names and times, and leaves out the ones that ran out', async () => {
    const answer = new Answer()

    await meShares(asks('/me/shares', { headers: signedIn }), answer, env(myStore()), session())

    const back = JSON.parse(answer.body!) as { shares: { id: string; expiresAt: string }[] }
    expect(answer.statusCode).toBe(200)
    expect(back.shares.map((one) => one.id)).toEqual(['live1', 'live2', 'anon'])
    expect(back.shares[0]!.expiresAt).toBe(new Date(NOW + 87 * DAY).toISOString())
  })

  it('lists nothing when there is no record store behind the service', async () => {
    const answer = new Answer()

    await meShares(asks('/me/shares', { headers: signedIn }), answer, env(), session())

    expect(JSON.parse(answer.body!)).toEqual({ shares: [] })
  })
})

describe('GET /me/watching', () => {
  it('answers the live team links watched, the newest publish first, and asks for the word without a bearer', async () => {
    const answer = new Answer()

    await meWatching(asks('/me/watching', { headers: signedIn }), answer, env(myStore()), session())

    const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
      title: 'Checkout',
      latestVersion: 2,
      lastSeenVersion: 1,
      note: 'Payments now writes to the outbox',
      summary: '+ Outbox (queue)',
      publishedAt: new Date(NOW - 3 * DAY).toISOString(),
      ...over,
    })
    expect(answer.statusCode).toBe(200)
    expect(JSON.parse(answer.body!)).toEqual({
      watching: [
        // The anonymous link, the one that ran out and the one whose record is gone are all left out.
        row({ id: 'live2', title: 'Orders', publishedAt: new Date(NOW).toISOString() }),
        row({ id: 'live1' }),
      ],
    })

    const refused = new Answer()
    await meWatching(asks('/me/watching', { headers: { Authorization: 'Bearer not-a-token' } }), refused, env(myStore()), session())
    expect(refused.statusCode).toBe(401)
  })

  it('asks for the word when the token verifies by another provider, as it does when there is none', async () => {
    const answer = new Answer()

    await meWatching(asks('/me/watching', { headers: { Authorization: `Bearer ${PASSWORD_TOKEN}` } }), answer, env(myStore()), passwordSession())

    expect([answer.statusCode, answer.body]).toEqual([401, JSON.stringify({ error: 'word' })])
  })
})

describe('POST /me/session', () => {
  /** A post to the session route, streaming when the body is a stream, as a request that streams does. */
  const posted = (init: RequestInit = {}): Request => {
    const streamed = init.body instanceof ReadableStream ? { duplex: 'half' as const } : {}
    return asks('/me/session', { method: 'POST', ...init, ...streamed })
  }

  it('answers a browser that asks first with what it may send', async () => {
    const answer = new Answer()

    await meSession(posted({ method: 'OPTIONS' }), answer, env(), session())

    expect(answer.statusCode).toBe(204)
    expect(answer.headers).toMatchObject({ 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Origin': 'http://localhost:5173' })
  })

  it('says unknown when there is no session behind the routes, or a method they do not answer', async () => {
    const noSession = new Answer()
    await meSession(posted({ body: JSON.stringify({ googleIdToken: GOOGLE_TOKEN }) }), noSession, env(), null)
    expect(noSession.statusCode).toBe(404)

    const got = new Answer()
    await meSession(asks('/me/session', { method: 'GET', headers: signedIn }), got, env(), session())
    expect(got.statusCode).toBe(404)
  })

  it('signs the person in and answers with their uid and Workspace domain', async () => {
    const answer = new Answer()

    await meSession(posted({ headers: signedIn, body: JSON.stringify({ googleIdToken: GOOGLE_TOKEN }) }), answer, env(), session())

    expect([answer.statusCode, answer.body]).toEqual([200, JSON.stringify({ uid: 'user-1', hd: 'example.com' })])
  })

  it('asks for the word when the bearer does not verify', async () => {
    const answer = new Answer()

    await meSession(posted({ headers: { Authorization: 'Bearer not-a-token' }, body: JSON.stringify({ googleIdToken: GOOGLE_TOKEN }) }), answer, env(), session())

    expect([answer.statusCode, answer.body]).toEqual([401, JSON.stringify({ error: 'word' })])
  })

  it('says word when the body is empty or not JSON', async () => {
    const empty = new Answer()
    await meSession(posted({ headers: signedIn }), empty, env(), session())
    expect([empty.statusCode, empty.body]).toEqual([400, JSON.stringify({ error: 'word' })])

    const notJson = new Answer()
    await meSession(posted({ headers: signedIn, body: 'this is not json' }), notJson, env(), session())
    expect([notJson.statusCode, notJson.body]).toEqual([400, JSON.stringify({ error: 'word' })])
  })

  it('says size when the post is larger than two tokens could ever need', async () => {
    const answer = new Answer()

    // What is sent in pieces does not say how much is coming, so the limit is what catches it.
    const streamed = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`{ "googleIdToken": "${'a'.repeat(20 * 1024)}" }`))
        controller.close()
      },
    })
    await meSession(posted({ headers: signedIn, body: streamed }), answer, env(), session())

    expect([answer.statusCode, answer.body]).toEqual([413, JSON.stringify({ error: 'size' })])
  })
})
