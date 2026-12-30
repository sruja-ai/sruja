import { describe, expect, it, vi } from 'vitest'
import type { ReviewView } from '../../../src/io/linkReview.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { DAY, READ_LIMIT, type Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'

const NOW = Date.UTC(2026, 11, 24)
const ID = 'abcdefghijklmnop'
const LINK = '/s/' + ID
const REVIEW = LINK + '/review'
const MADE = new Date(NOW).toISOString()
const person = (uid: string) => ({ uid, email: uid + '@example.org', emailVerified: true, hd: 'example.org', authTime: NOW / 1000, signInProvider: 'google.com' })
const owner = person('ana')
const reader = person('ben')
const peer = person('cat')
const publisher = person('dan')
const colleague = person('eve')
const diagram = {
  version: 1, layout: {}, dismissed: [], packs: [],
  nodes: [{ id: 'a', name: 'Checkout', type: 'service', props: {} }, { id: 'db', name: 'Orders', type: 'database', props: { backups: false } }],
  edges: [{ id: 'e', from: 'a', to: 'db', label: 'Writes', props: {} }],
}
const next = { ...diagram, nodes: [...diagram.nodes, { id: 'q', name: 'Queue', type: 'service', props: {} }] }
const request = (version = 1, reviewers = [reader.email, peer.email], linkMadeAt = MADE) => ({ action: 'request', linkMadeAt, version, reviewers })
const changes = (version: number, reason = 'Orders needs a backup') => ({ action: 'changes', linkMadeAt: MADE, version, reason })
const approve = (version: number, linkMadeAt = MADE) => ({ action: 'approve', linkMadeAt, version, reason: '' })
const gone = { status: 404, body: { error: 'none' } }
const unavailable = { status: 409, body: { error: 'none' } }
const denied = { status: 403, body: { error: 'restricted' } }
const notYours = { status: 403, body: { error: 'word' } }
const notAReviewer = { status: 400, body: { error: 'reviewers' } }

