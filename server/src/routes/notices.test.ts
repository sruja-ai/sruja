import { describe, expect, it, vi } from 'vitest'
import type { Notice } from '../../../src/io/linkNotices.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { DAY, type Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'

const NOW = Date.UTC(2026, 11, 24)
const SHOP = 'abcdefghijklmnop'
const BANK = 'bcdefghijklmnopq'
const NOTICES = '/me/notices'
const person = (uid: string) => ({ uid, email: uid + '@example.org', emailVerified: true, hd: 'example.org', authTime: NOW / 1000, signInProvider: 'google.com' })
const owner = person('ana')
const asker = person('ben')
const peer = person('cat')
const diagram = { version: 1, layout: {}, dismissed: [], packs: [], nodes: [{ id: 'a', name: 'Checkout', type: 'service', props: {} }], edges: [] }
const nothing = { status: 200, body: { notices: [] } }

async function world(audience?: 'named') {
  let now = NOW
  const read: string[] = []
  const db = aFakeDb(read)
  const env: Env = {
    RECORDS: shareRecords(db, () => new Date(now)), FEEDBACK_WRITES: true, NOTICE_WRITES: true, ALLOWED_ORIGINS: 'https://app.example', clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  async function call(who: Who | null, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
    const headers = new Headers(extra)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (who) headers.set('Authorization', 'Bearer ' + who.uid)
    const request = new Request('https://example.org' + path, { headers, method, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const response = await answer(request, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const publish = async (link = SHOP, title = 'Shop') =>
    expect((await call(owner, 'PUT', `/s/${link}`, { title, diagram, days: 90, audience })).status).toBe(201)
  const ask = async (who: Who, link = SHOP): Promise<string> => {
    const { linkMadeAt } = (await call(owner, 'GET', `/s/${link}/feedback`)).body
    const made = await call(who, 'POST', `/s/${link}/feedback`, { action: 'start', linkMadeAt, version: 1, anchor: { kind: 'block', diagram: null, id: 'a' }, text: 'Why?' })
    expect(made.status).toBe(201)
    return made.body.id
  }
  const reply = async (who: Who, id: string, link = SHOP) =>
    expect((await call(who, 'POST', `/s/${link}/feedback`, { action: 'reply', id, text: 'Because' })).status).toBe(200)
  const notices = async (who: Who): Promise<Notice[]> => {
    const answered = await call(who, 'GET', NOTICES)
    expect(answered.status).toBe(200)
    return answered.body.notices
  }
  const markRead = (who: Who | null, ...threads: { id: string; messages: number }[]) => call(who, 'POST', NOTICES + '/read', { threads })
  const access = async (action: string, email: string, link = SHOP) =>
    expect((await call(owner, 'POST', `/s/${link}/access`, { action, email })).status).toBe(200)
  const kept = async (who: Who) => (await db.collection(`notices/${who.uid}/waiting`).get()).docs
  await publish()
  return { env, db, read, call, publish, ask, reply, notices, markRead, access, kept, advance: (days: number) => now += days * DAY }
}

type World = Awaited<ReturnType<typeof world>>

describe('the preview of the message that triggered the notice', () => {
  const askWithText = async (w: World, who: Who, text: string): Promise<string> => {
    const { linkMadeAt } = (await w.call(owner, 'GET', `/s/${SHOP}/feedback`)).body
    const made = await w.call(who, 'POST', `/s/${SHOP}/feedback`, { action: 'start', linkMadeAt, version: 1, anchor: { kind: 'block', diagram: null, id: 'a' }, text })
    expect(made.status).toBe(201)
    return made.body.id
  }
  const replyWithText = async (w: World, who: Who, id: string, text: string) => {
    expect((await w.call(who, 'POST', `/s/${SHOP}/feedback`, { action: 'reply', id, text })).status).toBe(200)
  }

  it('previews the question that opened the thread', async () => {
    const w = await world()
    const thread = await askWithText(w, asker, 'Does the retry double charge?')
    expect(await w.notices(owner)).toMatchObject([{ thread, preview: 'Does the retry double charge?' }])
  })

  it('previews the reply that triggered the notice, not the question that opened the thread', async () => {
    const w = await world()
    const thread = await askWithText(w, asker, 'Why?')
    await replyWithText(w, peer, thread, 'Because the queue is at its limit.')
    // The asker is the one told of a reply; the owner of the link was told of the question alone.
    expect(await w.notices(asker)).toMatchObject([{ thread, kind: 'reply', preview: 'Because the queue is at its limit.' }])
    expect(await w.notices(owner)).toMatchObject([{ thread, kind: 'question', preview: 'Why?' }])
  })

  it('cuts a long message at 140 code points, the ellipsis included', async () => {
    const w = await world()
    const thread = await askWithText(w, asker, 'b'.repeat(139) + '🛒🛒🛒')
    expect(await w.notices(owner)).toMatchObject([{ thread, preview: 'b'.repeat(139) + '…' }])
  })

  it('collapses the whitespace runs of a message written on several lines', async () => {
    const w = await world()
    const thread = await askWithText(w, asker, 'Line one\n\nline   two\twith tabs')
    expect(await w.notices(owner)).toMatchObject([{ thread, preview: 'Line one line two with tabs' }])
  })

  it('keeps the notice documents free of message text', async () => {
    const w = await world()
    await askWithText(w, asker, 'Private words about the ledger')
    const docs = await w.kept(owner)
    expect(docs).toHaveLength(1)
    expect(JSON.stringify(docs.map((one) => one.data()))).not.toContain('Private words')
  })
})

describe('who is told', () => {
  it('tells the owner of a new question, with its words and nobody\'s account id', async () => {
    const { ask, notices, call } = await world()
    const thread = await ask(asker)
    expect(await call(owner, 'GET', NOTICES)).toEqual({
      status: 200,
      body: { notices: [{ link: SHOP, title: 'Shop', thread, kind: 'question', words: 'Checkout', preview: 'Why?', by: asker.email, at: new Date(NOW).toISOString(), messages: 1 }] },
    })
    expect(await notices(asker)).toEqual([])
  })

  it('tells everyone who wrote in the thread of a reply, except the person replying', async () => {
    const { ask, reply, notices } = await world()
    const thread = await ask(asker)
    await reply(peer, thread)
    expect(await notices(asker)).toMatchObject([{ thread, kind: 'reply', by: peer.email, messages: 2 }])
    expect(await notices(peer)).toEqual([])
    await reply(owner, thread)
    expect(await notices(asker)).toMatchObject([{ thread, kind: 'reply', by: owner.email, messages: 3 }])
    expect(await notices(peer)).toMatchObject([{ thread, kind: 'reply', by: owner.email, messages: 3 }])
  })

  it('tells nobody of the owner\'s own question, or of a thread being resolved', async () => {
    const { ask, call, notices, kept } = await world()
    const id = await ask(owner)
    expect(await kept(owner)).toEqual([])
    const asked = await ask(asker)
    expect((await call(owner, 'POST', `/s/${SHOP}/feedback`, { action: 'resolve', id: asked })).status).toBe(200)
    expect((await call(owner, 'POST', `/s/${SHOP}/feedback`, { action: 'resolve', id })).status).toBe(200)
    expect(await notices(asker)).toEqual([])
  })

  it('keeps both of two replies at once, and two questions at once on two links', async () => {
    const { ask, reply, notices, publish } = await world()
    await publish(BANK, 'Bank')
    const [shop] = await Promise.all([ask(asker), ask(peer, BANK)])
    expect((await notices(owner)).map((one) => one.title).sort()).toEqual(['Bank', 'Shop'])
    await Promise.all([reply(owner, shop), reply(peer, shop)])
    expect(await notices(asker)).toMatchObject([{ thread: shop, messages: 3 }])
  })

  it('lists the newest 50 threads, the newest first', async () => {
    const { ask, notices, advance } = await world()
    const asked: string[] = []
    for (let n = 0; n < 51; n += 1) {
      asked.push(await ask(asker))
      advance(1 / 24 / 60)
    }
    expect((await notices(owner)).map((one) => one.thread)).toEqual(asked.slice(1).reverse())
  })
})

describe('what is kept', () => {
  it('holds no name, title or message text, and each entry expires by itself after 90 days', async () => {
    const { ask, reply, kept, advance, notices } = await world()
    const [first, second] = [await ask(asker), await ask(asker)]
    await reply(peer, first)
    advance(1)
    await reply(peer, second)
    const docs = await kept(asker)
    expect(Object.fromEntries(docs.map((one) => [one.id, one.data().expiresAt]))).toEqual({ [first]: new Date(NOW + 90 * DAY), [second]: new Date(NOW + 91 * DAY) })
    expect(JSON.stringify(docs.map((one) => one.data()))).not.toMatch(/Shop|Checkout|Because|Why|@/)
    expect(await notices(asker)).toHaveLength(2)
  })

  it('leaves out an entry that has expired and is not deleted yet', async () => {
    const { db, ask, notices } = await world()
    const thread = await ask(asker)
    const doc = db.collection(`notices/${owner.uid}/waiting`).doc(thread)
    await doc.set({ ...(await doc.get()).data!(), expiresAt: new Date(NOW) })
    expect(await notices(owner)).toEqual([])
  })

  it('writes and reads nothing with notices off, and the message is saved', async () => {
    const { env, ask, kept, read } = await world()
    env.NOTICE_WRITES = false
    await ask(asker)
    expect(await kept(owner)).toEqual([])
    expect(read.filter((key) => key.startsWith('notices/'))).toEqual([])
  })

  it('leaves out entries that cannot be read and shows the others', async () => {
    const { db, ask, notices } = await world()
    const thread = await ask(asker)
    const waiting = db.collection(`notices/${owner.uid}/waiting`)
    const good = (await waiting.doc(thread).get()).data!()
    const bad = [{ link: 'a/b' }, { link: '' }, { link: 7 }, { kind: 'other' }, { messages: '1' }, { messages: 0 }]
    for (const [n, fields] of bad.entries()) await waiting.doc(`00000000-0000-4000-8000-00000000000${n}`).set({ ...good, ...fields })
    await waiting.doc('not-a-thread').set({ ...good })
    expect(await notices(owner)).toMatchObject([{ thread }])
  })

  it('saves a question on a link that has no owner on record', async () => {
    const { db, ask } = await world()
    const link = db.collection('shares').doc(SHOP)
    await link.set({ ...(await link.get()).data!(), ownerUid: '' })
    expect(await ask(asker)).toMatch(/-/)
  })

  it('leaves out a thread that cannot be read and shows the others', async () => {
    const { db, ask, notices } = await world()
    const [bad, good] = [await ask(asker), await ask(asker)]
    const doc = db.collection(`shares/${SHOP}/threads`).doc(bad)
    await doc.set({ ...(await doc.get()).data!(), thread: '{not json' })
    expect(await notices(owner)).toMatchObject([{ thread: good }])
  })

  it('reads nothing in a transaction, neither for the list nor while a message is saved', async () => {
    const { ask, notices, read } = await world()
    await ask(asker)
    expect(read.filter((key) => key.startsWith('notices/'))).toEqual([])
    read.length = 0
    expect(await notices(owner)).toHaveLength(1)
    expect(read).toEqual([])
  })
})

describe('lost access', () => {
  it('shows a removed reader nothing, and does not write to them', async () => {
    const { ask, reply, access, call, notices, kept } = await world('named')
    await access('add-reader', asker.email)
    const thread = await ask(asker)
    await reply(owner, thread)
    expect(await notices(asker)).toHaveLength(1)
    await access('remove-reader', asker.email)
    expect(await call(asker, 'GET', NOTICES)).toEqual(nothing)
    await reply(owner, thread)
    expect((await kept(asker)).map((one) => one.data().messages)).toEqual([2])
    // Named again by address, they open the link with the same account.
    await access('add-reader', asker.email)
    expect(await notices(asker)).toMatchObject([{ thread, messages: 2 }])
  })

  it('shows nothing of a link that was stopped, or made again under the same id', async () => {
    const { db, ask, call, publish, advance } = await world()
    const thread = db.collection(`shares/${SHOP}/threads`).doc(await ask(asker))
    const left = (await thread.get()).data!()!
    expect((await call(owner, 'DELETE', `/s/${SHOP}`)).status).toBe(204)
    expect(await call(owner, 'GET', NOTICES)).toEqual(nothing)
    advance(1)
    await publish()
    // Stopping a link deletes its threads one by one, so a service that stops halfway leaves some behind.
    await thread.set(left)
    expect(await call(owner, 'GET', NOTICES)).toEqual(nothing)
  })

  describe('with one question on a live link behind 50 newer ones on another', () => {
    async function hidden(audience?: 'named') {
      const all = await world(audience)
      await all.publish(BANK, 'Bank')
      if (audience) await all.access('add-reader', asker.email, BANK)
      const live = await all.ask(audience ? owner : asker, BANK)
      if (audience) {
        // The reader wrote in both links, so replies on both wait for them.
        await all.reply(asker, live, BANK)
        await all.reply(owner, live, BANK)
        await all.access('add-reader', asker.email)
      }
      for (let n = 0; n < 50; n += 1) {
        all.advance(1 / 24 / 60)
        const thread = await all.ask(asker)
        if (audience) await all.reply(owner, thread)
      }
      return { ...all, live }
    }

    it.each([
      ['stopped', async ({ call }: World) => { await call(owner, 'DELETE', `/s/${SHOP}`) }],
      ['made again under the same id', async ({ call, publish }: World) => {
        await call(owner, 'DELETE', `/s/${SHOP}`)
        await publish()
      }],
      ['expired', async ({ db }: World) => {
        const link = db.collection('shares').doc(SHOP)
        await link.set({ ...(await link.get()).data!(), expiresAt: new Date(NOW) })
      }],
    ])('shows the live one and deletes the others once their link is %s', async (_label, end) => {
      const all = await hidden()
      expect(await all.notices(owner)).toHaveLength(50)
      await end(all)
      expect(await all.notices(owner)).toMatchObject([{ thread: all.live, link: BANK }])
      expect((await all.kept(owner)).map((one) => one.id)).toEqual([all.live])
    })

    it('shows the live one and keeps the others while the person may not open their link', async () => {
      const { live, access, notices, kept } = await hidden('named')
      await access('remove-reader', asker.email)
      expect(await notices(asker)).toMatchObject([{ thread: live, link: BANK }])
      expect(await kept(asker)).toHaveLength(51)
      await access('add-reader', asker.email)
      expect(await notices(asker)).toHaveLength(50)
    })

    it('still lists what waits when the others cannot be deleted', async () => {
      const { live, db, call, notices } = await hidden()
      await call(owner, 'DELETE', `/s/${SHOP}`)
      const collection = db.collection.bind(db)
      vi.spyOn(db, 'collection').mockImplementation((name) => {
        const found = collection(name)
        return name.startsWith('notices/') ? { ...found, doc: (id) => ({ ...found.doc(id), delete: async () => { throw new Error('unavailable') } }) } : found
      })
      expect(await notices(owner)).toMatchObject([{ thread: live }])
    })
  })

  it('reads at most 250 entries for one list', async () => {
    const { db, ask, notices } = await world()
    const oldest = await ask(asker)
    const waiting = db.collection(`notices/${owner.uid}/waiting`)
    const entry = (await waiting.doc(oldest).get()).data!()!
    for (let n = 0; n < 250; n += 1) await waiting.doc(crypto.randomUUID()).set({ ...entry, link: BANK, expiresAt: new Date(NOW + 91 * DAY) })
    expect(await notices(owner)).toEqual([])
    // Those were deleted, so the next request reaches the one behind them.
    expect(await notices(owner)).toMatchObject([{ thread: oldest }])
  })

  it.each([
    ['another Workspace', { ...owner, hd: 'elsewhere.org' }, nothing],
    ['a personal account', { ...owner, hd: undefined }, { status: 403, body: { error: 'team' } }],
    ['an old sign-in', { ...owner, authTime: 0 }, { status: 401, body: { error: 'word' } }],
    ['another provider', { ...owner, signInProvider: 'password' }, { status: 401, body: { error: 'word' } }],
    ['no token', null, { status: 401, body: { error: 'word' } }],
  ] as const)('tells %s nothing', async (_label, who, expected) => {
    const { ask, call } = await world()
    await ask(asker)
    expect(await call(who, 'GET', NOTICES)).toEqual(expected)
  })

  it('shows nothing of a link that has expired', async () => {
    const { ask, call, advance } = await world()
    await ask(asker)
    advance(90)
    const back = { ...owner, authTime: (NOW + 90 * DAY) / 1000 }
    expect(await call(back, 'GET', NOTICES)).toEqual(nothing)
  })
})

describe('marking read', () => {
  it('removes what was read for that person alone, and it stays removed', async () => {
    const { ask, reply, notices, markRead, kept } = await world()
    const [first, second] = [await ask(asker), await ask(asker)]
    await reply(peer, first)
    expect(await markRead(owner, { id: first, messages: 2 })).toEqual({ status: 200, body: { ok: true } })
    expect(await notices(owner)).toMatchObject([{ thread: second }])
    expect(await notices(asker)).toMatchObject([{ thread: first }])
    await markRead(owner, { id: second, messages: 1 })
    expect(await kept(owner)).toEqual([])
  })

  it('keeps a reply that arrived after the messages the person was shown', async () => {
    const { ask, reply, notices, markRead } = await world()
    const thread = await ask(asker)
    await reply(peer, thread)
    await reply(owner, thread)
    await markRead(asker, { id: thread, messages: 2 })
    expect(await notices(asker)).toMatchObject([{ thread, by: owner.email, messages: 3 }])
    await Promise.all([markRead(asker, { id: thread, messages: 3 }), reply(peer, thread)])
    expect(await notices(asker)).toMatchObject([{ thread, by: peer.email, messages: 4 }])
  })

  it('keeps a reply that is saved between the read and the delete of its entry', async () => {
    const { db, ask, reply, notices, markRead } = await world()
    const thread = await ask(asker)
    await reply(peer, thread)
    const collection = db.collection.bind(db)
    let isFirst = true
    vi.spyOn(db, 'collection').mockImplementation((name) => {
      const found = collection(name)
      if (name !== `notices/${asker.uid}/waiting`) return found
      return { ...found, doc: (id) => {
        const doc = found.doc(id)
        const get = doc.get.bind(doc)
        return Object.assign(doc, { get: async () => {
          const before = await get()
          if (isFirst) {
            isFirst = false
            await reply(owner, thread)
          }
          return before
        } })
      } }
    })
    expect(await markRead(asker, { id: thread, messages: 2 })).toEqual({ status: 200, body: { ok: true } })
    expect(isFirst).toBe(false)
    expect(await notices(asker)).toMatchObject([{ thread, messages: 3 }])
  })

  it('answers the same for a thread that was never waiting, and works with notices off', async () => {
    const { env, ask, notices, markRead, call } = await world()
    const thread = await ask(asker)
    expect(await markRead(peer, { id: thread, messages: 1 })).toEqual({ status: 200, body: { ok: true } })
    env.NOTICE_WRITES = false
    await markRead(owner, { id: thread, messages: 1 })
    expect(await call(owner, 'GET', NOTICES)).toEqual(nothing)
    expect(await notices(asker)).toEqual([])
  })

  it('refuses a body it cannot read, a stranger\'s page, too many posts and no sign-in', async () => {
    const { env, ask, call, notices, markRead } = await world()
    const id = await ask(asker)
    const row = { id, messages: 1 }
    for (const body of ['{', 'null', {}, { threads: row }, { threads: [] }, { threads: [null] }, { threads: [{ id, messages: '1' }] }, { threads: [{ id: '../x', messages: 1 }] }, { threads: Array(51).fill(row) }]) {
      expect(await call(owner, 'POST', NOTICES + '/read', body)).toEqual({ status: 400, body: { error: 'word' } })
    }
    expect((await call(owner, 'POST', NOTICES + '/read', { threads: [row] }, { Origin: 'https://elsewhere.example' })).status).toBe(403)
    expect((await markRead(null, row)).status).toBe(401)
    env.UPLOADS = { limit: vi.fn(async () => ({ success: false })) }
    expect((await markRead(owner, row)).status).toBe(429)
    expect(await call(owner, 'GET', NOTICES)).toEqual({ status: 429, body: { error: 'often' } })
    env.UPLOADS = undefined
    expect(await notices(owner)).toHaveLength(1)
  })

  it('does not put the words of a store error in the answer or the log', async () => {
    const { env, call } = await world()
    vi.spyOn(env.RECORDS!, 'noticesFor').mockRejectedValueOnce(new Error('private words'))
    expect(await call(owner, 'GET', NOTICES)).toEqual({ status: 503, body: { error: 'unknown' } })
  })
})

it('keeps notices through a new version, with the title the link has now', async () => {
  const { ask, call, notices } = await world()
  const thread = await ask(asker)
  expect((await call(owner, 'PUT', `/s/${SHOP}`, { title: 'Shop two', diagram, days: 90 }, { [VERSION_HEADER]: '1' })).status).toBe(200)
  expect(await notices(owner)).toMatchObject([{ thread, title: 'Shop two' }])
})

it('does not let a GitHub sign-in of the same user clear a notice of a Workspace link', async () => {
  const { ask, kept, markRead } = await world()
  const id = await ask(asker)
  const throughGithub: Who = { ...owner, hd: undefined, signInProvider: 'github.com', personalGithub: true }
  expect((await markRead(throughGithub, { id, messages: 1 })).status).toBe(200)
  expect(await kept(owner)).toHaveLength(1)
  await markRead(owner, { id, messages: 1 })
  expect(await kept(owner)).toHaveLength(0)
})
