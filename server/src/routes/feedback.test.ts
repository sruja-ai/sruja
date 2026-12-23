import { describe, expect, it, vi } from 'vitest'
import type { FeedbackAnchor, FeedbackThread } from '../../../src/io/linkFeedback.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { DAY, type Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'

const NOW = Date.UTC(2026, 11, 24)
const ID = 'abcdefghijklmnop'
const LINK = '/s/' + ID
const FEEDBACK = LINK + '/feedback'
const person = (uid: string) => ({ uid, email: uid + '@example.org', emailVerified: true, hd: 'example.org', authTime: NOW / 1000, signInProvider: 'google.com' })
const owner = person('ana')
const reader = person('ben')
const peer = person('cat')
const publisher = person('dan')
const diagram = {
  version: 1, layout: {}, dismissed: [], packs: [],
  nodes: [{ id: 'a', name: 'Checkout', type: 'service', props: {} }, { id: 'db', name: 'Orders', type: 'database', props: { backups: false } }],
  edges: [{ id: 'e', from: 'a', to: 'db', label: 'Writes', props: {} }],
}
const block = { kind: 'block', diagram: null, id: 'a' } as const
const start = { action: 'start', linkMadeAt: new Date(NOW).toISOString(), version: 1, anchor: block, text: '  <b>private words</b>\nWhy?  ' }
const unavailable = { status: 409, body: { error: 'none' } }
const denied = { status: 403, body: { error: 'restricted' } }

