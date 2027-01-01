import { describe, expect, it, vi } from 'vitest'
import { SHARE_MAX_BYTES, VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { sessionDeps } from '../firebaseSession.ts'
import type { Who } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { teamHooks } from './hooks.ts'
import { admitOwner, putTeam, teamHead, teamOneVersion, teamOpen, teamVersions, teamWatch } from './team.ts'

const mockAuth = { verifyIdToken: vi.fn(), getUser: vi.fn(), setCustomUserClaims: vi.fn() }
vi.mock('firebase-admin/app', () => ({ getApps: () => [], initializeApp: vi.fn() }))
vi.mock('firebase-admin/auth', () => ({ getAuth: () => mockAuth }))
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = vi.fn() } }))

const id = 'abcdefghijklmnop'
const now = () => Date.UTC(2026, 11, 20)
const owner = { uid: 'owner', hd: 'example.org', authTime: now() / 1000, signInProvider: 'google.com' }
const legacy: ShareRecord = {
  id, mode: 'team', ownerUid: owner.uid, teamDomain: owner.hd, title: 'Checkout',
  createdAt: new Date(now() - 2000), updatedAt: new Date(now() - 1000), expiresAt: new Date(now() + 86400000),
}

function service(who: Who = owner, txGot?: string[]) {
  return {
    RECORDS: shareRecords(aFakeDb(txGot), () => new Date(now())),
    SHARES: { head: async () => null, get: vi.fn(), put: vi.fn(), delete: vi.fn() },
    verifyFirebase: async () => who,
    clientAddress: () => '192.0.2.1',
  } satisfies Env
}

function request(method = 'GET', body?: string) {
  return new Request('https://example.org/s/' + id, {
    method, body, headers: { Authorization: 'Bearer test', [VERSION_HEADER]: '1' },
  })
}

/** A first publish, which names no version. */
const creation = (body: string) =>
  new Request('https://example.org/s/' + id, { method: 'PUT', body, headers: { Authorization: 'Bearer test' } })

