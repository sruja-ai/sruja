import { Firestore, Timestamp } from '@google-cloud/firestore'
import { expect, it, vi } from 'vitest'
import { aFakeDb } from '../test/shareDb.ts'
import { firestoreShareDb } from './firestoreShareDb.ts'
import { DAY, type Who } from './http.ts'
import { restrictedLinks } from './restricted.ts'
import { answer, type Env } from './service.ts'
import type { ShareDb } from './shareDb.ts'

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const at = Date.UTC(2027, 0, 1)
const owner = { uid: 'owner', email: 'owner@example.org', hd: 'example.org', emailVerified: true, signInProvider: 'google.com', authTime: at / 1000 }
const guest = { ...owner, uid: 'guest', hd: undefined, personalGoogle: true, email: 'client@example.net' }
const id = 'restrictedLink01'
const path = '/restricted/' + id
const create = { action: 'create', image, title: 'Drawing', days: 30 }
const madeAt = new Date(at).toISOString()
const add = { action: 'add', emails: [' Client@example.net ', guest.email], revision: 1, madeAt }
const remove = { ...add, action: 'remove', revision: 2 }

function service(db: ShareDb, extra: Partial<Env> = {}) {
  return (who: Who, body?: unknown, url = path, now = at) => {
    const env: Env = { SHARES: undefined!, clientAddress: () => 'local', verifyFirebase: async () => who,
      RESTRICTED: restrictedLinks(db), ...extra }
    return answer(new Request('https://service.example' + url, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer test' }, body: JSON.stringify(body),
    }), env, () => now)
  }
}

it('requires explicit capability, a fresh Google identity and a Workspace creator', async () => {
  const db = aFakeDb()
  const off = service(db, { RESTRICTED: undefined })
  expect((await off(owner, create)).status).toBe(404)
  expect(await (await off(owner, undefined, '/config')).json()).not.toHaveProperty('restrictedLinks')
  const ask = service(db)
  expect(await (await ask(owner, undefined, '/config')).json()).toHaveProperty('restrictedLinks', true)
  for (const who of [guest, { ...owner, signInProvider: 'github.com', personalGithub: true }, { ...owner, authTime: 0 }, { ...owner, emailVerified: false }]) {
    expect((await ask(who, create)).ok).toBe(false)
  }
  for (const image of ['{}', create.image + 'AAAA', create.image.replace('Nk+A', 'AABB')]) {
    expect((await ask(owner, { ...create, image })).status).toBe(400)
  }
  expect((await ask(owner, { ...create, diagram: {} })).status).toBe(400)
  expect((await ask(owner, create)).status).toBe(200)
  expect((await ask(owner, create)).status).toBe(409)
  expect((await ask(owner, undefined, '/s/' + id + '/versions')).ok).toBe(false)
})

it('verifies the Workspace source and generation at creation', async () => {
  const db = aFakeDb()
  const ask = service(db)
  const source = { share: 'sourceShare00001', madeAt }
  const body = { ...create, source }
  expect((await ask(owner, body)).ok).toBe(false)
  const record = { mode: 'team', ownerUid: owner.uid, teamDomain: owner.hd, createdAt: new Date(at), expiresAt: new Date(at + DAY) }
  await db.collection('shares').doc(source.share).set(record)
  expect((await ask({ ...owner, uid: 'publisher' }, body)).ok).toBe(false)
  expect((await ask({ ...owner, hd: 'another.org' }, body)).ok).toBe(false)
  expect((await ask(owner, { ...create, source: { ...source, madeAt: 'other' } })).ok).toBe(false)
  expect((await ask(owner, body)).status).toBe(200)
})

