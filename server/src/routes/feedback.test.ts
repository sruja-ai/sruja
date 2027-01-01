import { describe, expect, it, vi } from 'vitest'
import type { FeedbackAnchor, FeedbackTask, FeedbackThread } from '../../../src/io/linkFeedback.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { DAY, READ_LIMIT, type Who } from '../http.ts'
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

/** Every key and every string value of a parsed JSON body, so a leaked account id is found wherever it sits. */
const keysAndStrings = (value: unknown): string[] =>
  typeof value === 'string' ? [value]
    : Array.isArray(value) ? value.flatMap(keysAndStrings)
    : value !== null && typeof value === 'object' ? Object.entries(value).flatMap(([key, field]) => [key, ...keysAndStrings(field)])
    : []

describe('team link feedback', () => {
  it('stores follow-up tasks for authors and publishers, increments tombstones, and rejects stale revisions', async () => {
    const { change, open, threads } = await world()
    const id = await open(reader)
    const task = { owner: '  Ana  ', due: '2027-01-31', text: '  Check backups  ' }
    expect(await change({ action: 'follow-up', id, revision: 0, task }, reader)).toEqual({ status: 200, body: { id } })
    expect((await threads(reader))[0]?.followUp).toMatchObject({ by: reader.email, revision: 1, task: { owner: 'Ana', due: task.due, text: 'Check backups' } })
    expect((await threads(reader))[0]?.events).toEqual([{ by: reader.email, at: expect.any(String), action: 'follow-up', revision: 1, task: { owner: 'Ana', due: task.due, text: 'Check backups' } }])
    expect(await change({ action: 'follow-up', id, revision: 0, task: null }, reader)).toEqual(unavailable)
    expect(await change({ action: 'follow-up', id, revision: 1, task: null }, owner)).toEqual({ status: 200, body: { id } })
    expect((await threads(reader))[0]?.followUp).toMatchObject({ revision: 2, task: null })
    expect((await threads(reader))[0]?.events).toHaveLength(2)
  })

  it('rejects follow-up from a reader, for a resolved thread, and invalid task dates', async () => {
    const { change, open, threads } = await world()
    const id = await open(reader)
    const task = { owner: 'Ana', due: '2027-02-28', text: 'Check backups' }
    expect(await change({ action: 'follow-up', id, revision: 0, task }, peer)).toMatchObject({ status: 403 })
    expect(await change({ action: 'follow-up', id, revision: 0, task: { ...task, due: '2027-02-30' } })).toMatchObject({ status: 400 })
    await change({ action: 'resolve', id }, reader)
    expect(await change({ action: 'follow-up', id, revision: 0, task: null }, reader)).toMatchObject({ status: 403 })
    expect((await threads(reader))[0]?.followUp).toBeUndefined()
  })

  it('keeps only the latest 25 task events and reports omitted history', async () => {
    const { change, open, threads } = await world()
    const id = await open(reader)
    for (let revision = 0; revision < 26; revision++) {
      expect((await change({ action: 'follow-up', id, revision, task: { owner: 'Ana', due: '2027-02-28', text: `Task ${revision}` } }, reader)).status).toBe(200)
    }
    expect((await threads(reader))[0]).toMatchObject({ omittedEvents: 1, events: Array.from({ length: 25 }, (_, index) => ({ revision: index + 2 })) })
  })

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
    for (const body of [undefined, start, { action: 'reply', id, text: 'More' }, { action: 'resolve', id }, { action: 'reopen', id }, { action: 'follow-up', id, revision: 0, task: null }, {}]) {
      const result = body ? await change(body, who) : await call(who)
      expect([401, 403, 404]).toContain(result.status)
      expect(result.body).toEqual({ error: expect.stringMatching(/^(word|team|none|restricted)$/) })
    }
    expect(await threads()).toMatchObject([{ resolved: false, messages: [{ text: start.text.trim() }] }])
  })

  it.each(['read', 'start', 'reply', 'resolve', 'reopen', 'follow-up'])('checks access again during %s and keeps earlier messages', async (action) => {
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
    const body = action === 'start' ? start : action === 'follow-up' ? { action, id, revision: 0, task: null } : { action, id, text: 'More' }
    const result = action === 'read' ? await call(reader) : await change(body)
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
    for (const body of [start, { action: 'reply', id, text: 'More' }, { action: 'resolve', id }, { action: 'reopen', id }, { action: 'follow-up', id, revision: 0, task: null }]) {
      env.UPLOADS = undefined
      expect(await change(body, { ...reader, emailVerified: false })).toEqual({ status: 403, body: { error: 'word' } })
      expect((await call({ ...reader, emailVerified: false })).body.threads[0].canResolve).toBe(false)
      env.UPLOADS = { limit }
      expect(await change(body)).toEqual({ status: 429, body: { error: 'often' } })
    }
    expect(await call(reader)).toEqual({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledTimes(6)
    expect(limit).toHaveBeenCalledWith({ key: 'feedback:ben' })
    expect(limit).toHaveBeenCalledWith({ key: 'feedback-read:ben' })
  })

  it('takes every read from the same account limit too', async () => {
    const { env, open, call } = await world()
    await open()
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect(await call(reader)).toEqual({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith({ key: 'feedback-read:ben' })
  })

  it('answers the task projection within the read budget, and refuses with 429 once it is spent', async () => {
    const { env, open, call } = await world()
    await open()
    const limit = vi.fn(async () => ({ success: true }))
    env.UPLOADS = { limit }
    expect(await call(reader, 'GET', FEEDBACK + '?view=tasks')).toEqual({ status: 200, body: { tasks: [] } })
    expect(limit).toHaveBeenCalledOnce()
    // The projection takes the account's wider read budget (#1002), not the twenty-a-minute one of the full list.
    expect(limit).toHaveBeenCalledWith({ key: 'read:ben', max: READ_LIMIT })
    limit.mockResolvedValueOnce({ success: false })
    expect(await call(reader, 'GET', FEEDBACK + '?view=tasks')).toEqual({ status: 429, body: { error: 'often' } })
  })

  it('counts an unknown view as a full read', async () => {
    const { env, open, call } = await world()
    await open()
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect(await call(reader, 'GET', FEEDBACK + '?view=other')).toEqual({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledOnce()
    expect(limit).toHaveBeenCalledWith({ key: 'feedback-read:ben' })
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

  it('refuses control and bidi characters in messages, tasks, verify notes and anchors while keeping tab and line breaks', async () => {
    const { change, open, publish, threads } = await world()
    const id = await open()
    const badTexts = ['\u200B'.repeat(3), 'hello\u0000world', 'hello\u202Eworld']
    for (const text of badTexts) {
      expect(await change({ ...start, text }), JSON.stringify(text)).toEqual({ status: 400, body: { error: 'feedback-message' } })
      expect(await change({ action: 'reply', id, text }), JSON.stringify(text)).toEqual({ status: 400, body: { error: 'feedback-message' } })
    }
    const task = { owner: 'Ana', due: '2027-01-31', text: 'Check backups' }
    for (const bad of ['\u0000', '\u202E']) {
      expect(await change({ action: 'follow-up', id, revision: 0, task: { ...task, owner: `Ana${bad}` } })).toEqual({ status: 400, body: { error: 'feedback-message' } })
      expect(await change({ action: 'follow-up', id, revision: 0, task: { ...task, text: `Check${bad}` } })).toEqual({ status: 400, body: { error: 'feedback-message' } })
      expect(await change({ action: 'verify', id, version: 1, eventCount: 0, note: `Note${bad}` })).toEqual({ status: 400, body: { error: 'feedback-message' } })
    }
    for (const bad of ['\u0000', '\u202E']) {
      for (const anchor of [
        { ...block, id: `a${bad}` },
        { ...block, diagram: `d${bad}` },
        { kind: 'link', scenario: { flow: `f${bad}` } },
        { kind: 'link', scenario: { flow: 'f', step: `s${bad}` } },
        { kind: 'question', diagram: null, question: `q${bad}` },
      ]) {
        expect(await change({ ...start, anchor }), JSON.stringify(anchor)).toEqual({ status: 400, body: { error: 'word' } })
      }
    }
    // A zero-width space is a character of ordinary text, which Khmer writes between words. An anchor holding one is
    // judged by whether it exists: an unknown block is not found, and a question key is opaque, so it starts a thread.
    expect(await change({ ...start, anchor: { ...block, id: 'a\u200B' } })).toEqual(unavailable)
    expect((await change({ ...start, anchor: { kind: 'question', diagram: null, question: 'q\u200B' } })).status).toBe(201)
    const spaced = 'Line 1\tindented\r\nLine 2'
    expect((await change({ ...start, text: spaced })).status).toBe(201)
    expect((await change({ action: 'reply', id, text: spaced })).status).toBe(200)
    expect((await change({ action: 'follow-up', id, revision: 0, task: { ...task, text: spaced } })).status).toBe(200)
    expect((await publish(1)).status).toBe(200)
    expect((await change({ action: 'verify', id, version: 2, eventCount: 1, note: spaced })).status).toBe(200)
    expect((await threads())[0]?.messages[1]?.text).toBe(spaced)
  })

  it('keeps the format characters that joined emoji, Persian, Sinhala and pasted text are written with', async () => {
    const { change, open, publish, threads } = await world()
    const id = await open()
    const kept = [
      'Family 👩\u200D👧\u200D👦 and a technologist 👩\u200D💻',
      'این می\u200Cشود',
      'ශ්\u200Dරී ලංකාව',
      '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} flags and a soft\u00ADhyphen',
    ]
    for (const text of kept) {
      expect((await change({ action: 'reply', id, text })).status, JSON.stringify(text)).toBe(200)
    }
    const task = { owner: '👩\u200D💻 Ops', due: '2027-01-31', text: 'Check the 👨\u200D👩\u200D👧 backups' }
    expect((await change({ action: 'follow-up', id, revision: 0, task })).status).toBe(200)
    expect((await publish(1)).status).toBe(200)
    expect((await change({ action: 'verify', id, version: 2, eventCount: 1, note: 'Seen: می\u200Cشود' })).status).toBe(200)
    expect((await threads())[0]?.messages.map((message) => message.text)).toEqual([start.text.trim(), ...kept])
    expect((await threads())[0]?.followUp?.task).toEqual(task)
  })

  it('treats a text of only format characters as blank in messages, tasks and verify notes', async () => {
    const { change, open, publish } = await world()
    const id = await open()
    expect((await change({ action: 'follow-up', id, revision: 0, task: { owner: '👩\u200D💻 Ops', due: '2027-01-31', text: 'Check backups' } })).status).toBe(200)
    expect((await publish(1)).status).toBe(200)
    const task = { owner: 'Ana', due: '2027-01-31', text: 'Check backups' }
    const refused = { status: 400, body: { error: 'feedback-message' } }
    for (const text of ['\u200D'.repeat(3), '\u200C', '\u00AD\u00AD', '\u2060 \u200D', ' \u200C\t']) {
      expect(await change({ action: 'reply', id, text }), JSON.stringify(text)).toEqual(refused)
      expect(await change({ action: 'follow-up', id, revision: 1, task: { ...task, text } }), JSON.stringify(text)).toEqual(refused)
      expect(await change({ action: 'follow-up', id, revision: 1, task: { ...task, owner: text } }), JSON.stringify(text)).toEqual(refused)
      expect(await change({ action: 'verify', id, version: 2, eventCount: 1, note: text }), JSON.stringify(text)).toEqual(refused)
    }
  })

  it('keeps a zero-width space inside a message, as Khmer writes between words, and a pasted leading byte order mark', async () => {
    const { change, open, threads } = await world()
    const id = await open()
    const khmer = '\u178A\u17B6\u178A\u17D2\u178F\u17B7\u200B\u1781\u17D2\u1798\u17C2\u179A'
    expect((await change({ action: 'reply', id, text: khmer })).status).toBe(200)
    expect((await change({ action: 'reply', id, text: '\uFEFFPasted' })).status).toBe(200)
    const task = { owner: 'Ana\u200B', due: '2027-01-31', text: 'Check\u200Bbackups' }
    expect((await change({ action: 'follow-up', id, revision: 0, task })).status).toBe(200)
    expect((await threads())[0]?.messages.map((message) => message.text)).toEqual([start.text.trim(), khmer, 'Pasted'])
    expect((await threads())[0]?.followUp?.task).toEqual(task)
  })

  it('treats a text of only characters that show nothing as blank', async () => {
    const { change, open } = await world()
    const id = await open()
    const refused = { status: 400, body: { error: 'feedback-message' } }
    for (const text of ['\u2065', '\uFFF0', '\u{E0080}', '\u3164', '\u2800', '\uFE0F', '\u034F', '\u200B'.repeat(3)]) {
      expect(await change({ action: 'reply', id, text }), JSON.stringify(text)).toEqual(refused)
    }
  })
})

describe('task history and privacy', () => {
  const task = (owner: string, due: string, text: string): FeedbackTask => ({ owner, due, text })
  const taskChange = (id: string, revision: number, next: FeedbackTask | null) => ({ action: 'follow-up', id, revision, task: next })
  const accounts = [owner, reader, peer, publisher].map(({ uid }) => uid)
  const role = { status: 403, body: { error: 'word' } }

  it('records who assigned, edited, cleared, resolved and reopened a thread, in order, and keeps it through a publish', async () => {
    const { db, call, access, change, open, publish, threads, advance } = await world()
    const id = await open(reader)
    const at = (day: number) => new Date(NOW + day * DAY).toISOString()
    const first = task('Ana', '2027-01-31', 'Check backups')
    const second = task('Ben', '2027-02-28', 'Restore the previous export first')
    const last = task('Cat', '2027-03-31', 'Tell the team')
    const history = [
      { by: owner.email, at: at(0), action: 'follow-up', revision: 1, task: first },
      { by: reader.email, at: at(1), action: 'follow-up', revision: 2, task: second },
      { by: owner.email, at: at(2), action: 'follow-up', revision: 3, task: null },
      { by: owner.email, at: at(3), action: 'follow-up', revision: 4, task: last },
      { by: owner.email, at: at(4), action: 'resolve' },
      { by: reader.email, at: at(5), action: 'reopen' },
      { by: publisher.email, at: at(6), action: 'resolve' },
    ]
    const kept = async () => (await threads())[0]!
    const messages = [{ by: reader.email, at: at(0), text: start.text.trim() }, { by: reader.email, at: at(0), text: 'On it' }]
    const assigned = { by: owner.email, at: at(3), revision: 4, task: last }

    expect(await change(taskChange(id, 0, first), owner)).toEqual({ status: 200, body: { id } })
    await change({ action: 'reply', id, text: 'On it' }, reader)
    expect(await kept()).toMatchObject({ followUp: { by: owner.email, at: at(0), revision: 1, task: first }, messages })
    // A reply is a message, not a change of the task, so it stays out of the history.
    expect((await kept()).events).toEqual([history[0]])
    advance(1)
    expect(await change(taskChange(id, 1, second), reader)).toEqual({ status: 200, body: { id } })
    advance(1)
    expect(await change(taskChange(id, 2, null), owner)).toEqual({ status: 200, body: { id } })
    expect(await kept()).toMatchObject({ followUp: { by: owner.email, at: at(2), revision: 3, task: null } })
    expect((await kept()).events).toEqual(history.slice(0, 3))
    advance(1)
    expect(await change(taskChange(id, 3, last), owner)).toEqual({ status: 200, body: { id } })
    advance(1)
    expect(await change({ action: 'resolve', id }, owner)).toEqual({ status: 200, body: { id } })
    // A request repeated for a state the thread already has changes nothing again, so a retry adds no event.
    expect(await change({ action: 'resolve', id }, owner)).toEqual({ status: 200, body: { id } })
    expect(await change(taskChange(id, 4, null), owner)).toEqual(role)
    expect(await kept()).toMatchObject({ resolved: true, changed: { by: owner.email, at: at(4) }, followUp: assigned })
    expect((await kept()).events).toEqual(history.slice(0, 5))
    advance(1)
    expect(await change({ action: 'reopen', id }, reader)).toEqual({ status: 200, body: { id } })
    expect(await kept()).toMatchObject({ resolved: false, changed: { by: reader.email, at: at(5) } })
    expect((await kept()).events).toEqual(history.slice(0, 6))
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    advance(1)
    expect(await change({ action: 'resolve', id }, publisher)).toEqual({ status: 200, body: { id } })
    expect(await kept()).toMatchObject({ resolved: true, changed: { by: publisher.email, at: at(6) } })
    expect((await kept()).events).toEqual(history)
    // A publish renews the thread and leaves what it keeps alone.
    expect((await publish(1)).status).toBe(200)
    expect(await call(peer)).toEqual({
      status: 200,
      body: {
        linkMadeAt: at(0),
        threads: [{
          id, version: 1, anchor: block, words: 'Checkout', resolved: true, messages,
          changed: { by: publisher.email, at: at(6) }, followUp: assigned, events: history,
          canResolve: false, current: false, inHistory: true,
        }],
      },
    })
    // The stored thread keeps account ids, which give the author the right to edit. An answer carries addresses only.
    const stored = JSON.parse(String((await db.collection('shares/' + ID + '/threads').doc(id).get()).data!()!.thread)) as { messages: { uid?: string }[] }
    expect(stored.messages[0]?.uid).toBe(reader.uid)
    for (const who of [owner, reader, publisher]) {
      const { body } = await call(who)
      expect(body.threads[0]).toMatchObject({ canResolve: true })
      expect(body.threads[0].events).toEqual(history)
      expect(keysAndStrings(body)).not.toContain('uid')
      for (const account of accounts) expect(keysAndStrings(body)).not.toContain(account)
    }
  })

  it('keeps one of two task changes made on the same revision, answers the other as stale, and takes its retry', async () => {
    const { db, change, open, threads } = await world()
    const id = await open(reader)
    const at = new Date(NOW).toISOString()
    const edits = [[reader, task('Ana', '2027-01-31', 'Check backups')], [owner, task('Ben', '2027-02-28', 'Check restores')]] as const
    const stored = async () => String((await db.collection('shares/' + ID + '/threads').doc(id).get()).data!()!.thread)
    const kept = async () => (await threads())[0]!
    const event = (by: string, revision: number, next: FeedbackTask | null) => ({ by, at, action: 'follow-up', revision, task: next })

    const raced = await Promise.all(edits.map(([who, next]) => change(taskChange(id, 0, next), who)))
    expect(raced.map((one) => one.status).sort()).toEqual([200, 409])
    expect(raced.find((one) => one.status === 409)).toEqual(unavailable)
    const first = raced.findIndex((one) => one.status === 200)
    const [winner, won] = edits[first]!
    const [loser, lost] = edits[1 - first]!
    expect(await kept()).toMatchObject({ followUp: { by: winner.email, at, revision: 1, task: won } })
    expect((await kept()).events).toEqual([event(winner.email, 1, won)])
    expect(await stored()).not.toContain(lost.text)
    // Whoever was late sees the new revision and sends the change again.
    expect(await change(taskChange(id, 1, lost), loser)).toEqual({ status: 200, body: { id } })
    expect((await kept()).events).toEqual([event(winner.email, 1, won), event(loser.email, 2, lost)])
    // Clearing and editing on one revision: again one lands, and the thread shows what the last event says.
    const second = await Promise.all([change(taskChange(id, 2, null), reader), change(taskChange(id, 2, won), owner)])
    expect(second.map((one) => one.status).sort()).toEqual([200, 409])
    const cleared = second.findIndex((one) => one.status === 200) === 0
    const by = (cleared ? reader : owner).email
    expect(await kept()).toMatchObject({ followUp: { by, at, revision: 3, task: cleared ? null : won } })
    expect((await kept()).events).toEqual([event(winner.email, 1, won), event(loser.email, 2, lost), event(by, 3, cleared ? null : won)])
  })

  it('lists only open tasks, each as its thread, owner, version and due, and nothing else', async () => {
    const { call, change, publish } = await world()
    const list = async (who: Who = peer): Promise<{ tasks: Record<string, unknown>[] }> => (await call(who, 'GET', FEEDBACK + '?view=tasks')).body
    const assigned = async (version: number, next: FeedbackTask) => {
      const { body: { id } } = await change({ ...start, version })
      expect((await change(taskChange(id, 0, next))).status).toBe(200)
      return id
    }
    expect(await list()).toEqual({ tasks: [] })
    const kept = await assigned(1, task('Ana', '2027-03-31', 'Rotate the signing key'))
    const cleared = await assigned(1, task('Ben', '2027-04-30', 'Rotate the signing key'))
    await change(taskChange(cleared, 1, null))
    const done = await assigned(1, task('Cat', '2027-05-31', 'Write the runbook'))
    await change({ action: 'resolve', id: done })
    const reopened = await assigned(1, task('Dan', '2027-02-28', 'Write the runbook'))
    await change({ action: 'resolve', id: reopened })
    await change({ action: 'reopen', id: reopened })
    await change(start)
    await publish(1)
    const later = await assigned(2, task('Ana', '2027-01-31', 'Rotate the signing key'))
    const wanted = [
      { thread: kept, version: 1, owner: 'Ana', due: '2027-03-31' },
      { thread: reopened, version: 1, owner: 'Dan', due: '2027-02-28' },
      { thread: later, version: 2, owner: 'Ana', due: '2027-01-31' },
    ]
    const byThread = (tasks: Record<string, unknown>[]) => tasks.toSorted((a, b) => String(a.thread).localeCompare(String(b.thread)))
    const { tasks } = await list()
    expect(byThread(tasks)).toEqual(byThread(wanted))
    expect(tasks.map((one) => Object.keys(one))).toEqual(wanted.map(() => ['thread', 'version', 'owner', 'due']))
    // No task text, no history, no address, no account id and nothing else of a thread.
    expect(Object.keys(await list())).toEqual(['tasks'])
    expect(keysAndStrings({ tasks })).not.toContain('uid')
    for (const account of accounts) expect(keysAndStrings({ tasks })).not.toContain(account)
    expect(keysAndStrings({ tasks }).filter((word) => word.includes('@'))).toEqual([])
    expect(JSON.stringify(tasks)).not.toMatch(/signing key|runbook|private words|On it/)
    // The same list for the author and the owner, and the usual answer for the usual request.
    for (const who of [owner, reader]) expect(await list(who)).toEqual({ tasks })
    expect(Object.keys((await call(peer)).body).toSorted()).toEqual(['linkMadeAt', 'threads'])
  })

  it('gives a removed reader neither the task list nor a task change, before or during the request, and keeps the task', async () => {
    const { call, change, open, access, records, threads } = await world(diagram, 'named')
    await access('add-reader', reader.email)
    const id = await open()
    const next = task('Ana', '2027-02-28', 'Check backups')
    expect((await change(taskChange(id, 0, next))).status).toBe(200)
    const list = (who: Who = reader) => call(who, 'GET', FEEDBACK + '?view=tasks')
    const oneTask = { status: 200, body: { tasks: [{ thread: id, version: 1, owner: 'Ana', due: '2027-02-28' }] } }
    expect(await list()).toEqual(oneTask)
    const before = await threads(owner)
    // Access taken while a request was on its way is checked again before anything is read or written.
    const land = records.feedback.bind(records)
    const spy = vi.spyOn(records, 'feedback')
    for (const asked of [() => change(taskChange(id, 1, null)), list]) {
      spy.mockImplementationOnce(async (...args) => {
        await access('remove-reader', reader.email)
        return land(...args)
      })
      expect(await asked()).toEqual(denied)
      await access('add-reader', reader.email)
    }
    expect(await threads(owner)).toEqual(before)
    await access('remove-reader', reader.email)
    // Every answer is the same refusal, so the author cannot tell from one whether the thread changed.
    for (const asked of [() => call(reader), list, () => change(taskChange(id, 1, null)), () => change(taskChange(id, 1, next)),
      () => change({ action: 'reply', id, text: 'More' }), () => change({ action: 'resolve', id }), () => change({ action: 'reopen', id })]) {
      expect(await asked()).toEqual(denied)
    }
    expect(await list(peer)).toEqual(denied)
    expect(await list({ ...reader, hd: 'elsewhere.org' })).toEqual({ status: 404, body: { error: 'none' } })
    expect(await threads(owner)).toEqual(before)
    expect(await list(owner)).toEqual(oneTask)
  })

  it('begins the history at the first task, including one kept before changes were recorded', async () => {
    const { db, change, open, threads } = await world()
    const bare = await open()
    const tasked = await open()
    const next = task('Ana', '2027-02-28', 'Check backups')
    expect((await change(taskChange(tasked, 0, next))).status).toBe(200)
    // A thread written by a service that kept the task but not yet its history.
    const doc = db.collection('shares/' + ID + '/threads').doc(tasked)
    const row = (await doc.get()).data!()!
    const { events, ...earlier } = JSON.parse(String(row.thread)) as { events: unknown[] }
    expect(events).toHaveLength(1)
    await doc.set({ ...row, thread: JSON.stringify(earlier) })
    const at = new Date(NOW).toISOString()
    for (const id of [bare, tasked]) {
      expect((await change({ action: 'resolve', id })).status).toBe(200)
      expect((await change({ action: 'reopen', id })).status).toBe(200)
    }
    const by = reader.email
    expect((await threads()).map((one) => one.events)).toEqual([
      undefined,
      [{ by, at, action: 'follow-up', revision: 1, task: next }, { by, at, action: 'resolve' }, { by, at, action: 'reopen' }],
    ])
  })

  it('refuses a task change without a revision, with a bad one, or with a task that is empty, oversized or undated', async () => {
    const { change, open, threads } = await world()
    const id = await open()
    const good = task('Ana', '2027-01-31', 'Check backups')
    const badTasks = [
      {}, 'x', [], { ...good, owner: ' ' }, { ...good, owner: 'x'.repeat(101) }, { ...good, text: ' ' }, { ...good, text: 'x'.repeat(501) },
      { ...good, due: '2027-1-31' }, { ...good, due: '2027-02-30' }, { ...good, due: '2027-01-31T00:00:00Z' }, { ...good, due: 20270131 },
    ]
    for (const body of [
      { action: 'follow-up', id }, { action: 'follow-up', id, task: null }, { action: 'follow-up', id, revision: -1, task: null },
      { action: 'follow-up', id, revision: 1.5, task: null }, { action: 'follow-up', id, revision: '0', task: null }, { action: 'follow-up', id, revision: null, task: null },
      { action: 'follow-up', id: '../other', revision: 0, task: null },
      ...badTasks.map((next) => ({ action: 'follow-up', id, revision: 0, task: next })),
    ]) expect((await change(body)).status).toBe(400)
    expect(await change(taskChange(crypto.randomUUID(), 0, null))).toEqual(unavailable)
    expect(await threads()).toMatchObject([{ resolved: false, messages: [{ text: start.text.trim() }] }])
    expect((await threads())[0]).not.toHaveProperty('followUp')
    // The limits themselves are fine.
    expect((await change(taskChange(id, 0, { ...good, owner: 'x'.repeat(100), text: 'x'.repeat(500) }))).status).toBe(200)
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
    const { version, access: _access, ...legacy } = (await doc.get()).data!()!
    expect(version).toBe(1)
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
    for (const body of [start, { action: 'reply', id, text: 'More' }, { action: 'resolve', id }, { action: 'reopen', id }, { action: 'follow-up', id, revision: 0, task: null }]) {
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

it('binds verification to the published version and exact open task state, including reopen and history rotation', async () => {
  const { change, open, threads, call, publish } = await world()
  const id = await open()
  const verify = { action: 'verify', id, version: 1, eventCount: 0, note: '  Retry returned one receipt  ' }
  expect(await change(verify)).toEqual(unavailable)
  const task = { owner: 'QA', due: '2027-01-10', text: 'Repeat payment' }
  for (let revision = 0; revision < 26; revision++) {
    expect((await change({ action: 'follow-up', id, revision, task })).status).toBe(200)
  }
  expect(await change({ ...verify, eventCount: 25 })).toEqual(unavailable)
  verify.eventCount = 26
  expect((await change(verify, peer)).status).toBe(403)
  for (const invalid of [{ note: ' ' }, { note: 'x'.repeat(501) }, { version: 0 }, { eventCount: 1.5 }]) {
    expect((await change({ ...verify, ...invalid })).status).toBe(400)
  }
  expect((await publish(1)).status).toBe(200)
  expect(await change(verify)).toEqual(unavailable)
  expect((await threads())[0]).toMatchObject({ version: 1, latestVersion: 2, resolved: false })
  verify.version = 2
  const results = await Promise.all([change(verify), change({ ...verify, note: 'Other result' }, owner)])
  expect(results.map(r => r.status).sort()).toEqual([200, 409])
  const winner = results[0]?.status === 200
  const retained = (await threads(peer))[0]!
  expect(retained.resolved).toBe(true)
  expect(retained.events?.at(-1)).toEqual({
    action: 'resolve', by: winner ? reader.email : owner.email, at: new Date(NOW).toISOString(),
    verification: { version: 2, note: winner ? verify.note.trim() : 'Other result' },
  })
  expect((await call(peer, 'GET', FEEDBACK + '?view=tasks')).body).toEqual({ tasks: [] })
  expect((await change({ action: 'reopen', id })).status).toBe(200)
  expect(await change(verify)).toEqual(unavailable)
  expect((await threads())[0]?.events?.at(-2)).toEqual(retained.events?.at(-1))
  expect((await call(peer, 'GET', FEEDBACK + '?view=tasks')).body).toEqual({ tasks: [{ thread: id, version: 1, owner: task.owner, due: task.due }] })
})
