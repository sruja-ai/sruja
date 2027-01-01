import { describe, expect, it, vi } from 'vitest'
import { Firestore } from '@google-cloud/firestore'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { answer, type Env } from '../service.ts'

const now = () => Date.UTC(2026, 11, 30)
const origin = 'https://editor.example'
const id = crypto.randomUUID()
const path = '/plans/' + id
const draft = { version: null, name: 'Current → Target', text: '{"history":[{"status":"Planned"}]}' }

function setup() {
  const db = aFakeDb()
  const env: Env = {
    PLAN_DB: db,
    SHARES: { head: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() },
    ALLOWED_ORIGINS: origin,
    clientAddress: () => '192.0.2.1',
    verifyFirebase: async uid => {
      const common = { uid, authTime: now() / 1000, signInProvider: 'google.com' }
      if (uid === 'revoked') return null
      if (uid === 'unconfirmed') return common
      if (uid === 'stale') return { ...common, authTime: 0, hd: 'team.example' }
      if (uid === 'other-provider') return { ...common, signInProvider: 'password', hd: 'team.example' }
      if (uid === 'github') return { ...common, signInProvider: 'github.com', personalGithub: true }
      if (uid === 'personal') return { ...common, personalGoogle: true }
      return { ...common, hd: 'team.example' }
    },
  }
  const call = (method: string, url = path, input?: unknown, token = 'alice', page = origin) => answer(new Request(origin + url, {
    method,
    headers: { Origin: page, 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: input === undefined ? undefined : JSON.stringify(input),
  }), env, now)
  return { call, db, env }
}

describe('private target plans', () => {
  it.each(['alice', 'personal', 'github'])('returns private summaries and the full selected plan for %s', async uid => {
    const { call, env } = setup()
    const created = await call('PUT', path, draft, uid)
    expect(created.status).toBe(200)
    const summary = await created.json()
    expect(summary).toEqual({ id, at: now(), version: expect.any(String), name: draft.name })
    const list = await call('GET', '/plans', undefined, uid)
    expect(list.headers.get('Cache-Control')).toBe('no-store')
    expect(list.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect(await list.json()).toEqual({ plans: [summary] })
    expect(await (await call('GET', path, undefined, uid)).json()).toEqual({ ...summary, text: draft.text })
    expect(env.SHARES.put).not.toHaveBeenCalled()
  })

  it('isolates same-workspace accounts even with identical ids and a known version', async () => {
    const { call } = setup()
    const { version } = await (await call('PUT', path, { ...draft, uid: 'bob' })).json()
    expect(await (await call('GET', '/plans?uid=alice', undefined, 'bob')).json()).toEqual({ plans: [] })
    expect((await call('GET', path, undefined, 'bob')).status).toBe(404)
    expect((await call('DELETE', path, { version }, 'bob')).status).toBe(409)
    expect((await call('PUT', path, { ...draft, version }, 'bob')).status).toBe(409)
    expect((await call('PUT', path, { ...draft, name: 'Second' }, 'bob')).status).toBe(200)
    expect((await (await call('GET')).json()).name).toBe(draft.name)
  })

  it('allows one concurrent edit and rejects stale deletes, overwrites and replays after deletion', async () => {
    const { call } = setup()
    const { version } = await (await call('PUT', path, draft)).json()
    const attempts = await Promise.all(['One', 'Two'].map(name => call('PUT', path, { ...draft, name, version })))
    expect(attempts.map(r => r.status).sort()).toEqual([200, 409])
    const next = await attempts.find(r => r.ok)!.json()
    expect(next.version).not.toBe(version)
    expect((await call('PUT', path, draft)).status).toBe(409)
    expect((await call('DELETE', path, { version })).status).toBe(409)
    expect(await (await call('GET')).json()).toEqual({ ...next, text: draft.text })
    expect(await (await call('DELETE', path, { version: next.version })).json()).toEqual({ ok: true })
    expect((await call('PUT', path, { ...draft, version: next.version })).status).toBe(409)
    expect((await call('GET')).status).toBe(404)
    expect(await (await call('GET', '/plans')).json()).toEqual({ plans: [] })
  })

  it('bounds concurrent creations and frees a slot on delete', async () => {
    const { call } = setup()
    const created = await Promise.all(Array.from({ length: 11 }, () => call('PUT', '/plans/' + crypto.randomUUID(), draft)))
    expect(created.filter(r => r.ok)).toHaveLength(10)
    expect(await created.find(r => !r.ok)!.json()).toEqual({ error: 'full' })
    const one = await created.find(r => r.ok)!.json()
    expect((await call('DELETE', '/plans/' + one.id, { version: one.version })).status).toBe(200)
    expect((await call('PUT', path, draft)).status).toBe(200)
  })

  it('denies missing, invalid and old identities, unapproved origins and limited accounts', async () => {
    const { call, env } = setup()
    for (const token of ['', 'revoked', 'other-provider', 'stale']) {
      expect((await call('GET', '/plans', undefined, token)).status).toBe(401)
    }
    expect((await call('GET', '/plans', undefined, 'unconfirmed')).status).toBe(403)
    expect((await call('PUT', path, draft, 'alice', 'https://other.example')).status).toBe(403)
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect((await call('PUT', path, draft)).status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'plans:alice' })
  })

  it('bounds input before changing storage, including multibyte text', async () => {
    const { call } = setup()
    expect((await call('PUT', '/plans/not-an-id', draft)).status).toBe(404)
    for (const patch of [{ name: ' ' }, { name: 'x'.repeat(161) }, { version: 'old' }, { text: 'bad' }, { text: '[]' }]) {
      expect((await call('PUT', path, { ...draft, ...patch })).status).toBe(400)
    }
    expect((await call('DELETE', path, { version: null })).status).toBe(400)
    for (const value of ['é'.repeat(350000), 'x'.repeat(1500000)]) {
      expect((await call('PUT', path, { ...draft, text: JSON.stringify({ value }) })).status).toBe(413)
    }
    expect(await (await call('GET', '/plans')).json()).toEqual({ plans: [] })
  })

  it('keeps the last plan when storage refuses the transaction', async () => {
    const { call, db } = setup()
    const saved = await (await call('PUT', path, draft)).json()
    db.failNextWrite()
    const result = await call('PUT', path, { ...draft, version: saved.version, name: 'Changed' })
    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({ error: 'unknown' })
    expect(await (await call('GET')).json()).toEqual({ ...saved, text: draft.text })
  })
})

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('keeps one complete revision across two service instances in Firestore', async () => {
  const clients = [new Firestore({ projectId: 'sruja-share-test' }), new Firestore({ projectId: 'sruja-share-test' })]
  try {
    const user = crypto.randomUUID()
    const devices = clients.map(db => {
      const { env, call } = setup()
      env.PLAN_DB = firestoreShareDb(db)
      return (method: string, input?: unknown, url = path) => call(method, url, input, user)
    })
    const first = devices[0]!
    const second = devices[1]!
    const { version } = await (await first('PUT', draft)).json()
    const attempts = await Promise.all(devices.map((device, i) => device('PUT', { ...draft, text: JSON.stringify({ i }), version })))
    expect(attempts.map(r => r.status).sort()).toEqual([200, 409])
    const winner = attempts.findIndex(r => r.ok)
    const last = await attempts[winner]!.json()
    expect(await (await second('GET')).json()).toEqual({ ...last, text: JSON.stringify({ i: winner }) })
    expect(await (await first('GET', undefined, '/plans')).json()).toEqual({ plans: [last] })
    expect((await second('DELETE', { version: last.version })).status).toBe(200)
    expect((await first('GET')).status).toBe(404)
  } finally {
    await Promise.all(clients.map(db => db.terminate()))
  }
}, 30000)