it('limits viewers to the current picture and serializes edits, removal, expiry and stopping', async () => {
  const ask = service(aFakeDb())
  expect((await ask(owner, create)).ok).toBe(true)
  expect((await ask(guest)).status).toBe(404)
  expect((await ask(owner, { ...add, emails: [guest.email, owner.email] })).ok).toBe(false)
  expect((await ask(owner, { ...add, emails: Array.from({ length: 101 }, (_, i) => i + '@example.org') })).ok).toBe(false)
  expect(await (await ask(owner, add)).json()).toMatchObject({ readers: [guest.email], revision: 2 })
  expect((await ask(guest, remove)).ok).toBe(false)
  expect((await ask({ ...owner, hd: 'elsewhere.example' }, remove)).ok).toBe(false)
  expect((await ask(owner, add)).status).toBe(409)
  expect((await ask(owner, { ...remove, madeAt: 'other' })).status).toBe(409)
  const visible = { image, title: create.title, expiresAt: new Date(at + 30 * DAY).toISOString(), version: 1 }
  expect(await (await ask(guest)).json()).toEqual(visible)
  expect(await (await ask(owner)).json()).toMatchObject({ ...visible, readers: [guest.email] })
  expect(await (await ask(owner, undefined, '/restricted')).json()).toMatchObject({ links: [{ id, readers: [guest.email] }] })
  expect((await ask({ ...guest, uid: 'replacement' })).status).toBe(404)
  expect((await ask({ ...guest, email: 'other@example.org' })).status).toBe(404)
  const future = at + 30 * DAY
  expect((await ask({ ...guest, authTime: future / 1000 }, undefined, path, future)).status).toBe(404)
  expect((await ask(owner, { ...create, action: 'publish', title: 'New', revision: 2, madeAt })).ok).toBe(true)
  expect(await (await ask(guest)).json()).toEqual({ ...visible, version: 2, title: 'New' })
  expect((await ask(owner, { ...remove, revision: 3 })).ok).toBe(true)
  expect((await ask(guest)).status).toBe(404)
  expect((await ask(owner, { action: 'stop', revision: 4, madeAt })).ok).toBe(true)
  expect((await ask(owner)).status).toBe(404)
  expect((await ask(owner, create)).ok).toBe(false)
})

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('binds one UID under concurrent claims and revokes it', async () => {
  const db = new Firestore({ projectId: 'demo-restricted-' + Date.now() })
  try {
    const ask = service(firestoreShareDb(db))
    expect((await ask(owner, create)).ok).toBe(true)
    expect((await ask(owner, add)).ok).toBe(true)
    const document = await db.collection('restrictedLinks').doc(id).get()
    expect(document.get('expiresAt')).toBeInstanceOf(Timestamp)
    expect(document.get('expiresAt').toMillis()).toBe(at + 30 * DAY)
    const identities = [guest, { ...guest, uid: 'other' }]
    const responses = await Promise.all(identities.map(who => ask(who)))
    expect(responses.map(r => r.status).sort()).toEqual([200, 404])
    expect((await ask(owner, remove)).ok).toBe(true)
    for (const who of identities) expect((await ask(who)).status).toBe(404)
  } finally {
    await db.terminate()
  }
}, 20_000)

it('rechecks a concurrent removal before returning pixels from a first open', async () => {
  const db = aFakeDb()
  const ask = service(db)
  await ask(owner, create)
  await ask(owner, add)
  const held = db.holdNextCommitOf('restrictedLinks/' + id)
  const opening = ask(guest)
  await vi.waitFor(() => expect(held.asked).toBe(1))
  expect((await ask(owner, remove)).ok).toBe(true)
  held.release()
  expect((await opening).status).toBe(404)
})

it('enforces the independent link limit and counts only live links', async () => {
  const db = aFakeDb()
  const ask = service(db)
  for (let n = 0; n < 50; n++) {
    await db.collection('restrictedLinks').doc(String(n)).set({ ownerUid: owner.uid, expiresAt: new Date(at + DAY) })
  }
  expect(await (await ask(owner, create)).json()).toEqual({ error: 'links-full' })
  const later = at + DAY
  expect((await ask(owner, create, path, later)).ok).toBe(true)
})

it('bounds requests and applies both upload and read budgets', async () => {
  const db = aFakeDb()
  const ask = service(db, { UPLOADS: { limit: async () => ({ success: false }) } })
  expect((await ask(owner, create)).status).toBe(429)
  expect((await ask(owner)).status).toBe(429)
  expect((await service(db)(owner, { ...create, image: 'x'.repeat(524288) })).status).toBe(413)
})
