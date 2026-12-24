import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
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

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('two people discuss a connection in Firestore until access, the link or its time ends', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  const link = `/s/${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
  let now = START
  const env: Env = {
    RECORDS: shareRecords(firestoreShareDb(db), () => new Date(now)), FEEDBACK_WRITES: true, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  async function call(uid: string, method: string, path = '', body?: unknown, version?: number) {
    const request = new Request(`https://example.org${link}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json', ...(version ? { [VERSION_HEADER]: String(version) } : {}) },
    })
    const who = { uid, email: `${uid}@example.org`, emailVerified: true, hd: 'example.org', authTime: now / 1000, signInProvider: 'google.com' }
    const response = await answer(request, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const publish = (version?: number) => call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, ...(version ? {} : { audience: 'named' }) }, version)
  const post = (uid: string, body: unknown) => call(uid, 'POST', '/feedback', body)
  const list = async (uid: string) => (await call(uid, 'GET', '/feedback')).body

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

    expect((await call('ana', 'POST', '/access', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    const denied = { status: 403, body: { error: 'restricted' } }
    expect(await call('ben', 'GET', '/feedback')).toEqual(denied)
    expect(await post('ben', { action: 'reply', id, text: 'Still here?' })).toEqual(denied)

    // Made again under the same id, the link is another one: neither its list nor a question for the old one carries over.
    expect((await call('ana', 'DELETE')).status).toBe(204)
    now += DAY
    expect((await publish()).status).toBe(201)
    expect((await list('ana')).threads).toEqual([])
    const stale = { status: 409, body: { error: 'none' } }
    expect(await post('ana', question)).toEqual(stale)

    const later = { ...question, linkMadeAt: (await list('ana')).linkMadeAt }
    expect((await post('ana', later)).status).toBe(201)
    now += 31 * DAY
    expect(await call('ana', 'GET', '/feedback')).toEqual({ status: 404, body: { error: 'none' } })
    expect((await publish(1)).status).toBe(200)
    expect((await list('ana')).threads).toEqual([])
    expect((await db.collection(`shares/${link.slice(3)}/threads`).get()).empty).toBe(true)
  } finally {
    await db.recursiveDelete(db.collection('shares').doc(link.slice(3)))
    await db.terminate()
  }
}, 30_000)
