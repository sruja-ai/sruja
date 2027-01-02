import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { firestoreLimiter } from '../firestoreLimiter.ts'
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

function teamExchange(instances = 1) {
  const projectId = 'demo-talk-' + crypto.randomUUID().slice(0, 8)
  const clients = Array.from({ length: instances }, () => new Firestore({ projectId }))
  const db = clients[0]!
  const link = `/s/${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
  let now = START
  let next = 0
  const servers: Env[] = clients.map(client => ({
    ...(instances > 1 && { UPLOADS: firestoreLimiter(client, () => now, projectId), NOTICE_WRITES: true }),
    RECORDS: shareRecords(firestoreShareDb(client), () => new Date(now)), FEEDBACK_WRITES: true, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }))
  async function call(uid: string, method: string, path = '', body?: unknown, version?: number) {
    const request = new Request(`https://example.org${link}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json', ...(version ? { [VERSION_HEADER]: String(version) } : {}) },
    })
    const who = { uid, email: `${uid}@example.org`, emailVerified: true, hd: 'example.org', authTime: now / 1000, signInProvider: 'google.com' }
    const response = await answer(request, { ...servers[next++ % servers.length]!, verifyFirebase: async () => who }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const publish = (version?: number) => call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, ...(version ? {} : { audience: 'named' }) }, version)
  const post = (uid: string, body: unknown) => call(uid, 'POST', '/feedback', body)
  const list = async (uid: string) => (await call(uid, 'GET', '/feedback')).body

  async function close() {
    await db.recursiveDelete(db.collection('shares').doc(link.slice(3)))
    await Promise.all(clients.map(client => client.terminate()))
  }
  return { db, link, publish, call, post, list, close, advance: (days: number) => now += days * DAY }
}

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('two people discuss a connection in Firestore until access, the link or its time ends', async () => {
  const { db, link, publish, call, post, list, close, advance } = teamExchange()
  try {
    expect((await publish()).status).toBe(201)
    expect((await call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const question = { action: 'start', linkMadeAt: (await list('ben')).linkMadeAt, version: 1, anchor: { kind: 'connection', diagram: null, id: 'call' }, text: 'Why a direct call?' }
    const { id } = (await post('ben', question)).body

    const replies = await Promise.all([post('ana', { action: 'reply', id, text: 'It must be immediate.' }), post('ben', { action: 'reply', id, text: 'What if it is slow?' })])
    expect(replies.map((one) => one.status)).toEqual([200, 200])
    const [thread] = (await list('ana')).threads
    expect(thread.words).toBe('Checkout → Payments')
    expect(thread.messages.map((one: { text: string }) => one.text).toSorted()).toEqual(['It must be immediate.', 'What if it is slow?', 'Why a direct call?'])
    expect((await call('ana', 'GET', '/head')).body.version).toBe(1)

    // Both readers saw revision zero. The transaction must preserve only the winning assignment.
    const edits = ['ana', 'ben'].map(owner => ({ owner, due: '2027-01-31', text: `Check latency with ${owner}` }))
    const results = await Promise.all(edits.map(task => post(task.owner, { action: 'follow-up', id, revision: 0, task })))
    expect(results.map(result => result.status).sort()).toEqual([200, 409])
    const winner = edits[results.findIndex(result => result.status === 200)]!
    const [updated] = (await list('ben')).threads
    expect(updated.followUp).toMatchObject({ revision: 1, task: winner })
    expect(updated.events).toEqual([expect.objectContaining({ action: 'follow-up', revision: 1, task: winner })])
    expect(await call('ben', 'GET', '/feedback?view=tasks')).toEqual({
      status: 200, body: { tasks: [{ thread: id, version: 1, owner: winner.owner, due: winner.due }] },
    })

    expect((await call('ana', 'POST', '/access', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    const denied = { status: 403, body: { error: 'restricted' } }
    expect(await call('ben', 'GET', '/feedback')).toEqual(denied)
    expect(await call('ben', 'GET', '/feedback?view=tasks')).toEqual(denied)
    expect(await post('ben', { action: 'reply', id, text: 'Still here?' })).toEqual(denied)

    // Made again under the same id, the link is another one: neither its list nor a question for the old one carries over.
    expect((await call('ana', 'DELETE')).status).toBe(204)
    advance(1)
    expect((await publish()).status).toBe(201)
    expect((await list('ana')).threads).toEqual([])
    const stale = { status: 409, body: { error: 'none' } }
    expect(await post('ana', question)).toEqual(stale)

    const later = { ...question, linkMadeAt: (await list('ana')).linkMadeAt }
    expect((await post('ana', later)).status).toBe(201)
    advance(31)
    expect(await call('ana', 'GET', '/feedback')).toEqual({ status: 404, body: { error: 'none' } })
    expect((await publish(1)).status).toBe(200)
    expect((await list('ana')).threads).toEqual([])
    expect((await db.collection(`shares/${link.slice(3)}/threads`).get()).empty).toBe(true)
  } finally {
    await close()
  }
}, 30_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST).each([1, 5])('100 readers start, assign and verify distinct tasks across a publish on %i service instances', async instances => {
  const { db, publish, call, post, list, close } = teamExchange(instances)
  const people = Array.from({ length: 100 }, (_, i) => 'member' + i)
  const due = '2027-01-15'
  try {
    expect((await publish()).status).toBe(201)
    const revision = (await call('ana', 'GET', '/access')).body.revision
    const emails = people.map(uid => uid + '@example.org')
    expect((await call('ana', 'POST', '/access', { revision, change: { action: 'add-readers', emails } })).status).toBe(200)
    const { linkMadeAt } = await list('ana')
    const opened = await Promise.all(people.map(uid => post(uid, {
      action: 'start', version: 1, linkMadeAt, anchor: { kind: 'link' }, text: 'Question from ' + uid,
    })))
    expect(opened.filter(r => r.status !== 201)).toEqual([])
    const ids = opened.map(r => r.body.id as string)
    expect(new Set(ids).size).toBe(100)
    if (instances > 1) {
      const notices = await db.collection('notices/ana/waiting').get()
      expect(notices.docs.map(doc => doc.id).sort()).toEqual([...ids].sort())
    }
    // A full index needs a transactional read of the eviction candidates.
    const overflow = await post('ana', { action: 'start', version: 1, linkMadeAt, anchor: { kind: 'link' }, text: 'Another?' })
    expect(overflow).toEqual({ status: 400, body: { error: 'threads-full' } })
    const assigned = await Promise.all(people.map((uid, i) => post(uid, {
      action: 'follow-up', id: ids[i], revision: 0, task: { owner: uid, due, text: 'Check ' + uid },
    })))
    expect(assigned.filter(r => r.status !== 200)).toEqual([])
    expect((await publish(1)).status).toBe(200)
    const tasks = (uid: string) => call(uid, 'GET', '/feedback?view=tasks')
    const before = await tasks('member0')
    expect(before.body.tasks).toHaveLength(100)
    expect(before.body.tasks).toEqual(expect.arrayContaining(people.map((owner, i) => ({ thread: ids[i], owner, due, version: 1 }))))
    expect((await call('ana', 'POST', '/access', { action: 'remove-reader', email: emails[0] })).status).toBe(200)
    const verify = (i: number) => ({ action: 'verify', id: ids[i], version: 2, eventCount: 1, note: 'Tested ' + people[i] })
    const denied = { status: 403, body: { error: 'restricted' } }
    expect(await tasks('member0')).toEqual(denied)
    expect(await post('member0', verify(0))).toEqual(denied)
    const verified = await Promise.all(people.map((uid, i) => post(i ? uid : 'ana', verify(i))))
    expect(verified.filter(r => r.status !== 200)).toEqual([])
    if (instances > 1) {
      // Each account consumed its own allowance, even behind one shared office IP.
      const counts = await db.collection('uploadCounts').get()
      expect(counts.docs.filter(doc => doc.get('count') === 3).length).toBeGreaterThanOrEqual(99)
    }
    expect(await tasks('member99')).toEqual({ status: 200, body: { tasks: [] } })
    const { threads } = await list('ana')
    expect(threads).toHaveLength(100)
    for (const thread of threads) {
      const index = ids.indexOf(thread.id)
      expect(thread.messages[0].text).toBe('Question from ' + people[index])
      expect(thread.resolved).toBe(true)
      expect(thread.events[1].verification).toEqual({ version: 2, note: 'Tested ' + people[index] })
    }
    // Starting from retained history also needs a second document. Exactly one resolved task makes room.
    const later = await post('ana', { action: 'start', version: 1, linkMadeAt, anchor: { kind: 'link' }, text: 'Recheck v1' })
    expect(later.status).toBe(201)
    const current = (await list('ana')).threads
    expect(current).toHaveLength(100)
    expect(current.at(-1)).toMatchObject({ id: later.body.id, version: 1, current: false, resolved: false })
  } finally {
    await close()
  }
}, 90_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('persists discussion roles and applies a downgrade across service instances', async () => {
  const { publish, call, post, list, close } = teamExchange(2)
  try {
    expect((await publish()).status).toBe(201)
    const email = 'ben@example.org'
    const grant = async (action: string, role: string) => {
      const revision = (await call('ana', 'GET', '/access')).body.revision
      expect((await call('ana', 'POST', '/access', { revision, change: { action, email, role } })).status).toBe(200)
    }
    await grant('grant-role', 'viewer')
    const view = await list('ben')
    expect(view.canComment).toBe(false)
    const ask = { action: 'start', linkMadeAt: view.linkMadeAt, version: 1, anchor: { kind: 'link' }, text: 'Why?' }
    expect((await post('ben', ask)).status).toBe(403)
    await grant('set-role', 'commenter')
    const started = await post('ben', ask)
    expect(started.status).toBe(201)
    await grant('set-role', 'viewer')
    expect((await post('ben', { action: 'reply', id: started.body.id, text: 'Late reply' })).status).toBe(403)
    expect((await list('ben')).threads[0].messages).toHaveLength(1)
    expect((await call('ana', 'GET', '/access')).body.owned.changes[0]).toMatchObject({
      by: 'ana@example.org', who: email, fromRole: 'commenter', role: 'viewer',
    })
  } finally {
    await close()
  }
})
