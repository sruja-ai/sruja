import { Firestore, Timestamp } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { bindReader, changeAccess } from '../accessRules.ts'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { DAY } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'

const START = Date.UTC(2026, 11, 24)
const DIAGRAM = {
  version: 1,
  nodes: [{ id: 'shop', name: 'Checkout', type: 'service' }, { id: 'pay', name: 'Payments', type: 'service' }],
  edges: [{ id: 'call', from: 'shop', to: 'pay' }],
}
const NEXT = { ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'ledger', name: 'Ledger', type: 'database' }] }
const gone = { status: 404, body: { error: 'none' } }
const denied = { status: 403, body: { error: 'restricted' } }

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('two people review one version in Firestore until it is approved, while a publish, a removed reader and another Workspace try at once', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  const link = `/s/${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
  let now = START
  const env: Env = {
    RECORDS: shareRecords(firestoreShareDb(db), () => new Date(now)), REVIEW_WRITES: true, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  const queue = (uid: string) => call(uid, 'GET', '', undefined, undefined, '/reviews')
  async function call(uid: string, method: string, path = '', body?: unknown, version?: number, at = link) {
    const request = new Request(`https://example.org${at}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json', ...(version ? { [VERSION_HEADER]: String(version) } : {}) },
    })
    const who = { uid, email: `${uid}@example.org`, emailVerified: true, hd: uid === 'eve' ? 'elsewhere.org' : 'example.org', authTime: now / 1000, signInProvider: 'google.com' }
    const response = await answer(request, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const publish = (version?: number, diagram: unknown = DIAGRAM) => call('ana', 'PUT', '', { title: 'Shop', diagram, days: 30, ...(version ? {} : { audience: 'named' }) }, version)
  const ask = (version: number, reviewers: string[]) => call('ana', 'POST', '/review', { action: 'request', linkMadeAt: new Date(START).toISOString(), version, reviewers })
  const decide = (uid: string, version: number, outcome: 'approve' | 'changes', reason = '') => call(uid, 'POST', '/review', { action: outcome, linkMadeAt: new Date(START).toISOString(), version, reason })
  const state = async (uid = 'ana') => (await call(uid, 'GET', '/review')).body

  try {
    expect((await publish()).status).toBe(201)
    expect((await call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    expect((await call('ana', 'POST', '/access', { action: 'add-reader', email: 'cat@example.org' })).status).toBe(200)
    // Asked twice at once, only the first request for the version is kept.
    const reviewers = ['ben@example.org', 'cat@example.org']
    const twice = await Promise.all([ask(1, reviewers), ask(1, reviewers)])
    expect(twice.map((one) => one.status).toSorted()).toEqual([201, 409])
    expect(twice.find((one) => one.status === 409)?.body).toEqual({ error: 'review-exists' })
    // Each finds the wait across every link of the database.
    expect((await queue('ben')).body).toMatchObject({ waiting: [{ id: link.slice(3), version: 1, askedBy: 'ana@example.org' }], more: false })
    expect((await decide('ben', 1, 'changes', 'Add a ledger')).status).toBe(200)
    expect((await queue('ben')).body).toEqual({ waiting: [], more: false })
    expect((await queue('cat')).body.waiting).toHaveLength(1)
    expect((await queue('eve')).body.waiting).toEqual([])
    expect((await state()).reviews[0]).toMatchObject({ version: 1, outcome: 'changes', decisions: [{ by: 'ben@example.org', outcome: 'changes', reason: 'Add a ledger' }] })

    // A publish and a decision land at the same moment: the approval stays on version 1.
    const [published, decided] = await Promise.all([publish(1, NEXT), decide('cat', 1, 'approve')])
    expect(published.status).toBe(200)
    expect(decided).toEqual({ status: 200, body: { version: 1, outcome: 'changes' } })
    expect((await state()).reviews.map((one: { version: number; outcome: string }) => [one.version, one.outcome])).toEqual([[1, 'changes']])
    expect((await state()).version).toBe(2)

    expect((await ask(2, ['ben@example.org', 'cat@example.org'])).status).toBe(201)
    const both = await Promise.all([decide('ben', 2, 'approve'), decide('cat', 2, 'approve')])
    expect(both.map((one) => one.status)).toEqual([200, 200])
    const approved = await state('ben')
    expect(approved.approved.version).toBe(2)
    expect(approved.approved.by.toSorted()).toEqual(['ben@example.org', 'cat@example.org'])
    expect(approved.reviews[0]).toMatchObject({ version: 2, inHistory: true, outcome: 'approved', mine: { outcome: 'approve' }, canDecide: true })

    expect((await publish(2)).status).toBe(200)
    expect(await state('ben')).toMatchObject({ version: 3, approved: { version: 2 } })

    // A reviewer decides at the moment someone else is put in their place: one of the two lands, never both.
    expect((await ask(3, ['ben@example.org'])).status).toBe(201)
    const [replaced, landed] = await Promise.all([
      call('ana', 'POST', '/review', { action: 'replace', linkMadeAt: new Date(START).toISOString(), version: 3, reviewer: 'ben@example.org', by: 'cat@example.org' }),
      decide('ben', 3, 'approve'),
    ])
    expect([[200, 403], [409, 200]]).toContainEqual([replaced.status, landed.status])
    const wasReplaced = replaced.status === 200
    expect((await state()).reviews[0]).toMatchObject({ version: 3, outcome: wasReplaced ? 'waiting' : 'approved', reviewers: [{ by: wasReplaced ? 'cat@example.org' : 'ben@example.org' }] })
    expect((await state()).reviews[0].replaced).toHaveLength(wasReplaced ? 1 : 0)

    // A reviewer who is removed can neither read nor decide; their decision stays.
    expect((await call('ana', 'POST', '/access', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    expect(await call('ben', 'GET', '/review')).toEqual(denied)
    expect(await decide('ben', 2, 'changes', 'Too late')).toEqual(denied)
    expect((await state()).reviews[1].reviewers).toMatchObject([{ by: 'ben@example.org', canOpen: false, decision: { outcome: 'approve' } }, { by: 'cat@example.org', canOpen: true }])
    // Another Workspace is not even told that there is a link.
    expect(await call('eve', 'GET', '/review')).toEqual(gone)
    expect(await call('eve', 'POST', '/review', { action: 'approve', linkMadeAt: new Date(START).toISOString(), version: 2, reason: '' })).toEqual(gone)

    // Made again under the same id, the link is another one: nothing asked or decided for the old one carries over.
    expect((await call('ana', 'DELETE')).status).toBe(204)
    expect((await db.collection(`shares/${link.slice(3)}/reviews`).get()).empty).toBe(true)
    now += DAY
    expect((await publish()).status).toBe(201)
    expect(await state()).toMatchObject({ version: 1, approved: null, reviews: [] })
    expect(await decide('ana', 1, 'approve')).toEqual({ status: 409, body: { error: 'none' } })
    expect(await ask(1, ['ben@example.org'])).toEqual({ status: 409, body: { error: 'none' } })
    expect((await call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const made = (await state()).linkMadeAt
    expect((await call('ana', 'POST', '/review', { action: 'request', linkMadeAt: made, version: 1, reviewers: ['ben@example.org'] })).status).toBe(201)
    now += 31 * DAY
    expect(await call('ana', 'GET', '/review')).toEqual(gone)
    // Published again before the TTL took the old review: the link starts with none, also after the next renewal.
    expect((await publish(1)).status).toBe(200)
    expect((await publish(2)).status).toBe(200)
    expect(await state()).toMatchObject({ version: 3, approved: null, reviews: [] })
  } finally {
    await db.recursiveDelete(db.collection('shares').doc(link.slice(3)))
    await db.terminate()
  }
}, 30_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('moves each review to the renewed expiry in the publish, without a new index, and takes it away on stop', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  const id = crypto.randomUUID()
  const root = db.collection('shares').doc(id)
  const reviews = root.collection('reviews')
  try {
    const records = shareRecords(firestoreShareDb(db))
    const createdAt = new Date()
    const expiresAt = new Date(Date.now() + DAY)
    const initial = {
      mode: 'team' as const, teamDomain: 'example.org', title: 'Shop', diagramJson: JSON.stringify(DIAGRAM), version: 1,
      ownerUid: 'ana', publisherUid: 'ana', publishedBy: 'ana@example.org', access: { audience: 'named' as const, readers: [], publishers: [], changes: [] },
      createdAt, updatedAt: createdAt, expiresAt,
    }
    await records.publishVersion(id, initial, null, 20)
    const link = (await records.get(id))!
    const ana = { uid: 'ana', email: 'ana@example.org' }
    const ben = { uid: 'ben', email: 'ben@example.org' }
    expect(await records.changeAccess(id, link, (current) => changeAccess(current, ana, { action: 'add-reader', email: ben.email }, Date.now()))).toMatchObject({ ok: true })
    // The first open of a reader binds their address to their account, as `mayOpen` does for a request.
    expect(await records.changeAccess(id, link, (current) => bindReader(current, ben))).toMatchObject({ ok: true })
    const made = createdAt.toISOString()
    const askedAt = new Date()
    expect(await records.review(link, ana, { action: 'request', linkMadeAt: made, version: 1, reviewers: [ben.email] })).toEqual({ version: 1, outcome: 'waiting' })
    const row = reviews.doc('1')
    const stored = (await row.get()).data()!
    expect(stored).toMatchObject({ n: 1, linkMadeAt: Timestamp.fromDate(createdAt), expiresAt: Timestamp.fromDate(expiresAt) })
    expect(stored.askedAt).toBeInstanceOf(Timestamp)
    expect(stored.askedAt.toDate().getTime()).toBeGreaterThanOrEqual(askedAt.getTime())
    expect(await records.review(link, ben, { action: 'approve', linkMadeAt: made, version: 1, reason: '' })).toEqual({ version: 1, outcome: 'approved' })
    expect(await records.review(link, ben)).toMatchObject({ version: 1, approved: { version: 1, by: [ben.email] } })

    const renewed = new Date(Date.now() + 2 * DAY)
    // A link for named readers tells no channel, so its publish comes back `quiet`.
    expect(await records.publishVersion(id, { ...initial, version: 2, diagramJson: JSON.stringify(NEXT), expiresAt: renewed }, 1, 20)).toBe('quiet')
    const moved = (await row.get()).data()!
    expect(moved.expiresAt).toEqual(Timestamp.fromDate(renewed))
    expect(moved.linkMadeAt).toEqual(Timestamp.fromDate(createdAt))
    expect(moved.askedAt).toEqual(stored.askedAt)
    expect(await records.review(link, ana)).toMatchObject({ version: 2, approved: { version: 1 }, reviews: [{ version: 1, inHistory: true, outcome: 'approved' }] })

    await records.deleteTeam(id, link)
    expect((await reviews.get()).empty).toBe(true)
  } finally {
    await db.recursiveDelete(root)
    await db.terminate()
  }
}, 30_000)