async function world(audience?: 'named' | 'workspace') {
  let now = NOW
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(now))
  const post = vi.fn(async () => true)
  const env: Env = {
    RECORDS: records, NOTIFY: { post }, REVIEW_WRITES: true, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  async function call(who: Who | null, method = 'GET', path = REVIEW, body?: unknown, version?: number) {
    const headers = new Headers()
    if (who) headers.set('Authorization', 'Bearer ' + who.uid)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (version) headers.set(VERSION_HEADER, String(version))
    const asked = new Request('https://example.org' + path, { headers, method, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const response = await answer(asked, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const change = (body: unknown, who: Who | null = owner) => call(who, 'POST', REVIEW, body)
  const access = (action: string, email?: string, who: Who = owner) => call(who, 'POST', LINK + '/access', { action, email })
  const publish = (version?: number, file: unknown = diagram, who: Who = owner) => call(who, 'PUT', LINK, { title: 'Shop', diagram: file, days: 30, audience: version ? undefined : audience }, version)
  const state = async (who: Who = owner) => (await call(who)).body
  const review = async (version = 1, who: Who = owner): Promise<ReviewView> => (await state(who)).reviews.find((one: ReviewView) => one.version === version)!
  /** Asks for a review of a version as the link is now, and expects it taken. */
  const ask = async (version = 1, reviewers: string[] = [reader.email, peer.email], who: Who = owner) => {
    const result = await change({ action: 'request', linkMadeAt: (await state(who)).linkMadeAt, version, reviewers }, who)
    expect(result.status, JSON.stringify(result)).toBe(201)
  }
  /** Names each one as a reader, and has them open the link once, which binds their address to their account. */
  const readers = async (...who: Who[]) => {
    for (const one of who) {
      expect((await access('add-reader', one.email)).status).toBe(200)
      expect((await call(one)).status).toBe(200)
    }
  }
  expect((await publish()).status).toBe(201)
  return { env, db, records, post, call, change, access, publish, state, review, ask, readers, advance: (days: number) => now += days * DAY }
}

/** What waits for one person, asked from the service over the same store. */
async function waiting(who: Who | null, db: ReturnType<typeof aFakeDb>, now = NOW) {
  const asked = new Request('https://example.org/reviews', { headers: who ? { Authorization: 'Bearer ' + who.uid } : {} })
  const env: Env = {
    RECORDS: shareRecords(db, () => new Date(now)), clientAddress: () => '192.0.2.1', verifyFirebase: async () => who,
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  const response = await answer(asked, env, () => now)
  return { status: response.status, body: await response.json() }
}

describe('team link review', () => {
  it('asks for a review, is asked for changes, approves the next version, and keeps the latest and the approved version apart', async () => {
    const { change, state, publish, ask, review, readers, advance } = await world('named')
    await readers(reader, peer)
    expect(await change(request(1, ['ben@example.org', 'cat@example.org']))).toEqual({ status: 201, body: { version: 1, outcome: 'waiting' } })
    expect(await change(changes(1), reader)).toEqual({ status: 200, body: { version: 1, outcome: 'changes' } })
    const decided = { by: reader.email, at: MADE, outcome: 'changes', reason: 'Orders needs a backup' }
    expect(await review(1, peer)).toMatchObject({
      version: 1, inHistory: true, askedBy: owner.email, askedAt: MADE, publishedBy: owner.email, outcome: 'changes',
      reviewers: [{ by: reader.email, decision: decided }, { by: peer.email, decision: null }],
      decisions: [decided], mine: null, canDecide: true,
    })
    expect((await state()).approved).toBeNull()

    advance(1)
    expect((await publish(1, next)).status).toBe(200)
    await ask(2)
    expect(await change(approve(2), reader)).toEqual({ status: 200, body: { version: 2, outcome: 'waiting' } })
    expect(await change(approve(2), peer)).toEqual({ status: 200, body: { version: 2, outcome: 'approved' } })
    expect((await state(peer)).approved).toEqual({ version: 2, by: [reader.email, peer.email], at: new Date(NOW + DAY).toISOString() })
    expect(await review(2, reader)).toMatchObject({ outcome: 'approved', mine: { outcome: 'approve' }, canDecide: true })
    expect((await state()).reviews.map((one: ReviewView) => one.version)).toEqual([2, 1])

    advance(1)
    await publish(2, next)
    const after = await state(reader)
    expect(after.version).toBe(3)
    expect(after.approved.version).toBe(2)
    expect(after.canRequest).toBe(false)
    expect((await state()).canRequest).toBe(true)
  })

  it('never lets a decision land on a newer version, beside a publish at the same moment or from a stale tab', async () => {
    const { change, publish, ask, state, readers } = await world('named')
    await readers(reader, peer)
    await ask()
    const [published, decided] = await Promise.all([publish(1, next), change(approve(1), reader)])
    expect(published.status).toBe(200)
    expect(decided).toEqual({ status: 200, body: { version: 1, outcome: 'waiting' } })
    expect((await state()).reviews.map((one: ReviewView) => [one.version, one.outcome])).toEqual([[1, 'waiting']])
    // Asked about version 1 from a tab that never saw version 2.
    expect(await change(approve(1), peer)).toEqual({ status: 200, body: { version: 1, outcome: 'approved' } })
    expect((await state()).approved.version).toBe(1)
    expect(await change(approve(2), reader)).toEqual(unavailable)
    await ask(2)
    expect(await state(reader)).toMatchObject({ version: 2, approved: { version: 1 }, reviews: [{ version: 2, outcome: 'waiting', decisions: [] }, { version: 1, outcome: 'approved' }] })
  })

  it('lets only a current publisher ask, and only for people who can review the version', async () => {
    const { call, change, publish, access, state, readers } = await world('named')
    await readers(reader, colleague, publisher)
    expect(await change(request(1, [colleague.email]), reader)).toEqual(notYours)
    expect(await call({ ...owner, hd: 'elsewhere.org' })).toEqual(gone)
    expect(await call(null)).toEqual(gone)
    expect(await call({ ...owner, hd: undefined })).toEqual({ status: 403, body: { error: 'team' } })
    expect(await call({ ...owner, authTime: 0 })).toEqual({ status: 401, body: { error: 'word' } })
    // Nobody who can count: the person asking alone, or with the publisher of the version.
    for (const reviewers of [[owner.email], [' ana@example.org ', 'ANA@example.org'], []]) expect(await change(request(1, reviewers))).toEqual(notAReviewer)
    // Someone who cannot open the link, an address of another Workspace, or one that is not an address.
    for (const reviewers of [['zed@example.org'], ['ben@elsewhere.org'], ['ben']]) expect(await change(request(1, reviewers))).toEqual(notAReviewer)
    expect(await change(request(1, [reader.email, 'ben@example.org']), { ...owner, emailVerified: false })).toEqual(notYours)
    expect((await state(reader)).canRequest).toBe(false)

    await access('invite', publisher.email)
    expect(await change(request(1, [colleague.email]), publisher)).toEqual(notYours)
    await access('accept-invitation', undefined, publisher)
    expect((await state(publisher)).canRequest).toBe(true)
    expect((await publish(1, next, publisher)).status).toBe(200)
    expect(await change(request(2, [publisher.email]))).toEqual(notAReviewer)
    expect(await change(request(2, ['Dan@Example.org', reader.email]))).toEqual(notAReviewer)
    expect((await change(request(2, [reader.email, ' Eve@Example.org ']), publisher)).status).toBe(201)
    expect((await state()).reviews[0]).toMatchObject({ version: 2, askedBy: publisher.email, publishedBy: publisher.email, reviewers: [{ by: reader.email }, { by: colleague.email }] })
    await access('remove', publisher.email)
    expect(await change(request(1, [reader.email]), publisher)).toEqual(notYours)
    expect((await state(publisher)).canRequest).toBe(false)
  })

  it('lets any address of the Workspace review an open link, and only a named one a restricted link', async () => {
    const { call, change, publish, state } = await world('workspace')
    expect((await change(request(1, [colleague.email, 'someone@example.org']))).status).toBe(201)
    expect((await state()).reviews[0].reviewers.map((one: { by: string }) => one.by)).toEqual([colleague.email, 'someone@example.org'])
    expect(await change(request(1, ['ben@example.org']))).toEqual({ status: 409, body: { error: 'review-exists' } })
    await publish(1, next)
    await call(owner, 'POST', LINK + '/access', { action: 'set-audience', audience: 'named' })
    expect(await change(request(2, ['someone@example.org']))).toEqual(notAReviewer)
    expect(await change(request(2, [colleague.email]))).toEqual(notAReviewer)
    await call(owner, 'POST', LINK + '/access', { action: 'add-reader', email: colleague.email })
    expect((await change(request(2, [colleague.email]))).status).toBe(201)
    expect(await change(approve(2), colleague)).toEqual({ status: 200, body: { version: 2, outcome: 'approved' } })
  })

  it('requires only the two assigned decisions on a restricted link with 100 readers', async () => {
    const { call, ask, change, db, review } = await world('named')
    const viewers = Array.from({ length: 98 }, (_, i) => person('viewer' + i))
    const path = LINK + '/access'
    const { revision } = (await call(owner, 'GET', path)).body
    const emails = [reader, peer, ...viewers].map(who => who.email)
    expect((await call(owner, 'POST', path, { revision, change: { action: 'add-readers', emails } })).status).toBe(200)
    await ask(1, [reader.email, peer.email])
    for (const viewer of viewers) expect((await waiting(viewer, db)).body.waiting).toEqual([])
    expect(await review(1, viewers[0])).toMatchObject({ canDecide: false, mine: null })
    expect(await change(approve(1), viewers[0])).toEqual(notYours)
    expect((await change(approve(1), reader)).body.outcome).toBe('waiting')
    expect((await change(approve(1), peer)).body.outcome).toBe('approved')
    expect((await review()).reviewers).toHaveLength(2)
  })

  it('lists only outstanding assignments across retained versions for a manager', async () => {
    const { call, change, publish, ask, readers, access } = await world('named')
    await readers(reader, peer)
    await ask()
    await change(approve(1), reader)
    await publish(1, next)
    await ask(2, [peer.email])
    await access('remove-reader', peer.email)
    const list = (who: Who) => call(who, 'GET', REVIEW + '?view=assignments')
    expect(await list(owner)).toEqual({ status: 200, body: { assignments: [
      { version: 2, email: peer.email }, { version: 1, email: peer.email },
    ] } })
    expect((await list(reader)).status).toBe(403)
    expect(await list(peer)).toEqual(denied)
  })

  it('shows only managers how many outstanding decisions need access restored', async () => {
    const { call, ask, change, access, db } = await world('workspace')
    await ask()
    const scan = async (who: Who) => (await call(who, 'GET', REVIEW + '?view=standing')).body
    expect((await scan(owner)).missingAccess).toBe(0)
    await change(approve(1), reader)
    await access('add-reader', colleague.email)
    expect((await call(owner, 'POST', LINK + '/access', { action: 'set-audience', audience: 'named' })).status).toBe(200)
    const standing = { linkMadeAt: MADE, version: 1, outcome: 'waiting', total: 2, approved: 1, changes: 0, lastApproved: null }
    expect(await scan(owner)).toEqual({ ...standing, missingAccess: 1 })
    expect(await scan(colleague)).toEqual(standing)
    expect((await waiting(peer, db)).body.waiting).toEqual([])
    expect(await change(approve(1), peer)).toEqual(denied)
    await access('add-reader', peer.email)
    expect((await scan(owner)).missingAccess).toBe(0)
    expect((await waiting(peer, db)).body.waiting).toHaveLength(1)
    expect((await change(approve(1), peer)).body.outcome).toBe('approved')
    expect(await scan(owner)).not.toHaveProperty('missingAccess')
  })

  it('lets only a named reviewer decide, never the person who asked or the publisher of the version', async () => {
    const { change, db, ask, state, publish, access, review, readers } = await world('named')
    await readers(reader, colleague, publisher)
    await ask(1, [reader.email])
    for (const who of [owner, colleague, publisher]) expect(await change(approve(1), who)).toEqual(notYours)
    expect((await state(colleague)).reviews[0]).toMatchObject({ canDecide: false, mine: null })
    // A review stored with the publisher of its version among its reviewers, as no request can be stored: they still cannot decide.
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    await publish(1, next, publisher)
    await ask(2, [reader.email])
    const doc = db.collection(`shares/${ID}/reviews`).doc('2')
    const kept = (await doc.get()).data!()!
    const stored = JSON.parse(String(kept.review))
    stored.reviewers.push({ email: publisher.email })
    await doc.set({ ...kept, review: JSON.stringify(stored) })
    expect(await change(approve(2), publisher)).toEqual(notYours)
    expect(await change(changes(2), { ...reader, email: owner.email })).toEqual(notYours)
    expect(await review(2, publisher)).toMatchObject({ canDecide: false })
  })

  it('checks access again during a read, a request and a decision, and keeps every decision made before', async () => {
    const { call, change, access, ask, records, state, readers } = await world('named')
    await readers(reader, peer, publisher)
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    await ask()
    await change(approve(1), peer)
    const before = await state()
    const land = records.review.bind(records)
    const check = async (action: 'read' | 'request' | 'decide', refused: Who) => {
      vi.spyOn(records, 'review').mockImplementationOnce(async (...args) => {
        await access('remove' + (action === 'request' ? '' : '-reader'), refused.email)
        return land(...args)
      })
      const result = action === 'read' ? await call(refused) : action === 'request' ? await change(request(1, [reader.email]), refused) : await change(approve(1), refused)
      expect(result, action).toEqual(action === 'request' ? notYours : denied)
      if (action !== 'request') expect(await call(refused)).toEqual(denied)
      expect((await state()).reviews.flatMap((one: ReviewView) => one.decisions)).toEqual(before.reviews.flatMap((one: ReviewView) => one.decisions))
      await access('add-reader', refused.email)
    }
    await check('read', reader)
    await check('decide', reader)
    await check('request', publisher)
  })

  it('keeps the decision of a reviewer who lost access, who can then neither read nor decide', async () => {
    const { call, change, access, ask, review, state, readers } = await world('named')
    await readers(reader, peer)
    await ask()
    await change(approve(1), reader)
    await access('remove-reader', reader.email)
    expect(await call(reader)).toEqual(denied)
    expect(await change(approve(1), reader)).toEqual(denied)
    expect((await review()).reviewers[0]).toEqual({ by: reader.email, canOpen: false, decision: { by: reader.email, at: MADE, outcome: 'approve', reason: '' } })
    expect((await state()).approved).toBeNull()
    // The account the address was bound to decides, not another account given the address since.
    await access('add-reader', reader.email)
    const again = { ...reader, uid: 'ben-again' }
    expect((await call(again)).status).toBe(200)
    expect(await change(approve(1), again)).toEqual(notYours)
    expect((await review()).decisions).toHaveLength(1)
  })

  it('refuses a stopped, expired or remade link, and a request or decision written for an earlier link under the id', async () => {
    const { call, change, publish, ask, state, readers, advance } = await world('named')
    await readers(reader)
    await ask(1, [reader.email])
    expect((await call(owner, 'DELETE', LINK)).status).toBe(204)
    expect(await call(owner)).toEqual(gone)
    expect(await change(request(1, [reader.email]))).toEqual(gone)
    advance(1)
    expect((await publish()).status).toBe(201)
    expect(await state()).toMatchObject({ version: 1, approved: null, reviews: [] })
    expect(await change(request(1, [reader.email]))).toEqual(unavailable)
    expect(await change(approve(1), owner)).toEqual(unavailable)
    await readers(reader)
    await ask(1, [reader.email])
    const fresh = { ...owner, authTime: (NOW + 31 * DAY) / 1000 }
    advance(31)
    expect(await call(fresh)).toEqual(gone)
    expect(await change(request(1, [reader.email]), fresh)).toEqual(gone)
    // The owner brings the link back before the TTL took the old review. It stays away, at a later renewal too.
    expect((await publish(1, next, fresh)).status).toBe(200)
    expect((await state(fresh)).reviews).toEqual([])
    expect((await publish(2, next, fresh)).status).toBe(200)
    expect((await state(fresh)).reviews).toEqual([])
    expect((await change({ ...request(1, [reader.email]), linkMadeAt: (await state(fresh)).linkMadeAt }, fresh)).status).toBe(201)
  })

  it('says when the version decided on left the history, keeps its decisions, and decides nothing more on it', async () => {
    const { change, publish, ask, review, state, readers } = await world('named')
    await readers(reader, peer)
    await ask()
    await change(approve(1), reader)
    await change(approve(1), peer)
    for (let n = 1; n <= 20; n++) expect((await publish(n, next)).status).toBe(200)
    const decided = [{ outcome: 'approve' }, { outcome: 'approve' }]
    expect(await review()).toMatchObject({ version: 1, inHistory: false, outcome: 'approved', decisions: decided })
    expect((await state()).approved.version).toBe(1)
    expect(await change(approve(1), reader)).toEqual(unavailable)
    expect(await change(request(1, [reader.email]))).toEqual(unavailable)
    expect(await change(request(22, [reader.email]))).toEqual(unavailable)
    expect(await change(approve(21), reader)).toEqual(unavailable)
    expect((await change(request(2, [reader.email]))).status).toBe(201)
    expect(await review()).toMatchObject({ inHistory: false, decisions: decided })
  })

  it('refuses a decision where the version holds other content than when its review was asked for', async () => {
    const { change, db, ask, readers } = await world('named')
    await readers(reader)
    await ask(1, [reader.email])
    const version = db.collection(`shares/${ID}/versions`).doc('1')
    await version.set({ ...(await version.get()).data!()!, diagramJson: JSON.stringify(next) })
    expect(await change(approve(1), reader)).toEqual(unavailable)
  })

  it('keeps every decision, with the latest of each reviewer the one that stands', async () => {
    const { change, ask, review, readers, advance } = await world('named')
    await readers(reader, peer)
    await ask()
    await change(approve(1), reader)
    await change(changes(1, 'Still no backup'), reader)
    expect(await review()).toMatchObject({ outcome: 'changes', decisions: [{ outcome: 'approve' }, { outcome: 'changes', reason: 'Still no backup' }] })
    expect(await review(1, reader)).toMatchObject({ outcome: 'changes', mine: { outcome: 'changes', reason: 'Still no backup' } })
    advance(1)
    expect(await change(approve(1), reader)).toEqual({ status: 200, body: { version: 1, outcome: 'waiting' } })
    expect(await review()).toMatchObject({ outcome: 'waiting', decisions: [{ at: MADE }, { at: MADE }, { at: new Date(NOW + DAY).toISOString() }] })
  })

  it('lets each reviewer decide ten times on a version, and never use up what another needs', async () => {
    const { change, ask, review, readers } = await world('named')
    await readers(reader, peer)
    await ask()
    for (let n = 1; n <= 10; n++) expect((await change(approve(1), reader)).status).toBe(200)
    expect(await change(changes(1), reader)).toEqual({ status: 400, body: { error: 'reviews-full' } })
    expect(await review(1, reader)).toMatchObject({ canDecide: false, mine: { outcome: 'approve' } })
    expect((await review(1, peer)).canDecide).toBe(true)
    expect(await change(approve(1), peer)).toEqual({ status: 200, body: { version: 1, outcome: 'approved' } })
    expect((await review()).decisions).toHaveLength(11)
  })

  it('takes the owner of a restricted link as a reviewer, before and after a handover', async () => {
    const { access, change, publish, ask, review, state, readers } = await world('named')
    await readers(reader, publisher)
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    await publish(1, next, publisher)
    await ask(2, [owner.email, reader.email], publisher)
    expect((await review(2, publisher)).reviewers.map((one) => one.canOpen)).toEqual([true, true])
    await access('offer', reader.email)
    expect((await access('accept-ownership', undefined, reader)).status).toBe(200)
    // A plain reader is not told who can open the link. The new owner and the publisher are.
    expect((await review(2, reader)).reviewers.map((one) => one.canOpen)).toEqual([true, true])
    expect((await review(2, owner)).reviewers).toEqual([{ by: owner.email, decision: null }, { by: reader.email, decision: null }])
    for (const who of [owner, reader]) expect((await change(approve(2), who)).status).toBe(200)
    expect((await state(owner)).approved.version).toBe(2)
  })

  it('lets an account named under two addresses decide in one place only', async () => {
    const { change, ask, review } = await world('workspace')
    const renamed = { ...reader, email: 'ben2@example.org' }
    await ask(1, [renamed.email, reader.email])
    expect(await change(approve(1), reader)).toEqual({ status: 200, body: { version: 1, outcome: 'waiting' } })
    expect(await change(approve(1), renamed)).toEqual({ status: 200, body: { version: 1, outcome: 'waiting' } })
    expect((await review()).reviewers.map((one) => one.decision === null)).toEqual([true, false])
    // The place nobody else can fill is given to another person.
    expect(await change({ action: 'replace', linkMadeAt: MADE, version: 1, reviewer: renamed.email, by: peer.email })).toEqual({ status: 200, body: { version: 1, outcome: 'waiting' } })
    expect(await change(approve(1), peer)).toEqual({ status: 200, body: { version: 1, outcome: 'approved' } })
  })

  it('lets the owner or the person who asked replace a reviewer who has not decided, and nobody else', async () => {
    const { access, change, publish, ask, review, db } = await world('workspace')
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    await access('invite', peer.email)
    await access('accept-invitation', undefined, peer)
    await publish(1, next, publisher)
    await ask(2, ['bne@example.org', colleague.email], publisher)
    const replace = (by: string, who: Who = publisher, was = 'bne@example.org', version = 2) => change({ action: 'replace', linkMadeAt: MADE, version, reviewer: was, by }, who)
    // Another publisher, a plain reader, and a reviewer of the version.
    for (const who of [peer, reader, colleague]) expect(await replace(reader.email, who)).toEqual(notYours)
    expect((await review(2, peer)).canReplace).toBe(false)
    expect((await review(2, owner)).canReplace).toBe(true)
    // Nobody who could not have been asked, and nobody twice.
    for (const by of [publisher.email, colleague.email, 'ben@elsewhere.org', 'ben', '']) expect(await replace(by), by).toEqual(notAReviewer)
    for (const by of [owner.email, publisher.email]) expect(await replace(by, owner), by).toEqual(notAReviewer)
    expect(await replace(reader.email, publisher, 'nobody@example.org')).toEqual(unavailable)
    expect(await replace(reader.email, publisher, 'bne@example.org', 1)).toEqual(unavailable)
    expect(await change({ action: 'replace', linkMadeAt: new Date(NOW - 1).toISOString(), version: 2, reviewer: 'bne@example.org', by: reader.email }, publisher)).toEqual(unavailable)
    expect(await replace(' Ben@Example.org ', owner, 'BNE@example.org')).toEqual({ status: 200, body: { version: 2, outcome: 'waiting' } })
    expect((await waiting({ ...reader, uid: 'typo', email: 'bne@example.org' }, db)).body.waiting).toEqual([])
    // Every reader is told who was taken off, also someone who cannot change it. No answer has an account id.
    const swap = { by: owner.email, at: new Date(NOW).toISOString(), from: 'bne@example.org', to: reader.email }
    for (const who of [owner, peer, colleague]) expect((await review(2, who)).replaced).toEqual([swap])
    expect((await waiting(reader, db)).body.waiting).toHaveLength(1)
    expect((await change(approve(2), reader)).status).toBe(200)
    // What was decided is never taken away.
    expect(await replace(peer.email, publisher, reader.email)).toEqual(unavailable)
    expect((await review(2)).decisions).toHaveLength(1)
    await access('remove', publisher.email)
    expect(await replace(peer.email, publisher, colleague.email)).toEqual(notYours)
  })

  it('keeps every replacement, and refuses one more than it can keep', async () => {
    const { change, ask, review } = await world('workspace')
    await ask(1, ['p0@example.org'])
    const replace = (at: number) => change({ action: 'replace', linkMadeAt: MADE, version: 1, reviewer: `p${at}@example.org`, by: `p${at + 1}@example.org` })
    for (let at = 0; at < 20; at++) expect((await replace(at)).status).toBe(200)
    expect(await replace(20)).toEqual({ status: 400, body: { error: 'reviews-full' } })
    const kept = await review(1)
    expect(kept.replaced.map((one) => one.from)).toEqual(Array.from({ length: 20 }, (_, at) => `p${at}@example.org`))
    expect(kept.reviewers).toMatchObject([{ by: 'p20@example.org' }])
  })

  it('refuses malformed requests, and the second of two requests for one version asked at once', async () => {
    const { change, state, db, readers } = await world('named')
    await readers(reader)
    for (const body of [
      null, ' ', {}, [], { ...request(), version: undefined }, { ...request(), version: 1.1 }, { ...request(), version: 0 }, { ...request(), version: '1' },
      { ...request(), linkMadeAt: undefined }, { ...request(), reviewers: 'ben@example.org' }, { ...request(), reviewers: [1] }, { ...request(), note: 1 },
      { ...request(), note: 'x'.repeat(501) }, { ...approve(1), reason: 1 }, { ...approve(1), reason: 'x'.repeat(1001) },
      { action: 'changes', linkMadeAt: MADE, version: 1, reason: ' ' }, { action: 'changes', linkMadeAt: MADE, version: 1 },
      { action: 'sign-off', linkMadeAt: MADE, version: 1 }, { action: 'replace', linkMadeAt: MADE, version: 1, reviewer: reader.email },
    ]) expect((await change(body)).status, JSON.stringify(body)).toBe(400)
    expect(await change('{')).toEqual({ status: 400, body: { error: 'word' } })
    expect(await change(request(1, [reader.email, 'ben'.repeat(60) + '@example.org']))).toEqual(notAReviewer)
    await readers(peer)
    const both = await Promise.all([change(request()), change(request())])
    expect(both.map((one) => one.status).sort()).toEqual([201, 409])
    expect(both.find((one) => one.status === 409)?.body).toEqual({ error: 'review-exists' })
    expect((await state()).reviews).toHaveLength(1)
    expect(await db.collection(`shares/${ID}/reviews`).doc('1').get()).toMatchObject({ exists: true })
    expect(await change(approve(1), reader)).toEqual({ status: 200, body: { version: 1, outcome: 'waiting' } })
  })

  it('refuses control and bidi characters in review reasons and notes, leaves out a reason or note with nothing visible in it, and keeps tab and line breaks', async () => {
    const { change, readers, publish } = await world('named')
    await readers(reader, peer)
    const refused = { status: 400, body: { error: 'feedback-message' } }
    for (const bad of ['\u200B'.repeat(3), 'hello\u0000world', 'hello\u202Eworld']) {
      expect(await change(changes(1, bad)), JSON.stringify(bad)).toEqual(refused)
    }
    for (const bad of ['hello\u0000world', 'hello\u202Eworld']) {
      expect(await change({ ...approve(1), reason: bad }), JSON.stringify(bad)).toEqual(refused)
      expect(await change({ ...request(1), note: bad }), JSON.stringify(bad)).toEqual(refused)
    }
    const spaced = 'Line 1\tindented\r\nLine 2'
    expect((await change({ ...request(1), note: spaced })).status).toBe(201)
    // Approving need not say why, and a note is optional, so a reason or a note with nothing visible in it is left out.
    expect((await change({ ...approve(1), reason: '\u200B'.repeat(3) }, peer)).status).toBe(200)
    expect((await change(changes(1, spaced), reader)).status).toBe(200)
    expect((await publish(1, next)).status).toBe(200)
    expect((await change({ ...request(2), note: '\u200B'.repeat(3) })).status).toBe(201)
  })

  it('keeps the format characters that joined emoji, Persian and Sinhala are written with in review reasons and notes', async () => {
    const { change, readers } = await world('named')
    await readers(reader, peer)
    const kept = ['Family 👩\u200D👧\u200D👦', 'این می\u200Cشود', 'Seen: ශ්\u200Dරී ලංකාව', 'A soft\u00ADhyphen']
    // A version is asked for review once, so one note carries every kind of format character.
    const note = 'Family 👩\u200D👧\u200D👦, می\u200Cشود and a soft\u00ADhyphen'
    expect((await change({ ...request(1), note })).status, JSON.stringify(note)).toBe(201)
    for (const reason of kept) {
      expect((await change(changes(1, reason), reader)).status, JSON.stringify(reason)).toBe(200)
    }
  })

  it('treats a review reason of only format characters as missing', async () => {
    const { change, readers } = await world('named')
    await readers(reader, peer)
    for (const reason of ['\u200D'.repeat(3), '\u200C', '\u00AD']) {
      expect(await change(changes(1, reason)), JSON.stringify(reason)).toEqual({ status: 400, body: { error: 'feedback-message' } })
    }
  })

  it('writes nothing until reviews are turned on, and what was decided still reads', async () => {
    const { env, db, call, change, ask, publish, review, readers } = await world('named')
    await readers(reader, peer)
    await ask()
    await change(approve(1), reader)
    env.REVIEW_WRITES = undefined
    const link = db.collection('shares').doc(ID)
    const before = (await link.get()).data?.()
    for (const body of [request(1, [peer.email]), approve(1), changes(1)]) expect(await change(body)).toEqual({ status: 503, body: { error: 'setup' } })
    expect(await change(request(1, [peer.email]), null)).toEqual(gone)
    expect((await link.get()).data?.()).toEqual(before)
    expect((await publish(1, next)).status).toBe(200)
    expect(await review()).toMatchObject({ version: 1, inHistory: true, outcome: 'waiting', decisions: [{ outcome: 'approve' }] })
    expect((await call(owner, 'DELETE', LINK)).status).toBe(204)
    expect(await db.collection(`shares/${ID}/reviews`).doc('1').get()).toMatchObject({ exists: false })
  })

  it('counts every write from the same account limit and asks for a verified address', async () => {
    const { env, change, call, state, ask, readers } = await world('named')
    await readers(reader, peer)
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect(await change(request(1, [peer.email]))).toEqual({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith({ key: 'review:ana' })
    env.UPLOADS = undefined
    const unsure = { ...reader, emailVerified: false }
    expect(await change(request(), unsure)).toEqual(notYours)
    expect(await change(approve(1), unsure)).toEqual(notYours)
    expect((await state(unsure)).reviews).toEqual([])
    await ask()
    expect(await change(approve(1), unsure)).toEqual(notYours)
    expect((await call(unsure)).status).toBe(200)
    expect((await state(unsure)).reviews[0]).toMatchObject({ canDecide: false, mine: null })
    expect((await state({ ...owner, emailVerified: false })).canRequest).toBe(false)
  })

  it('counts every read from the same account limit too', async () => {
    const { env, call } = await world('named')
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect(await call(owner)).toEqual({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith({ key: 'review-read:ana' })
  })

  it('answers the standing projection within the read budget, and refuses with 429 once it is spent', async () => {
    const { env, call } = await world('named')
    const limit = vi.fn(async () => ({ success: true }))
    env.UPLOADS = { limit }
    expect(await call(owner, 'GET', REVIEW + '?view=standing')).toEqual({
      status: 200, body: { linkMadeAt: MADE, version: 1, outcome: 'unrequested', total: 0, approved: 0, changes: 0, lastApproved: null },
    })
    expect(limit).toHaveBeenCalledOnce()
    // The projections take the account's wider read budget (#1002), not the twenty-a-minute one of the full list.
    expect(limit).toHaveBeenCalledWith({ key: 'read:ana', max: READ_LIMIT })
    limit.mockResolvedValueOnce({ success: false })
    expect(await call(owner, 'GET', REVIEW + '?view=standing')).toEqual({ status: 429, body: { error: 'often' } })
  })

  it('answers the assignments projection within the read budget, and refuses with 429 once it is spent', async () => {
    const { env, call } = await world('named')
    const limit = vi.fn(async () => ({ success: true }))
    env.UPLOADS = { limit }
    expect(await call(owner, 'GET', REVIEW + '?view=assignments')).toEqual({ status: 200, body: { assignments: [] } })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith({ key: 'read:ana', max: READ_LIMIT })
    limit.mockResolvedValueOnce({ success: false })
    expect(await call(owner, 'GET', REVIEW + '?view=assignments')).toEqual({ status: 429, body: { error: 'often' } })
  })

  it('counts an unknown view as a full read', async () => {
    const { env, call } = await world('named')
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect(await call(owner, 'GET', REVIEW + '?view=other')).toEqual({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith({ key: 'review-read:ana' })
  })

  it('keeps reviews through listing, unlisting, a publish by someone else and a handover', async () => {
    const { call, access, publish, change, state, ask } = await world('workspace')
    await ask()
    expect((await call(owner, 'PUT', LINK + '/listing')).status).toBe(200)
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    expect((await publish(1, next, publisher)).status).toBe(200)
    expect((await call(owner, 'DELETE', LINK + '/listing')).status).toBe(204)
    await access('offer', peer.email)
    expect((await access('accept-ownership', undefined, peer)).status).toBe(200)
    expect((await state(peer)).reviews).toHaveLength(1)
    expect((await state(owner)).reviews).toHaveLength(1)
    expect((await state(owner)).canRequest).toBe(false)
    expect(await change(request(2, [reader.email]), owner)).toEqual(notYours)
    expect((await change(request(2, [reader.email]), peer)).status).toBe(201)
    expect(await change(approve(2), colleague)).toEqual(notYours)
    expect((await change(approve(1), reader)).status).toBe(200)
    expect((await change(approve(1), peer)).status).toBe(200)
    expect((await state()).approved.version).toBe(1)
  })

  it('ignores a leftover review of an earlier link under the same id, even when it is put back under the new one', async () => {
    const { call, db, publish, state, change, ask, readers, advance } = await world('named')
    await readers(reader, peer)
    await ask()
    const doc = db.collection(`shares/${ID}/reviews`).doc('1')
    const earlier = (await doc.get()).data!()!
    expect((await call(owner, 'DELETE', LINK)).status).toBe(204)
    expect(await doc.get()).toMatchObject({ exists: false })
    advance(1)
    await doc.set(earlier)
    expect((await publish()).status).toBe(201)
    expect((await state()).reviews).toEqual([])
    expect(await change(approve(1), owner)).toEqual(unavailable)
    await readers(reader)
    await ask(1, [reader.email])
    expect((await doc.get()).data?.()).not.toEqual(earlier)
    expect((await state()).reviews).toHaveLength(1)
    await publish(1, next)
    expect((await state()).reviews[0].inHistory).toBe(true)
  })

  it('keeps reviews out of the file, the versions, the directory, the watchers and the channels', async () => {
    const { db, call, change, ask, post, publish, records } = await world('workspace')
    await call(owner, 'PUT', LINK + '/listing')
    await call(owner, 'PUT', LINK + '/hooks', { url: 'https://hooks.slack.com/services/a/bcde' })
    const directory = () => call(reader, 'GET', '/directory')
    const before = await directory()
    const watchers = await records.watchers(ID)
    await ask(1, [reader.email, peer.email])
    await change(changes(1, 'Private reason'), reader)
    expect(await directory()).toEqual(before)
    expect(await records.watchers(ID)).toEqual(watchers)
    expect(post).not.toHaveBeenCalled()
    await publish(1, next)
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce())
    for (const path of [LINK, LINK + '/head', LINK + '/versions', LINK + '/versions/1', LINK + '/versions/2']) {
      expect(JSON.stringify((await call(reader, 'GET', path)).body)).not.toMatch(/Private reason|reviewers|decisions|ben@example/)
    }
    const versions = await db.collection(`shares/${ID}/versions`).get()
    const outputs = [await directory(), post.mock.calls, ...versions.docs.map((doc) => doc.data()), await db.collection('shares').doc(ID).get()]
    expect(JSON.stringify(outputs)).not.toMatch(/Private reason|reviewers|decisions/)
    // Account ids stay in the store: no answer carries one.
    expect(JSON.stringify((await call(reader)).body)).not.toMatch(/"uid"/)
  })

  it('knows the publisher of a version by their account, after their address changed too', async () => {
    const { db, access, change, publish, ask, state } = await world('workspace')
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    expect((await publish(1, next, publisher)).status).toBe(200)
    const renamed = { ...publisher, email: 'dan.new@example.org' }
    await ask(2, [renamed.email])
    expect((await state(renamed)).reviews[0]).toMatchObject({ version: 2, canDecide: false })
    expect(await change(approve(2), renamed)).toEqual(notYours)
    expect((await waiting(renamed, db)).body.waiting).toEqual([])
    expect((await state()).approved).toBeNull()

    // A version that does not say who published it: nobody can be told apart from its publisher.
    const first = db.collection(`shares/${ID}/versions`).doc('1')
    const { publisherUid: _uid, ...kept } = (await first.get()).data!()!
    await first.set({ ...kept, publishedBy: '' })
    expect(await change(request(1, [reader.email]))).toEqual(unavailable)
  })

  it('lists what waits for a reviewer until they decide, and nothing they can no longer open', async () => {
    const { db, access, change, publish, ask, readers, advance, call } = await world('named')
    await readers(reader, peer)
    await ask(1)
    advance(1)
    await publish(1, next)
    await change({ ...request(2), note: 'Look at the queue' })
    const first = { id: ID, title: 'Shop', version: 1, latestVersion: 2, askedBy: owner.email, askedAt: MADE, note: '' }
    const second = { ...first, version: 2, askedAt: new Date(NOW + DAY).toISOString(), note: 'Look at the queue' }
    const list = (who: Who | null) => waiting(who, db, NOW + DAY)
    expect(await list(reader)).toEqual({ status: 200, body: { waiting: [second, first], more: false } })
    for (const who of [owner, publisher]) expect((await list(who)).body).toEqual({ waiting: [], more: false })
    expect((await change(approve(1), reader)).status).toBe(200)
    expect((await list(reader)).body.waiting).toEqual([second])
    expect((await list(peer)).body.waiting).toEqual([second, first])

    // Not another Workspace, a personal account, an old sign-in, an address nobody verified, or nobody at all.
    expect((await list({ ...reader, hd: 'elsewhere.org' })).body.waiting).toEqual([])
    expect(await list({ ...reader, hd: undefined })).toEqual({ status: 403, body: { error: 'team' } })
    expect(await list({ ...reader, authTime: 0 })).toEqual({ status: 401, body: { error: 'word' } })
    expect(await list({ ...reader, emailVerified: false })).toEqual(notYours)
    expect(await list(null)).toEqual({ status: 401, body: { error: 'word' } })
    // Another account that was given the address since is not the reader the link was opened to.
    expect((await list({ ...reader, uid: 'ben-again' })).body.waiting).toEqual([])

    await access('remove-reader', reader.email)
    expect((await list(reader)).body.waiting).toEqual([])
    await access('add-reader', reader.email)
    expect((await list(reader)).body.waiting).toEqual([second])
    const row = db.collection(`shares/${ID}/reviews`).doc('2')
    const kept = (await row.get()).data!()!
    await call(owner, 'DELETE', LINK)
    await row.set(kept)
    expect((await list(reader)).body.waiting).toEqual([])
    expect((await publish()).status).toBe(201)
    await readers(reader)
    expect((await list(reader)).body.waiting).toEqual([])
  })

  it('checks several links at once with a bound, grouping versions and failing the whole queue on a read error', async () => {
    const { records, call, ask, readers } = await world('named')
    await readers(reader)
    await ask(1, [reader.email])
    const links = Array.from({ length: 9 }, (_, i) => ({ id: String(i).padStart(16, '0'), version: 1, askedAt: MADE }))
    vi.spyOn(records, 'reviewsWaitingFor').mockResolvedValue([{ id: ID, version: 1, askedAt: MADE }, ...links, { id: ID, version: 2, askedAt: MADE }])
    const get = records.get.bind(records)
    let active = 0
    let peak = 0
    const reads = vi.spyOn(records, 'get').mockImplementation(async (id, fields) => {
      peak = Math.max(peak, ++active)
      try {
        return await get(id, fields)
      } finally {
        active--
      }
    })
    const list = () => call(reader, 'GET', '/reviews')
    expect(await list()).toMatchObject({ status: 200, body: { waiting: [{ id: ID }] } })
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThanOrEqual(4)
    expect(reads).toHaveBeenCalledTimes(10)
    expect(reads).toHaveBeenCalledWith(ID, 'summary')
    expect(await get(ID, 'summary')).not.toHaveProperty('diagramJson')

    reads.mockImplementation(async id => {
      if (id === links[8]!.id) throw new Error('private link')
      return get(id)
    })
    expect(await list()).toEqual({ status: 503, body: { error: 'unknown' } })
  })

  it('stops opening older links only once the newest 50 accessible requests and one more are known', async () => {
    const { db, call, records, readers, ask, advance, publish } = await world('named')
    await readers(reader, peer)
    await ask()
    advance(1)
    await publish(1, next)
    await ask(2)
    const link = (await db.collection('shares').doc(ID).get()).data!()!
    const version = (await db.collection(`shares/${ID}/versions`).doc('1').get()).data!()!
    const review = (await db.collection(`shares/${ID}/reviews`).doc('1').get()).data!()!
    // The newest link also has the oldest request. It must not displace a newer one from the next batch.
    for (let i = 1; i <= 64; i++) {
      const id = String(i).padStart(16, '0')
      const askedAt = new Date(NOW + i * 1000)
      const stored = JSON.parse(String(review.review))
      stored.asked.at = askedAt.toISOString()
      if (i < 63) await db.collection('shares').doc(id).set(link)
      await db.collection(`shares/${id}/versions`).doc('1').set(version)
      await db.collection(`shares/${id}/reviews`).doc('1').set({ ...review, askedAt, review: JSON.stringify(stored) })
    }
    const reads = vi.spyOn(records, 'get')
    const { body } = await call(reader, 'GET', '/reviews')
    expect(body.more).toBe(true)
    expect(body.waiting.map((one: { id: string }) => one.id)).toEqual([
      ID, ...Array.from({ length: 49 }, (_, i) => String(62 - i).padStart(16, '0')),
    ])
    expect(reads.mock.calls.length).toBeLessThan(65)
  })

  it('says that the waiting reviews could not be read, never that there are none', async () => {
    const { env, records } = await world('named')
    vi.spyOn(records, 'reviewsWaitingFor').mockRejectedValueOnce(new Error('FAILED_PRECONDITION: private words'))
    const asked = new Request('https://example.org/reviews', { headers: { Authorization: 'Bearer ben' } })
    const response = await answer(asked, { ...env, verifyFirebase: async () => reader }, () => NOW)
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'unknown' })
  })
})

it('lists only the current review counts for an authorized portfolio scan and keeps prior approvals separate', async () => {
  const { call, change, readers, ask, publish, access } = await world('named')
  await readers(reader, peer)
  const scan = (who: Who = reader) => call(who, 'GET', REVIEW + '?view=standing')
  const empty = { linkMadeAt: MADE, version: 1, outcome: 'unrequested', total: 0, approved: 0, changes: 0, lastApproved: null }
  expect(await scan()).toEqual({ status: 200, body: empty })
  expect(await scan(colleague)).toEqual(denied)
  await ask()
  await change(approve(1), reader)
  expect((await scan()).body).toEqual({ ...empty, outcome: 'waiting', total: 2, approved: 1 })
  await change(changes(1, 'Private reason'), peer)
  expect((await scan()).body).toEqual({ ...empty, outcome: 'changes', total: 2, approved: 1, changes: 1 })
  await change(approve(1), peer)
  expect((await scan()).body).toEqual({ ...empty, outcome: 'approved', total: 2, approved: 2, lastApproved: 1 })
  await publish(1, next)
  expect((await scan()).body).toEqual({ ...empty, version: 2, lastApproved: 1 })
  await access('remove-reader', reader.email)
  expect(await scan()).toEqual(denied)
})