describe('team access', () => {
  it.each([
    ['missing link', null, false, owner, 404],
    ['expired link', legacy, true, owner, 404],
    ['stale session', legacy, false, { ...owner, authTime: 0 }, 401],
    ['invalid provider', legacy, false, { ...owner, signInProvider: 'password' }, 401],
    ['other owner', legacy, false, { ...owner, uid: 'other' }, 403],
  ] as const)('refuses owner access for %s', async (_reason, record, expired, who, status) => {
    const result = await admitOwner(request(), service(who), record, expired, now(), null)
    expect(result).toBeInstanceOf(Response)
    expect(result).toMatchObject({ status })
  })

  it('distinguishes personal accounts from missing credentials', async () => {
    const env = service({ uid: 'personal', signInProvider: 'google.com' })
    const guest = new Request('https://example.org/')
    expect((await teamHead(guest, env, legacy, false, null, now)).status).toBe(404)
    const denied = await teamHead(request(), env, legacy, false, null, now)
    expect(denied.status).toBe(403)
    expect(await denied.json()).toEqual({ error: 'team' })
    expect((await putTeam(request('PUT', '{}'), env, id, null, null, now())).status).toBe(403)
    expect(await env.RECORDS.get(id)).toBeNull()
  })

  it.each([
    ['open', (req: Request, env: Env, record: ShareRecord | null, expired: boolean) => teamOpen(req, env, id, record, expired, null, now)],
    ['head', (req: Request, env: Env, record: ShareRecord | null, expired: boolean) => teamHead(req, env, record, expired, null, now)],
    ['versions', (req: Request, env: Env, record: ShareRecord | null, expired: boolean) => teamVersions(req, env, id, record, expired, null, now)],
    ['version 1', (req: Request, env: Env, record: ShareRecord | null, expired: boolean) => teamOneVersion(req, env, id, 1, record, expired, null, now)],
    ['watch', (req: Request, env: Env, record: ShareRecord | null, expired: boolean) => teamWatch(req, env, id, record, expired, null, now)],
  ] as const)('answers a live, expired and missing link the same for %s when the bearer is invalid or absent', async (_route, call) => {
    const badBearer = () => new Request('https://example.org/s/' + id, { method: 'PUT', headers: { Authorization: 'Bearer not-a-token' } })
    const noHeader = () => new Request('https://example.org/s/' + id, { method: 'PUT' })
    const nonBearer = () => new Request('https://example.org/s/' + id, { method: 'PUT', headers: { Authorization: 'not-a-bearer' } })

    const unverified: Env = { ...service(), verifyFirebase: async () => null }
    const wrongProvider: Env = service({ ...owner, signInProvider: 'password' })
    const stale: Env = service({ ...owner, authTime: 0 })

    for (const env of [unverified, wrongProvider, stale]) {
      const live = await call(badBearer(), env, legacy, false)
      const expired = await call(badBearer(), env, legacy, true)
      const missing = await call(badBearer(), env, null, false)
      expect([live.status, await live.json()]).toEqual([401, { error: 'word' }])
      expect([expired.status, await expired.json()]).toEqual([401, { error: 'word' }])
      expect([missing.status, await missing.json()]).toEqual([401, { error: 'word' }])
    }

    for (const makeReq of [noHeader, nonBearer]) {
      const live = await call(makeReq(), unverified, legacy, false)
      const expired = await call(makeReq(), unverified, legacy, true)
      const missing = await call(makeReq(), unverified, null, false)
      expect([live.status, await live.json()]).toEqual([404, { error: 'none' }])
      expect([expired.status, await expired.json()]).toEqual([404, { error: 'none' }])
      expect([missing.status, await missing.json()]).toEqual([404, { error: 'none' }])
    }
  })

  it('asks legacy tokens without hdSub to refresh their session instead of denying the team', async () => {
    const verify = sessionDeps('client-id').verifyFirebase
    const env = { ...service(), verifyFirebase: verify }
    mockAuth.verifyIdToken.mockResolvedValue({
      uid: 'owner',
      hd: 'example.org',
      auth_time: now() / 1000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['workspace-sub'] } },
    })

    const head = await teamHead(request(), env, legacy, false, null, now)
    expect(head.status).toBe(401)
    expect(await head.json()).toEqual({ error: 'word' })
    const put = await putTeam(request('PUT', '{}'), env, id, null, null, now())
    expect(put.status).toBe(401)
    expect(await put.json()).toEqual({ error: 'word' })
    expect(await env.RECORDS.get(id)).toBeNull()
  })

  it('denies a token whose hdSub differs from its linked Google identity with 403 team', async () => {
    const env = { ...service(), verifyFirebase: sessionDeps('client-id').verifyFirebase }
    mockAuth.verifyIdToken.mockResolvedValue({
      uid: 'owner',
      hd: 'example.org',
      hdSub: 'workspace-sub',
      auth_time: now() / 1000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['personal-sub'] } },
    })

    const head = await teamHead(request(), env, legacy, false, null, now)
    expect(head.status).toBe(403)
    expect(await head.json()).toEqual({ error: 'team' })
  })
})

describe('links created before version history', () => {
  it('uses version one consistently for the head, watch and open operations', async () => {
    const env = service()
    await env.RECORDS.put(id, legacy)
    const head = await teamHead(request(), env, legacy, false, null, now)
    expect(await head.json()).toEqual({ version: 1, publishedAt: '', note: '' })
    const watching = await teamWatch(request('PUT'), env, id, legacy, false, null, now)
    expect(watching.status).toBe(200)
    expect(await env.RECORDS.watchers(id)).toMatchObject([{ uid: owner.uid, lastSeenVersion: 1 }])
    const opened = await teamOpen(request(), env, id, legacy, false, null, now)
    expect(await opened.json()).toMatchObject({ version: 1, diagram: null, title: legacy.title })
    // Opening a valid newer version moves the watcher's last seen along with it; the corrupt case below moves nothing.
    const versionTwo = { ...legacy, version: 2, diagramJson: '{"name":"Cart"}' }
    const openedTwo = await teamOpen(request(), env, id, versionTwo, false, null, now)
    expect(await openedTwo.json()).toMatchObject({ version: 2, diagram: { name: 'Cart' }, title: legacy.title })
    expect(await env.RECORDS.watchers(id)).toMatchObject([{ uid: owner.uid, lastSeenVersion: 2 }])
  })

  it('does not mark a corrupt diagram as read', async () => {
    const env = service()
    const seen = vi.spyOn(env.RECORDS, 'setLastSeen')
    const result = await teamOpen(request(), env, id, { ...legacy, diagramJson: '{' }, false, null, now)
    expect(result.status).toBe(503)
    expect(seen).not.toHaveBeenCalled()
  })

  it.each([
    [{ diagram: 'orders' }, { diagram: 'orders' }],
    [{ diagram: 'orders', block: 42 }, undefined],
    [{ diagram: 'orders', block: 'bad id' }, undefined],
  ] as const)('preserves history when updating with landing %j', async (landing, expected) => {
    const env = service()
    await env.RECORDS.put(id, legacy)
    const update = request('PUT', JSON.stringify({ diagram: { name: 'Cart' }, landing }))
    const result = await putTeam(update, env, id, legacy, null, now())
    expect(result.status).toBe(200)
    const record = await env.RECORDS.get(id)
    expect(record).toMatchObject({ title: legacy.title, version: 2, days: 90 })
    expect(record?.landing).toEqual(expected)
    const versions = await env.RECORDS.versions(id, legacy)
    expect(versions).toHaveLength(2)
    expect(versions.find(one => one.n === 1)).toMatchObject({ diagramJson: 'null', publishedAt: legacy.updatedAt })
    const versionTwo = versions.find(one => one.n === 2)
    expect(versionTwo).toMatchObject({ diagramJson: '{"name":"Cart"}', publishedBy: '' })
    // The kept landing is on the published version too, not only on the link.
    expect(versionTwo?.landing).toEqual(expected)
  })
})