async function world(file: unknown = diagram, audience?: 'named') {
  let now = NOW
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(now))
  const post = vi.fn(async () => true)
  const env: Env = {
    RECORDS: records, NOTIFY: { post }, FEEDBACK_WRITES: true, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  async function call(who: Who | null, method = 'GET', path = FEEDBACK, body?: unknown, version?: number) {
    const headers = new Headers()
    if (who) headers.set('Authorization', 'Bearer ' + who.uid)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (version) headers.set(VERSION_HEADER, String(version))
    const request = new Request('https://example.org' + path, { headers, method, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const response = await answer(request, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const change = (body: unknown, who: Who | null = reader) => call(who, 'POST', FEEDBACK, body)
  const access = (action: string, email?: string, who: Who = owner) => call(who, 'POST', LINK + '/access', { action, email })
  const publish = (version?: number, next = file, who: Who = owner) => call(who, 'PUT', LINK, { title: 'Shop', diagram: next, days: 30, audience: version ? undefined : audience }, version)
  const threads = async (who: Who = owner): Promise<FeedbackThread[]> => (await call(who)).body.threads
  const open = async (who: Who = reader): Promise<string> => {
    const result = await change(start, who)
    expect(result.status).toBe(201)
    return result.body.id
  }
  expect((await publish()).status).toBe(201)
  return { env, db, records, post, call, threads, open, change, access, publish, advance: (days: number) => now += days * DAY }
}

describe('team link feedback', () => {
  it('keeps both concurrent replies, exact trimmed text and verified addresses without publishing', async () => {
    const { call, change, threads } = await world()
    const { body: { id } } = await change({ ...start, by: 'fake', uid: owner.uid, words: 'invented' })
    const before = { by: reader.email, at: new Date(NOW).toISOString(), text: start.text.trim() }
    expect(await threads()).toEqual([{
      id, version: 1, anchor: block, words: 'Checkout', messages: [before], resolved: false, current: true, inHistory: true, canResolve: true,
    }])
    const answers = await Promise.all([owner, peer].map((who) => change({ action: 'reply', id, text: who.uid, by: 'fake' }, who)))
    expect(answers).toEqual(Array(2).fill({ status: 200, body: { id } }))
    const messages = (await threads(reader))[0]!.messages
    expect(messages).toHaveLength(3)
    expect(messages.slice(1)).toEqual(expect.arrayContaining([owner, peer].map(({ uid, email }) => ({ by: email, text: uid, at: before.at }))))
    expect((await call(owner, 'GET', LINK + '/head')).body.version).toBe(1)
    expect((await call(owner, 'GET', LINK + '/versions')).body.versions).toHaveLength(1)
  })

  it.each([
    ['unlisted colleague', peer], ['other Workspace', { ...owner, hd: 'elsewhere.org' }],
    ['personal account', { ...owner, hd: undefined }], ['no token', null], ['old sign-in', { ...owner, authTime: 0 }],
    ['other provider', { ...owner, signInProvider: 'password' }],
  ] as const)('returns only an error on every action for %s', async (_label, who) => {
    const { call, change, open, threads } = await world(diagram, 'named')
    const id = await open(owner)
    for (const body of [undefined, start, { action: 'reply', id, text: 'More' }, { action: 'resolve', id }, { action: 'reopen', id }, {}]) {
      const result = body ? await change(body, who) : await call(who)
      expect([401, 403, 404]).toContain(result.status)
      expect(result.body).toEqual({ error: expect.stringMatching(/^(word|team|none|restricted)$/) })
    }
    expect(await threads()).toMatchObject([{ resolved: false, messages: [{ text: start.text.trim() }] }])
  })

  it.each(['read', 'start', 'reply', 'resolve', 'reopen'])('checks access again during %s and keeps earlier messages', async (action) => {
    const { call, change, access, open, records, threads } = await world(diagram, 'named')
    await access('add-reader', reader.email)
    const id = await open()
    if (action === 'reopen') await change({ action: 'resolve', id })
    const before = await threads()
    const land = records.feedback.bind(records)
    vi.spyOn(records, 'feedback').mockImplementationOnce(async (...args) => {
      await access('remove-reader', reader.email)
      return land(...args)
    })
    const result = action === 'read' ? await call(reader) : await change(action === 'start' ? start : { action, id, text: 'More' })
    expect(result).toEqual(denied)
    expect(await call(reader)).toEqual(denied)
    expect(await threads()).toEqual(before)
  })

  it('restricts state changes by account and records who changed state and when', async () => {
    const { change, open, access, threads, advance, records } = await world()
    const id = await open()
    const resolve = { action: 'resolve', id }
    const reopen = { action: 'reopen', id }
    const role = { status: 403, body: { error: 'word' } }
    expect(await change(resolve, { ...peer, email: reader.email })).toEqual(role)
    expect((await threads(peer))[0]!.canResolve).toBe(false)
    await change(resolve, { ...reader, email: 'new@example.org' })
    expect(await threads()).toMatchObject([{ resolved: true, changed: { by: 'new@example.org', at: new Date(NOW).toISOString() } }])
    expect((await change(reopen, owner)).status).toBe(200)
    await access('invite', publisher.email)
    expect(await change(resolve, publisher)).toEqual(role)
    await access('accept-invitation', undefined, publisher)
    expect((await change(resolve, publisher)).status).toBe(200)
    advance(1)
    expect((await change(reopen, publisher)).status).toBe(200)
    await change(reopen, reader)
    expect(await threads()).toMatchObject([{ resolved: false, changed: { by: publisher.email, at: new Date(NOW + DAY).toISOString() } }])
    const land = records.feedback.bind(records)
    vi.spyOn(records, 'feedback').mockImplementationOnce(async (...args) => {
      await access('remove', publisher.email)
      return land(...args)
    })
    expect(await change(resolve, publisher)).toEqual(role)
  })

  it('keeps threads when the link is listed, unlisted, published by someone else and handed over', async () => {
    const { call, open, threads, access, publish, change } = await world()
    const id = await open()
    const words = async (who: Who) => (await threads(who)).map((thread) => thread.id)
    expect((await call(owner, 'PUT', LINK + '/listing')).status).toBe(200)
    expect(await words(owner)).toEqual([id])
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    expect((await publish(1, diagram, publisher)).status).toBe(200)
    expect((await call(owner, 'DELETE', LINK + '/listing')).status).toBe(204)
    await access('offer', peer.email)
    expect((await access('accept-ownership', undefined, peer)).status).toBe(200)
    expect(await words(peer)).toEqual([id])
    expect((await change({ action: 'resolve', id }, owner)).body).toEqual({ error: 'word' })
    expect((await change({ action: 'resolve', id }, peer)).status).toBe(200)
  })

  it('takes every write from the same account limit and requires a verified author', async () => {
    const { env, open, change, call } = await world()
    const id = await open()
    const limit = vi.fn(async () => ({ success: false }))
    for (const body of [start, { action: 'reply', id, text: 'More' }, { action: 'resolve', id }, { action: 'reopen', id }]) {
      env.UPLOADS = undefined
      expect(await change(body, { ...reader, emailVerified: false })).toEqual({ status: 403, body: { error: 'word' } })
      expect((await call({ ...reader, emailVerified: false })).body.threads[0].canResolve).toBe(false)
      env.UPLOADS = { limit }
      expect(await change(body)).toEqual({ status: 429, body: { error: 'often' } })
    }
    expect((await call(reader)).status).toBe(200)
    expect(limit).toHaveBeenCalledTimes(4)
    expect(limit).toHaveBeenCalledWith({ key: 'feedback:ben' })
  })

  it('enforces both limits at the last slot under contention', async () => {
    const { open, change, threads } = await world()
    const id = await open()
    const reply = { action: 'reply', id, text: 'x'.repeat(1000) }
    for (let i = 1; i < 20; i++) expect((await change(reply)).status).toBe(200)
    const lastReplies = await Promise.all([change(reply), change(reply, owner)])
    expect(lastReplies.map((one) => one.body)).toEqual(expect.arrayContaining([{ id }, { error: 'replies-full' }]))
    for (let i = 1; i < 99; i++) await open()
    const lastStarts = await Promise.all([change(start), change(start, owner)])
    expect(lastStarts.map((one) => one.status).sort()).toEqual([201, 400])
    expect(lastStarts.find((one) => one.status === 400)?.body).toEqual({ error: 'threads-full' })
    const kept = await threads()
    expect(kept).toHaveLength(100)
    expect(kept[0]!.messages).toHaveLength(21)
  })

  it('only one concurrent start can replace the sole resolved thread, deleting its document', async () => {
    const { db, change, open, threads } = await world()
    const id = await open()
    for (let i = 1; i < 100; i++) await open()
    expect(await change(start)).toEqual({ status: 400, body: { error: 'threads-full' } })
    expect((await change({ action: 'resolve', id })).status).toBe(200)
    const doc = db.collection('shares/' + ID + '/threads').doc(id)
    expect(await change({ ...start, version: 2 })).toEqual(unavailable)
    expect((await doc.get()).exists).toBe(true)
    const results = await Promise.all([change(start), change(start, peer)])
    expect(results.map((r) => r.status).sort()).toEqual([201, 400])
    expect(results.find((r) => r.status === 400)?.body).toEqual({ error: 'threads-full' })
    expect((await doc.get()).exists).toBe(false)
    const kept = await threads()
    expect(kept).toHaveLength(100)
    expect(kept.every((one) => !one.resolved && one.id !== id)).toBe(true)
  })

  it('chooses the longest resolved thread by its latest resolution, ignoring open threads and later replies', async () => {
    const { open, change, threads, advance } = await world()
    const first = await open()
    const second = await open()
    const third = await open()
    const fourth = await open()
    for (let i = 4; i < 100; i++) await open()
    await change({ action: 'resolve', id: first })
    await change({ action: 'resolve', id: second })
    advance(1)
    await change({ action: 'resolve', id: third })
    advance(1)
    await change({ action: 'reopen', id: first })
    await change({ action: 'resolve', id: first })
    await change({ action: 'reopen', id: second })
    await change({ action: 'resolve', id: fourth })
    await change({ action: 'reply', id: third, text: 'Thanks' })
    await open()
    const kept = (await threads()).map(({ id }) => id)
    expect(kept.slice(0, 3)).toEqual([first, second, fourth])
    expect(kept).not.toContain(third)
  })

  it('counts Unicode characters and keeps words whole at the boundary', async () => {
    const { change, threads } = await world({ nodes: [{ id: 'a', name: 'x'.repeat(499) + '🛒 more' }] })
    const text = '🛒'.repeat(1000)
    expect((await change({ ...start, text })).status).toBe(201)
    expect((await change({ ...start, text: text + 'x' })).body).toEqual({ error: 'feedback-message' })
    expect(await threads()).toMatchObject([{ words: 'x'.repeat(499) + '🛒', messages: [{ text }] }])
  })

  it('refuses incomplete, oversized or malformed requests and unknown threads', async () => {
    const { change, threads } = await world()
    for (const body of [
      null, ' ', {}, [], { ...start, text: ' ' }, { ...start, text: 1 }, { ...start, text: 'x'.repeat(1001) },
      { ...start, linkMadeAt: undefined }, { ...start, version: undefined }, { ...start, version: 1.1 }, { ...start, version: '1' }, { ...start, text: 'x'.repeat(25000) },
      { action: 'reply' }, { action: 'resolve', id: '../other' }, { action: 'bad' },
      ...[null, {}, { kind: 'link', id: 'x' }, { kind: 'block', id: 'a' }, { ...block, id: 'x'.repeat(129) },
        { ...block, diagram: 'x'.repeat(129) }, { ...block, kind: 'question', id: 'q'.repeat(2049) }].map((anchor) => ({ ...start, anchor })),
    ]) expect((await change(body)).status).toBe(400)
    expect(await change('{')).toEqual({ status: 400, body: { error: 'word' } })
    expect(await change({ action: 'reopen', id: crypto.randomUUID() })).toEqual(unavailable)
    expect(await threads()).toEqual([])
  })
})

describe('feedback on the named version', () => {
  it('accepts team question keys and checks their targets only in the named diagram', async () => {
    const other = { nodes: [{ id: 'a', name: 'Another' }], edges: [] }
    const { change, threads } = await world({ diagrams: [{ id: 'main', name: 'Payment', model: diagram }, { id: 'other', name: 'Shop', model: other }] })
    const question = { kind: 'question', diagram: 'main', question: 'team:policy:custom' } as const
    const about = { kind: 'connection', id: 'e' } as const
    const targets: FeedbackAnchor[] = [
      { kind: 'link' }, { kind: 'diagram', diagram: 'main' }, { ...block, diagram: 'other' }, { ...about, diagram: 'main' },
      question, { ...question, about }, { ...question, about: { kind: 'block', id: 'db' } },
    ]
    for (const anchor of targets) expect((await change({ ...start, anchor })).status, anchor.kind).toBe(201)
    const kept = await threads()
    expect(kept.map((one) => one.anchor)).toEqual(targets)
    expect(kept.map((one) => one.words)).toEqual(['Whole link', 'Payment', 'Another', 'Writes (Checkout → Orders)', 'Payment', 'Writes (Checkout → Orders)', 'Orders'])
    for (const anchor of [block, { ...about, diagram: 'other' }, { ...question, diagram: 'lost' }, { ...question, diagram: 'other', about },
      { ...question, diagram: 'other', about: { kind: 'block', id: 'db' } }]) {
      expect(await change({ ...start, anchor })).toEqual(unavailable)
    }
  })

  it('bounds the key, rejects malformed subjects and checks the single diagram', async () => {
    const { change, threads, publish } = await world()
    const anchor = { kind: 'question', diagram: null, question: '🛒'.repeat(2048) }
    expect((await change({ ...start, anchor })).status).toBe(201)
    expect(await threads()).toMatchObject([{ words: 'Whole diagram', anchor }])
    for (const question of ['', ' ', null, 3, anchor.question + 'x']) {
      expect((await change({ ...start, anchor: { ...anchor, question } })).status).toBe(400)
    }
    for (const about of [null, {}, { kind: 'link', id: 'a' }, { kind: 'block', id: 'a'.repeat(129) }, block]) {
      expect((await change({ ...start, anchor: { ...anchor, about } })).status).toBe(400)
    }
    await publish(1, { nodes: {} })
    expect(await change({ ...start, version: 2, anchor })).toEqual(unavailable)
  })

  it('keeps the original words when ids are reused, and can still discuss a version after pruning', async () => {
    const { publish, change, open, threads } = await world()
    const id = await open()
    const next = { nodes: [{ id: 'a', name: 'A new block' }, { id: 'b', name: 'B' }] }
    await publish(1, next)
    expect(await change({ ...start, anchor: { ...block, id: 'b' } })).toEqual(unavailable)
    expect(await change({ ...start, version: 3 })).toEqual(unavailable)
    await open()
    await change({ ...start, version: 2 })
    const old = { version: 1, current: false, inHistory: true, words: 'Checkout' }
    expect(await threads()).toMatchObject([old, old, { version: 2, current: true, inHistory: true, words: 'A new block' }])
    for (let n = 2; n <= 20; n++) await publish(n, next)
    expect(await change(start)).toEqual(unavailable)
    expect((await change({ action: 'reply', id, text: 'Still here' })).status).toBe(200)
    expect((await threads())[0]).toMatchObject({ ...old, inHistory: false, messages: [{ text: start.text.trim() }, { text: 'Still here' }] })
  })

  it('bounds copied words and rejects malformed or ambiguous targets without trusting the body', async () => {
    const { change, publish, threads, db } = await world({ nodes: [{ id: 'a', name: 'x'.repeat(800) }] })
    await change(start)
    expect((await threads())[0]!.words).toHaveLength(500)
    const broken = [null, [diagram], { nodes: [null, 2] }, { nodes: [diagram.nodes[0], ...diagram.nodes] }, { nodes: [{ id: 'a', name: {} }] }, { diagrams: 'bad', ...diagram }]
    for (const [index, file] of broken.entries()) {
      await publish(index + 1, file)
      expect(await change({ ...start, version: index + 2 })).toEqual(unavailable)
    }
    const doc = db.collection('shares').doc(ID)
    await doc.set({ ...(await doc.get()).data?.(), diagramJson: '{' })
    expect(await change({ ...start, version: broken.length + 1 })).toEqual(unavailable)
  })
})

describe('feedback lifetime and privacy', () => {
  it('works on a link made before history and audience fields existed', async () => {
    const { db, open, threads, publish } = await world()
    const doc = db.collection('shares').doc(ID)
    const { version, access, ...legacy } = (await doc.get()).data!()!
    expect(version).toBe(1)
    expect(access).toBeUndefined()
    await doc.set(legacy)
    await db.collection('shares/' + ID + '/versions').doc('1').delete()
    await open()
    expect(await threads()).toMatchObject([{ version: 1, current: true, inHistory: false }])
    await publish(1)
    expect(await threads()).toMatchObject([{ version: 1, current: false, inHistory: true }])
  })

  it('moves expiry on renewal, hides expired threads before cleanup and does not revive them', async () => {
    const { db, call, open, threads, advance, publish, change } = await world()
    const doc = db.collection('shares/' + ID + '/threads').doc(await open())
    const data = async () => (await doc.get()).data?.()
    expect(await data()).toMatchObject({ linkMadeAt: new Date(NOW), expiresAt: new Date(NOW + 30 * DAY) })
    advance(5)
    await publish(1)
    expect((await data())?.expiresAt).toEqual(new Date(NOW + 35 * DAY))
    advance(26)
    const fresh = { ...owner, authTime: (NOW + 31 * DAY) / 1000 }
    expect(await threads(fresh)).toHaveLength(1)
    advance(4)
    expect(await call(fresh)).toEqual({ status: 404, body: { error: 'none' } })
    expect((await change(start, fresh)).status).toBe(404)
    expect(await data()).toBeDefined()
    expect((await publish(2, diagram, fresh)).status).toBe(200)
    expect(await threads(fresh)).toEqual([])
    expect(await data()).toBeUndefined()
  })

  it('keeps both sides of a renewal racing a reply and ignores an expired row', async () => {
    const { db, open, threads, change, advance, publish } = await world()
    const id = await open()
    advance(1)
    const reply = { action: 'reply', id, text: 'Yes' }
    const results = await Promise.all([publish(1), change(reply)])
    expect(results.map((one) => one.status)).toEqual([200, 200])
    expect(await threads()).toMatchObject([{ messages: [{ text: start.text.trim() }, { text: 'Yes' }] }])
    const doc = db.collection('shares/' + ID + '/threads').doc(id)
    const row = (await doc.get()).data!()!
    expect(row.expiresAt).toEqual(new Date(NOW + 31 * DAY))
    await doc.set({ ...row, expiresAt: new Date(NOW) })
    expect(await threads()).toEqual([])
    expect(await change(reply)).toEqual(unavailable)
  })

  it('deletes threads on stop and ignores a leftover doc even if its id is present on a later link', async () => {
    const { db, call, open, threads, publish, advance, change } = await world()
    const id = await open()
    const doc = db.collection('shares/' + ID + '/threads').doc(id)
    const earlier = (await doc.get()).data!()!
    expect((await call(owner, 'DELETE', LINK)).status).toBe(204)
    expect((await doc.get()).exists).toBe(false)
    expect((await call(owner)).status).toBe(404)
    advance(1)
    await doc.set(earlier)
    expect((await publish()).status).toBe(201)
    expect(await threads()).toEqual([])
    const link = db.collection('shares').doc(ID)
    await link.set({ ...(await link.get()).data?.(), threadIds: [id] })
    expect(await threads()).toEqual([])
    expect(await change({ action: 'reply', id, text: 'Old' })).toEqual(unavailable)
    await publish(1)
    expect((await doc.get()).data?.()).toEqual(earlier)
    expect(await threads()).toEqual([])
  })

  it('refuses a question written for an earlier link that had other readers', async () => {
    const { call, publish, access, change, threads, advance } = await world(diagram, 'named')
    await access('add-reader', reader.email)
    const { linkMadeAt } = (await call(reader)).body
    const question = { ...start, linkMadeAt, anchor: { kind: 'link' } }
    expect((await call(owner, 'DELETE', LINK)).status).toBe(204)
    advance(1)
    expect((await call(peer, 'PUT', LINK, { title: 'Other', diagram, days: 30 })).status).toBe(201)
    expect(await change(question)).toEqual(unavailable)
    expect(await threads(peer)).toEqual([])
    expect((await change({ ...question, linkMadeAt: (await call(reader)).body.linkMadeAt })).status).toBe(201)
    expect((await publish(1, diagram, peer)).status).toBe(200)
    expect(await threads(peer)).toHaveLength(1)
  })

  it('writes nothing until feedback is turned on, and keeps existing threads through publishes when it is turned off', async () => {
    const { env, db, call, change, open, publish, threads } = await world()
    const id = await open()
    env.FEEDBACK_WRITES = undefined
    const link = db.collection('shares').doc(ID)
    const before = (await link.get()).data?.()
    for (const body of [start, { action: 'reply', id, text: 'More' }, { action: 'resolve', id }, { action: 'reopen', id }]) {
      expect(await change(body)).toEqual({ status: 503, body: { error: 'setup' } })
    }
    expect((await change(start, null)).body).toEqual({ error: 'none' })
    expect((await link.get()).data?.()).toEqual(before)
    expect((await publish(1)).status).toBe(200)
    expect(await threads()).toMatchObject([{ id, resolved: false, messages: [{ text: start.text.trim() }] }])
    expect((await call(owner, 'DELETE', LINK)).status).toBe(204)
    expect((await db.collection('shares/' + ID + '/threads').doc(id).get()).exists).toBe(false)
  })

  it('shows no thread and still takes new ones after an older service version published over the list', async () => {
    const { db, open, threads, publish, advance } = await world()
    const id = await open()
    const link = db.collection('shares').doc(ID)
    const { threadIds, ...replaced } = (await link.get()).data!()!
    expect(threadIds).toEqual([id])
    await link.set(replaced)
    advance(1)
    expect(await threads()).toEqual([])
    expect((await publish(1)).status).toBe(200)
    const next = await open()
    expect((await threads()).map((thread) => thread.id)).toEqual([next])
  })

  it('keeps feedback out of the file, version, directory, watchers and channels', async () => {
    const { db, call, change, open, post, publish, records } = await world()
    await call(owner, 'PUT', LINK + '/listing')
    await call(owner, 'PUT', LINK + '/hooks', { url: 'https://hooks.slack.com/services/a/bcde' })
    const directory = () => call(reader, 'GET', '/directory')
    const before = await directory()
    const watchers = await records.watchers(ID)
    const id = await open()
    await change({ action: 'reply', id, text: 'Another secret' }, peer)
    expect(await directory()).toEqual(before)
    expect(await records.watchers(ID)).toEqual(watchers)
    expect(post).not.toHaveBeenCalled()
    await publish(1)
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce())
    for (const path of [LINK, LINK + '/versions/1', LINK + '/versions/2']) {
      const result = await call(reader, 'GET', path)
      expect(result.body.diagram).toEqual(diagram)
      expect(JSON.stringify(result.body)).not.toMatch(/private words|Another secret|threads|threadIds/)
    }
    const versions = await db.collection('shares/' + ID + '/versions').get()
    const outputs = [await directory(), post.mock.calls, ...versions.docs.map((doc) => doc.data()), await call(owner, 'GET', LINK + '/versions')]
    expect(JSON.stringify(outputs)).not.toMatch(/private words|Another secret|threads|threadIds|ben@example|cat@example/)
    const link = db.collection('shares').doc(ID)
    await link.set({ ...(await link.get()).data?.(), mode: 'link' })
    expect((await call(owner)).status).toBe(404)
    expect((await change(start, owner)).status).toBe(404)
  })
})
