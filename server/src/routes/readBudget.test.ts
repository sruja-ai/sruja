import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Firestore } from '@google-cloud/firestore'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { firestoreLimiter } from '../firestoreLimiter.ts'
import { READ_LIMIT, type Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { meWatching } from './session.ts'

/*
 * The account's read budget (#1002). Every team read route counts one request against `read:<uid>`, at most 1500 a
 * minute, after the caller is admitted and before any further store read. The count is kept in the memory of the
 * instance, so every test here runs the real limiter over a Firestore that has nothing behind it and records what is
 * asked of it: a read must never be one of those calls, and a write must. Nothing here talks to Firebase or a bucket,
 * and the clock of the world never turns, so all of it is one minute. The ceiling and the window are tried in
 * firestoreLimiter.test.ts, against the emulator too.
 */

const NOW = Date.UTC(2026, 11, 27)
const ID = 'abcdefghijklmnop'
const LINK = '/s/' + ID
const DAY_MS = 86_400_000
const KEY = 'test-hash-key'
const person = (uid: string, hd = 'example.org'): Who => ({ uid, email: `${uid}@example.org`, emailVerified: true, hd, authTime: NOW / 1000, signInProvider: 'google.com' })
const [ana, ben] = [person('ana'), person('ben')]
const outsider = person('eve', 'other.example')
const diagram = { version: 1, layout: {}, dismissed: [], packs: [], nodes: [{ id: 'a', name: 'Checkout', type: 'service', props: {} }], edges: [] }
const often = { status: 429, body: { error: 'often' } }
const counted = (uid: string) => ({ key: `read:${uid}`, max: READ_LIMIT })

/**
 * The real limiter over a Firestore with nothing behind it, where every document asked for is recorded: the read budget
 * must never be one, and a write key must. The clock of the world never turns in these tests, so one key is one minute.
 */
function theLimiter() {
  const asked: string[] = []
  const db = {
    collection: () => ({ doc: (name: string) => { asked.push(name); return { name } } }),
    runTransaction: async () => ({ success: true }),
  } as unknown as Firestore
  return {
    limiter: firestoreLimiter(db, () => NOW, KEY),
    /** Whether anything at all was asked of Firestore. */
    firestoreAsked: () => asked.length > 0,
    /** Whether a key without a ceiling was counted in Firestore, by the name its count is kept under. */
    askedFor: (key: string) => asked.some((name) => name.startsWith(createHmac('sha256', KEY).update(key).digest('hex'))),
  }
}

/** The service over one fake database, with a link Ana published twice, so it has a history to list and a version to read. */
async function world() {
  let at = NOW
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(at))
  // Live sessions are on, as they are where a database of their own is given: the status answer reads that database alone.
  const liveStatus = vi.fn(async () => ({ live: null }))
  const env: Env = {
    RECORDS: records, REVIEW_WRITES: true, FEEDBACK_WRITES: true, DEPENDANTS: true, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    LIVE_SESSIONS: true, LIVE: { status: liveStatus },
  }
  /** Asks the service as `who` would, over the same `answer` main.ts uses; `/me/watching` goes through its own handler as in main.ts. */
  const call = async (who: Who | null, method = 'GET', path = LINK, body?: unknown, version?: number) => {
    const headers = new Headers()
    if (who) headers.set('Authorization', 'Bearer ' + who.uid)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (version) headers.set(VERSION_HEADER, String(version))
    const asked = new Request('https://example.org' + path, { headers, method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
    // A sign-in stays fresh as the clock of the world moves, unless the caller says it is stale.
    const fresh = who && who.authTime !== 0 ? { ...who, authTime: at / 1000 } : who
    const verifyFirebase = async () => fresh
    if (path === '/me/watching') {
      let text = ''
      const res = { statusCode: 0, setHeader() {}, end(part?: string) { text = part ?? '' } }
      await meWatching(asked, res, env, { verifyFirebase, verifyGoogle: async () => null, findUser: async () => null, setCustomClaims: async () => {} })
      return { status: res.statusCode, body: JSON.parse(text) }
    }
    const response = await answer(asked, { ...env, verifyFirebase }, () => at)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const publish = (who: Who, name = ID, file: unknown = diagram, version?: number, title = 'Shop') =>
    call(who, 'PUT', '/s/' + name, { title, days: 30, diagram: file, ...(version ? {} : { audience: 'workspace' }) }, version)
  expect((await publish(ana)).status).toBe(201)
  expect((await publish(ana, ID, { ...diagram, nodes: [...diagram.nodes, { id: 'q', name: 'Queue', type: 'service', props: {} }] }, 1)).status).toBe(200)
  return { env, records, liveStatus, call, publish, advance: (days: number) => (at += days * DAY_MS) }
}

/** The `call` of a world. */
type Call = Awaited<ReturnType<typeof world>>['call']

/**
 * How many opens of Ana's link the budget still allows before a 429, which spends the rest of it: the count the real
 * limiter keeps, read back by asking rather than by looking inside it.
 */
async function roomLeft(call: Call) {
  let left = 0
  while (left <= READ_LIMIT && (await call(ana)).status === 200) left++
  return left
}

/** Every route that takes the read budget, as [what it is, method, path, the status it answers within budget]. */
const READS = [
  ['head', 'GET', '/head', 200],
  ['history', 'GET', '/versions', 200],
  ['one version', 'GET', '/versions/1', 200],
  ['opening the link', 'GET', '', 200],
  ['the portfolio projection of an opening', 'GET', '?view=portfolio', 200],
  ['access', 'GET', '/access', 200],
  ['starting to watch', 'PUT', '/watch', 200],
  ['stopping watching', 'DELETE', '/watch', 204],
  ['the live status', 'GET', '/live', 200],
  ['the standing projection', 'GET', '/review?view=standing', 200],
  ['the assignments projection', 'GET', '/review?view=assignments', 200],
  ['the tasks projection', 'GET', '/feedback?view=tasks', 200],
  ['the watching list', 'GET', '/me/watching', 200],
] as const

describe('the read budget of an account', () => {
  it.each(READS)('counts %s against read:<uid> at the read ceiling, and answers 429 often when it is spent', async (_route, method, path, within) => {
    const { env, call } = await world()
    const limit = vi.fn(async () => ({ success: true }))
    env.UPLOADS = { limit }
    const target = path === '/me/watching' ? path : LINK + path
    expect(await call(ana, method, target)).toMatchObject({ status: within })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith(counted('ana'))
    limit.mockResolvedValueOnce({ success: false })
    expect(await call(ana, method, target)).toEqual(often)
  })

  it('counts the renewal answer of a stopped link the same way', async () => {
    const { env, call, advance } = await world()
    advance(31)
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect(await call(ana, 'GET', LINK + '/access?for=renewal')).toEqual(often)
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith(counted('ana'))
  })

  it('leaves the write routes and the full reads on their own keys, with no ceiling of their own', async () => {
    const { env, call } = await world()
    const limit = vi.fn(async (_asked: { key: string; max?: number }) => ({ success: false }))
    env.UPLOADS = { limit }
    const ask = async (method: string, path: string, body?: unknown, version?: number) => call(ana, method, LINK + path, body, version)
    // Writes: a publish, an access change, a review and a thread.
    await ask('PUT', '', { title: 'Shop', diagram, audience: 'workspace' }, 2)
    await ask('POST', '/access', { action: 'invite', email: ben.email })
    await ask('POST', '/review', { action: 'request', linkMadeAt: new Date(NOW).toISOString(), version: 2, reviewers: [ben.email!] })
    await ask('POST', '/feedback', { action: 'start', linkMadeAt: new Date(NOW).toISOString(), version: 2, anchor: { kind: 'link' }, text: 'Why?' })
    // Full reads, and views that are not projections.
    for (const path of ['/review', '/review?view=other', '/feedback', '/feedback?view=other']) await ask('GET', path)

    const keys = limit.mock.calls.map(([asked]) => asked)
    // A publish stops at its first refused key, so the address is not reached here; team.test.ts covers it.
    expect(keys).toEqual([
      { key: 'uid:ana' },
      { key: 'access:ana' }, { key: 'review:ana' }, { key: 'feedback:ana' },
      { key: 'review-read:ana' }, { key: 'review-read:ana' }, { key: 'feedback-read:ana' }, { key: 'feedback-read:ana' },
    ])
    for (const asked of keys) expect(asked).not.toHaveProperty('max')
  })

  it('leaves the routes with a limit of their own on it, and never asks the read budget for them', async () => {
    const { env, call } = await world()
    const limit = vi.fn(async (_asked: { key: string; max?: number }) => ({ success: true }))
    env.UPLOADS = { limit }
    // A dependants question, a directory search, the waiting reviews and the notices each stop at twenty on a key of their own.
    expect((await call(ana, 'GET', LINK + '/dependants')).status).toBe(200)
    for (const path of ['/directory', '/reviews', '/me/notices']) expect((await call(ana, 'GET', path)).status, path).toBe(200)
    expect(limit.mock.calls.map(([asked]) => asked)).toEqual([{ key: 'directory:ana' }, { key: 'directory:ana' }, { key: 'reviews:ana' }, { key: 'notices:ana' }])
  })

  it('is asked only after the caller is admitted to a link, so a refusal is never hidden behind a 429', async () => {
    const { env, call } = await world()
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    const refused: [string, Who | null][] = [
      ['no token', null],
      ['a token of another Workspace', outsider],
      ['a stale sign-in', { ...ana, authTime: 0 }],
      ['a provider the service does not take', { ...ana, signInProvider: 'password' }],
    ]
    for (const [route, method, path] of READS) {
      if (path === '/me/watching') continue
      for (const [who, token] of refused) {
        const answer = await call(token, method, LINK + path)
        expect([401, 403, 404], `${route}, ${who}`).toContain(answer.status)
        expect(answer.body, `${route}, ${who}`).toEqual({ error: expect.stringMatching(/^(word|team|none)$/) })
      }
    }
    // The watching list is the caller's own, so only a sign-in the service does not take is refused before the count.
    for (const token of [null, { ...ana, signInProvider: 'password' }]) expect((await call(token, 'GET', '/me/watching')).status).toBe(401)
    expect(limit).not.toHaveBeenCalled()
  })

  it('answers a link that is not there, and a link the caller may not open, the same with the budget spent, so a 429 never says a link exists', async () => {
    const { env, call } = await world()
    // A link made for named people, with its owner alone on it: Ben is of the Workspace and may not open it.
    const NAMED = 'fedcba9876543210'
    expect((await call(ana, 'PUT', '/s/' + NAMED, { title: 'Private', days: 30, diagram, audience: 'named' })).status).toBe(201)
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    for (const [route, method, path] of READS) {
      if (path === '/me/watching') continue
      // A name nothing was kept under is 404 none to a valid sign-in, whether or not the budget is spent.
      expect(await call(ana, method, '/s/0000000000000000' + path), route).toEqual({ status: 404, body: { error: 'none' } })
      // Ben's part is refused the same way: the answer is 403 restricted, never 429, and nothing of the link is read.
      expect(await call(ben, method, '/s/' + NAMED + path), route).toEqual({ status: 403, body: { error: 'restricted' } })
    }
    expect(limit).not.toHaveBeenCalled()
  })

  it('does no further store read once the budget is spent', async () => {
    const { env, records, liveStatus, call } = await world()
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    const further = [
      ['versions', vi.spyOn(records, 'versions')],
      ['watch', vi.spyOn(records, 'watch')],
      ['unwatch', vi.spyOn(records, 'unwatch')],
      ['setLastSeen', vi.spyOn(records, 'setLastSeen')],
      ['review', vi.spyOn(records, 'review')],
      ['feedback', vi.spyOn(records, 'feedback')],
      ['watchingFor', vi.spyOn(records, 'watchingFor')],
    ] as const
    for (const [route, method, path] of READS) {
      const target = path === '/me/watching' ? path : LINK + path
      expect((await call(ana, method, target)).status, route).toBe(429)
    }
    // In particular the watch transaction, which a publisher's own would contend with, is never opened, and no live
    // session document is read.
    for (const [name, spy] of further) expect(spy, name).not.toHaveBeenCalled()
    expect(liveStatus).not.toHaveBeenCalled()
  })

  it('keeps the anonymous paths away from the limiter, which only ever counts a signed-in account', async () => {
    const { env } = await world()
    const limit = vi.fn(async () => ({ success: false }))
    const sealed = new Uint8Array([1, 2, 3])
    const store: Env['SHARES'] = {
      head: async () => null,
      get: async (name) => (name === 'sealed-share-001' ? { arrayBuffer: async () => sealed.buffer.slice(0), customMetadata: { expires: new Date(NOW + DAY_MS).toISOString() } } : null),
      put: async () => {},
      delete: async () => {},
    }
    const ask = (path: string) => answer(new Request('https://example.org' + path), { ...env, SHARES: store, UPLOADS: { limit } }, () => NOW)
    // A sealed share is served as bytes, and a name nothing was kept under as 404, with no token and no count.
    expect((await ask('/s/sealed-share-001')).status).toBe(200)
    expect(await (await ask('/s/sealed-share-002')).json()).toEqual({ error: 'none' })
    expect(limit).not.toHaveBeenCalled()
  })

  it('lets two hundred overlapping opens of one account through, every one, and asks Firestore for none', async () => {
    const { env, call } = await world()
    const { limiter, firestoreAsked } = theLimiter()
    env.UPLOADS = limiter
    // Counted in Firestore, these contended on one document and a loser was answered 429 far below the ceiling.
    const answers = await Promise.all(Array.from({ length: 200 }, () => call(ana)))
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(200)
    expect(firestoreAsked()).toBe(false)
    expect(await roomLeft(call)).toBe(READ_LIMIT - 200)
  })

  it('answers the 1500th read of a minute and refuses the 1501st with 429 often', async () => {
    const { env, call } = await world()
    const { limiter, firestoreAsked } = theLimiter()
    env.UPLOADS = limiter
    for (let at = 1; at <= 1500; at++) expect((await call(ana)).status, `read ${at}`).toBe(200)
    expect(await call(ana)).toEqual(often)
    // Fifteen hundred reads and a refusal, and not one of them a call on Firestore.
    expect(firestoreAsked()).toBe(false)
  })

  it('keeps one account’s reads apart from another’s, and apart from its own writes', async () => {
    const { env, call, publish } = await world()
    const { limiter, askedFor } = theLimiter()
    env.UPLOADS = limiter
    for (let at = 0; at < READ_LIMIT; at++) expect((await call(ana)).status, `read ${at + 1}`).toBe(200)
    expect(await call(ana)).toEqual(often)
    // Ben has spent nothing, and Ana's writes are counted elsewhere, in Firestore, where a key without a ceiling still goes: both go on.
    expect((await call(ben)).status).toBe(200)
    expect((await publish(ana, ID, diagram, 2, 'Again')).status).toBe(200)
    expect(askedFor('uid:ana')).toBe(true)
  })
})

describe('what the usual round trips cost', () => {
  /** Publishes `count` links for Ana before the limiter is bound, so the making is not what is measured. */
  async function listedWorld(count: number) {
    const made = await world()
    const names = Array.from({ length: count }, (_, at) => at.toString(16).padStart(16, '0'))
    for (const name of names) expect((await made.publish(ana, name)).status, name).toBe(201)
    const { limiter, firestoreAsked } = theLimiter()
    made.env.UPLOADS = limiter
    return { ...made, names, firestoreAsked }
  }

  it('the default portfolio scan reads one request per listed link, so a full directory of two hundred fits with room to spare', async () => {
    const { call, names, firestoreAsked } = await listedWorld(200)
    let refused = 0
    let index = 0
    const read = async () => {
      while (index < names.length) {
        if ((await call(ana, 'GET', '/s/' + names[index++]! + '?view=portfolio')).status !== 200) refused++
      }
    }
    await Promise.all([read(), read(), read()])
    expect(refused).toBe(0)
    // Two hundred reads from three readers at once, none lost, and none of them a call on Firestore.
    expect(firestoreAsked()).toBe(false)
    expect(await roomLeft(call)).toBe(READ_LIMIT - 200)
  })

  /** One portfolio scan the way the editor makes it with tasks and reviews: three readers, each taking a link at a time. Returns how many reads were refused. */
  async function scanOfTasksAndReviews(call: Call, names: string[]) {
    let refused = 0
    let index = 0
    const read = async () => {
      while (index < names.length) {
        const name = '/s/' + names[index++]!
        for (const path of ['?view=portfolio', '/feedback?view=tasks', '/review?view=standing']) if ((await call(ana, 'GET', name + path)).status !== 200) refused++
      }
    }
    await Promise.all([read(), read(), read()])
    return refused
  }

  /** What the Library asks to open a link: the watching list, the link, its head and its access. Returns how many were refused. */
  async function openFromLibrary(call: Call, name: string) {
    let refused = 0
    for (const [method, path] of [['GET', '/me/watching'], ['GET', ''], ['GET', '/head'], ['GET', '/access']] as const) {
      if ((await call(ana, method, path === '/me/watching' ? path : '/s/' + name + path)).status !== 200) refused++
    }
    return refused
  }

  it('the heaviest portfolio scan, with tasks and reviews, reads three per link, so two full scans of two hundred links fit in one minute and a link still opens', async () => {
    const { call, names, firestoreAsked } = await listedWorld(200)
    // Two scans in one minute, as a refresh makes: 600 requests each, every link answered both times.
    expect(await scanOfTasksAndReviews(call, names)).toBe(0)
    expect(await scanOfTasksAndReviews(call, names)).toBe(0)
    // The budget is not spent by them: a link opens from the Library afterwards.
    expect(await openFromLibrary(call, names[0]!)).toBe(0)
    expect(firestoreAsked()).toBe(false)
    expect(await roomLeft(call)).toBe(READ_LIMIT - 1204)
  })

  it('an access scan reads one request per link owned, two with the review assignments, so a full directory fits', async () => {
    const { call, names, firestoreAsked } = await listedWorld(200)
    let refused = 0
    for (const name of names) {
      for (const path of ['/access', '/review?view=assignments']) if ((await call(ana, 'GET', '/s/' + name + path)).status !== 200) refused++
    }
    expect(refused).toBe(0)
    expect(firestoreAsked()).toBe(false)
    expect(await roomLeft(call)).toBe(READ_LIMIT - 2 * names.length)
  })

  it('opening a link from the Library costs four reads, and reading one exact version a fifth', async () => {
    const { env, call } = await world()
    const { limiter, firestoreAsked } = theLimiter()
    env.UPLOADS = limiter
    // What a page asks when a link is opened: the watching list, the link, its head and its access.
    for (const [method, path] of [['GET', '/me/watching'], ['GET', ''], ['GET', '/head'], ['GET', '/access']] as const) {
      expect((await call(ana, method, path === '/me/watching' ? path : LINK + path)).status).toBe(200)
    }
    // Reading one exact version, as a finding link does, is one more.
    expect((await call(ana, 'GET', LINK + '/versions/2')).status).toBe(200)
    expect(firestoreAsked()).toBe(false)
    expect(await roomLeft(call)).toBe(READ_LIMIT - 5)
  })

  it('a page with live sessions on asks nine reads a minute, so ten open pages still fit after two full scans', async () => {
    const { call, names, firestoreAsked } = await listedWorld(200)
    expect(await scanOfTasksAndReviews(call, names)).toBe(0)
    expect(await scanOfTasksAndReviews(call, names)).toBe(0)
    // A page left open on a link for a minute asks its head once and, every fifteen seconds, the live status and, while
    // no session runs, the access answer beside it: nine a minute for each of ten pages.
    let refused = 0
    for (const name of names.slice(0, 10)) {
      for (let quarterMinute = 0; quarterMinute < 4; quarterMinute++) {
        for (const path of ['/live', '/access']) if ((await call(ana, 'GET', '/s/' + name + path)).status !== 200) refused++
      }
      if ((await call(ana, 'GET', '/s/' + name + '/head')).status !== 200) refused++
    }
    expect(refused).toBe(0)
    expect(firestoreAsked()).toBe(false)
    expect(await roomLeft(call)).toBe(READ_LIMIT - (1200 + 10 * 9))
  })
})