describe('team publication', () => {
  it.each([
    ['empty', '', 400, 'empty'],
    ['oversize', 'x'.repeat(SHARE_MAX_BYTES + 1), 413, 'size'],
    ['invalid JSON', '{', 400, 'word'],
  ] as const)('rejects %s input without persisting a link', async (_kind, body, status, error) => {
    const env = service()
    const result = await putTeam(creation(body), env, id, null, null, now())
    expect(result.status).toBe(status)
    expect(await result.json()).toEqual({ error })
    expect(await env.RECORDS.get(id)).toBeNull()
  })

  it('rejects a publish when the address is limited even if the user is below quota', async () => {
    const env = service()
    const limit = vi.fn().mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false })
    const result = await putTeam(creation('{}'), { ...env, UPLOADS: { limit } }, id, null, null, now())
    expect(result.status).toBe(429)
    expect(limit.mock.calls).toEqual([[{ key: 'uid:owner' }], [{ key: '192.0.2.1' }]])
    expect(await env.RECORDS.get(id)).toBeNull()
  })

  it('keeps existing snapshots and other owners’ links out of the update path', async () => {
    const env = service()
    const publish = vi.spyOn(env.RECORDS, 'publishVersion')
    // A Request body can be read only once, so each call gets its own rather than sharing one.
    const snapshot = { ...legacy, mode: 'link' as const }
    expect((await putTeam(request('PUT', '{}'), env, id, snapshot, null, now())).status).toBe(400)
    expect((await putTeam(request('PUT', '{}'), env, id, { ...legacy, ownerUid: 'other' }, null, now())).status).toBe(403)
    expect(publish).not.toHaveBeenCalled()
  })

  it('does not subscribe the losing author when a concurrent create wins', async () => {
    const txGot: string[] = []
    const env = service(owner, txGot)
    await env.RECORDS.put(id, { ...legacy, ownerUid: 'other', version: 1 })
    const result = await putTeam(creation('{}'), env, id, null, null, now())
    expect(result.status).toBe(409)
    expect(await result.json()).toEqual({ error: 'version' })
    // A first make has no version to check against: the refusal came from the link read inside the transaction.
    expect(txGot).toContain('shares/' + id)
    expect(await env.RECORDS.watchers(id)).toEqual([])
    expect(await env.RECORDS.get(id)).toMatchObject({ ownerUid: 'other' })
  })
})

describe('team webhooks', () => {
  it('distinguishes a missing hook from unavailable delivery', async () => {
    const env = service()
    const send = () => teamHooks(request('POST'), env, id, legacy, false, null, now, undefined, 1)
    expect((await send())?.status).toBe(404)
    await env.RECORDS.put(id, legacy)
    await env.RECORDS.putHook(id, legacy, {
      n: 1, url: 'https://example.org/test', failures: 0, disabled: false,
      createdAt: new Date(now()), expiresAt: legacy.expiresAt,
    })
    const result = await send()
    expect(result?.status).toBe(502)
    expect(await result?.json()).toEqual({ error: 'hook' })
  })

  it.each(['{}', 'x'.repeat(2049)])('refuses missing or oversized webhook input %#', async body => {
    const env = service()
    const result = await teamHooks(request('PUT', body), env, id, legacy, false, null, now, 'hooks', null)
    expect(result?.status).toBe(400)
    expect(await env.RECORDS.hooks(id, legacy)).toEqual([])
  })
})
