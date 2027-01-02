import { Firestore } from '@google-cloud/firestore'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { describe, expect, it, vi } from 'vitest'
import type { AccessRequest } from '../../../src/io/linkAccess.ts'
import { PERSONAL_LINK_LIMIT, VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { moveByOperator } from '../accessRules.ts'
import type { Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { signInIsFresh } from './reader.ts'
import { meShares, meWatching } from './session.ts'

const NOW = Date.now()
const ID = 'abcdefghijklmnop'
const LINK = `/s/${ID}`
const person = (uid: string) => ({ uid, hd: 'acme.example', authTime: NOW / 1000, signInProvider: 'google.com', email: `${uid}@acme.example`, emailVerified: true })
const [owner, reader, colleague, publisher] = [person('ana'), person('ben'), person('cat'), person('dan')]
const outsider = { ...reader, hd: 'other.example' }
const personal = { ...reader, hd: undefined }
const restricted = { status: 403, body: { error: 'restricted' } }
const empty = { systems: [], total: 0, teams: [] }
const diagram = { overview: { purpose: 'Takes payments' }, about: { owner: 'Payments team' }, nodes: [{ id: 'api', name: 'Secret block' }] }
const content = { diagram, title: 'Checkout', note: 'Secret note', summary: 'Secret summary', days: 30 }
const hook = { url: 'https://hooks.slack.com/services/a/bcde' }

async function world(audience?: string, store?: ReturnType<typeof firestoreShareDb>) {
  let now = NOW
  const db = aFakeDb()
  const records = shareRecords(store ?? db, () => new Date(now))
  const post = vi.fn(async () => true)
  const env: Env = {
    RECORDS: records, NOTIFY: { post }, clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  const call = async (who: Who | null, method = 'GET', path = LINK, body?: unknown, version?: number) => {
    const headers = new Headers()
    if (who) headers.set('Authorization', `Bearer ${who.uid}`)
    if (body) headers.set('Content-Type', 'application/json')
    if (version) headers.set(VERSION_HEADER, String(version))
    const request = new Request(`https://share.example${path}`, { method, headers, body: JSON.stringify(body) })
    const verifyFirebase = async () => who
    if (path === '/me/shares' || path === '/me/watching') {
      let text = ''
      const response = { statusCode: 0, setHeader() {}, end(body?: string) { text = body ?? '' } }
      const handler = path === '/me/shares' ? meShares : meWatching
      await handler(request, response, env, { verifyFirebase, verifyGoogle: async () => null, findUser: async () => null, setCustomClaims: async () => {} })
      return { status: response.statusCode, body: JSON.parse(text) }
    }
    const response = await answer(request, { ...env, verifyFirebase }, () => now)
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  const change = (asked: AccessRequest, who: Who = owner) => call(who, 'POST', LINK + '/access', asked)
  const restrict = () => change({ action: 'set-audience', audience: 'named' })
  const add = (email = reader.email) => change({ action: 'add-reader', email })
  const remove = () => change({ action: 'remove-reader', email: reader.email })
  const publish = (who: Who, version: number, shown?: string) => call(who, 'PUT', LINK, { ...content, audience: shown }, version)
  expect((await call(owner, 'PUT', LINK, { ...content, audience })).status).toBe(201)
  return { db, records, env, post, call, change, restrict, add, remove, publish, wait: (days: number) => now += days * 86_400_000 }
}

describe('one audience across team routes', () => {
  it.each([
    ['named reader', reader, true], ['other colleague', colleague, false], ['other Workspace', outsider, false],
    ['personal account', personal, false], ['no sign-in', null, false], ['unverified address', { ...reader, emailVerified: false }, false],
    ['stale sign-in', { ...reader, authTime: 0 }, false], ['other provider', { ...reader, signInProvider: 'password' }, false],
  ] as const)('guards direct and aggregate answers for %s', async (_label, who, allowed) => {
    const { call, restrict, add, publish } = await world()
    for (const one of [reader, colleague]) await call(one, 'PUT', LINK + '/watch')
    await call(owner, 'PUT', LINK + '/listing')
    await call(owner, 'PUT', LINK + '/hooks', hook)
    await restrict()
    await add()
    await publish(owner, 1)

    for (const [method, path] of [
      ['GET', ''], ['GET', '/head'], ['GET', '/versions'], ['GET', '/versions/1'], ['GET', '/access'], ['DELETE', '/watch'], ['PUT', '/watch'],
      ['GET', '/listing'], ['GET', '/hooks'], ['PUT', '/hooks'], ['POST', '/hooks/1'], ['DELETE', '/hooks/1'],
    ] as const) {
      const answer = await call(who, method, LINK + path)
      if (allowed && !path.startsWith('/hooks') && path !== '/listing') expect(answer.status, path).toBe(method === 'DELETE' ? 204 : 200)
      else {
        expect([401, 403, 404], path).toContain(answer.status)
        expect(answer.body, path).toEqual({ error: expect.stringMatching(/^(word|team|none|restricted)$/) })
      }
    }
    // An old sign-in is asked to sign in again, rather than shown a list with the team links missing.
    const answersMe = who?.signInProvider === 'google.com' && signInIsFresh(who, Date.now())
    const watched = await call(who, 'GET', '/me/watching')
    if (allowed) expect(watched.body).toMatchObject({ watching: [{ title: 'Checkout', latestVersion: 2 }] })
    else expect(watched.body).toEqual(answersMe ? { watching: [] } : { error: 'word' })
    expect((await call(who, 'GET', '/me/shares')).body).toEqual(answersMe ? { shares: [] } : { error: 'word' })
    for (const path of ['/directory', '/directory?q=Secret', '/directory?team=Payments+team', '/directory?cursor=%5B%22a%22,%22a%22%5D']) {
      const found = await call(who, 'GET', path)
      if (allowed) expect(found.body).toMatchObject({ systems: [{ title: 'Checkout', purpose: 'Takes payments' }], total: 1, teams: ['Payments team'] })
      else expect(found.body).toEqual(found.status === 200 ? empty : { error: expect.stringMatching(/^(word|team)$/) })
    }
  })

  it('filters before sorting, counting, suggesting teams and making cursors even for concurrent searches', async () => {
    const { call, add } = await world('named')
    await add()
    await call(owner, 'PUT', LINK + '/listing')
    for (let n = 0; n < 20; n++) {
      const path = '/s/open' + String(n).padStart(12, '0')
      await call(owner, 'PUT', path, { title: 'A' + n, diagram: {} })
      await call(owner, 'PUT', path + '/listing')
    }
    const search = (who: Who, query = '') => call(who, 'GET', '/directory' + query)
    const [all, visible, denied] = await Promise.all([search(owner), search(reader), search(colleague)])
    expect(visible.body).toEqual(all.body)
    expect(all.body).toMatchObject({ total: 21, teams: ['Payments team'], cursor: expect.any(String) })
    expect(denied.body).toEqual({ systems: all.body.systems, total: 20, teams: [] })
    const next = '?cursor=' + encodeURIComponent(all.body.cursor)
    expect((await search(reader, next)).body.systems).toMatchObject([{ title: 'Checkout' }])
    expect((await search(colleague, next)).body).toEqual({ ...empty, total: 20 })
    expect(await call({ ...reader, uid: 'new' })).toEqual(restricted)
  })

  it('hides even owned rows after a change of Workspace, and asks a stale sign-in to sign in again', async () => {
    const { call } = await world('named')
    for (const path of ['/me/shares', '/me/watching']) {
      expect(JSON.stringify((await call(owner, 'GET', path)).body)).toContain('Checkout')
      expect((await call({ ...owner, authTime: 0 }, 'GET', path)).body).toEqual({ error: 'word' })
      for (const who of [{ ...owner, hd: undefined }, { ...owner, hd: 'other.example' }]) {
        expect((await call(who, 'GET', path)).body).toEqual(path.endsWith('shares') ? { shares: [] } : { watching: [] })
      }
    }
  })

  it('removes access with the same token, even when the first read was a watch summary', async () => {
    const { call, add, restrict, remove, publish } = await world()
    await call(reader, 'PUT', LINK + '/watch')
    await add()
    await restrict()
    expect((await call(reader, 'GET', '/me/watching')).body.watching).toHaveLength(1)
    expect(await call({ ...reader, uid: 'new' })).toEqual(restricted)
    expect((await call({ ...reader, email: 'renamed@acme.example' })).status).toBe(200)
    await remove()
    await publish(owner, 1)
    expect(await call(reader)).toEqual(restricted)
    expect(await call(reader, 'GET', LINK + '/head')).toEqual(restricted)
    expect((await call(reader, 'GET', '/me/watching')).body).toEqual({ watching: [] })
    expect((await publish(reader, 1)).status).toBe(403)
  })
})

describe('reader rights and ownership', () => {
  it('records changes by verified owners, limits addresses and rate limits the new actions', async () => {
    const { call, add, change, restrict, remove, env } = await world()
    for (const email of [owner.email, 'ben', 'ben@other.example', 'a b@acme.example']) expect((await add(email)).status).toBe(400)
    expect((await call(owner, 'POST', LINK + '/access', { action: 'set-audience', audience: 'everyone' })).status).toBe(400)
    for (const action of [{ action: 'set-audience', audience: 'named' }, { action: 'add-reader', email: colleague.email }, { action: 'remove-reader', email: colleague.email }] as const) {
      expect((await change(action, reader)).status).toBe(403)
      expect((await change(action, { ...owner, emailVerified: false })).status).toBe(400)
    }
    await add(' Ben@Acme.example ')
    await restrict()
    expect((await call(reader, 'GET', LINK + '/access')).body).toEqual({ part: 'reader', audience: 'named', revision: expect.any(String) })
    expect((await add()).body.owned.readers).toEqual([{ email: reader.email, bound: true }])
    expect(await call({ ...reader, uid: 'new' })).toEqual(restricted)
    await remove()
    const opened = await change({ action: 'set-audience', audience: 'workspace' })
    const by = { by: owner.email, at: new Date(NOW).toISOString() }
    expect(opened.body.owned.changes).toEqual([
      { ...by, kind: 'opened' }, { ...by, kind: 'removed-reader', who: reader.email },
      { ...by, kind: 'restricted' }, { ...by, kind: 'named-reader', who: reader.email },
    ])
    for (let n = 0; n < 100; n++) expect((await add(person('r' + n).email)).status).toBe(200)
    expect(await add()).toEqual({ status: 400, body: { error: 'readers-full' } })
    const limit = vi.fn(async () => ({ success: false }))
    env.UPLOADS = { limit }
    expect((await restrict()).status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'access:ana' })
  })

  it('keeps publisher and reader rights independent and checks a revoked publisher before reporting a stale version', async () => {
    const { records, call, change, restrict, publish, add, remove } = await world()
    await change({ action: 'invite', email: publisher.email })
    await change({ action: 'accept-invitation' }, publisher)
    await change({ action: 'invite', email: colleague.email })
    await add()
    await restrict()
    expect(await call(colleague, 'GET', LINK + '/access')).toEqual(restricted)
    expect((await publish(reader, 1)).status).toBe(403)
    expect((await call(publisher)).status).toBe(200)
    expect((await publish(publisher, 1)).status).toBe(200)
    await change({ action: 'invite', email: reader.email })
    await change({ action: 'accept-invitation' }, reader)
    await remove()
    expect((await call(reader)).status).toBe(200)
    await change({ action: 'remove', email: reader.email })
    expect(await call(reader)).toEqual(restricted)

    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      await change({ action: 'remove', email: publisher.email })
      await publish(owner, 2)
      return land(...args)
    })
    expect((await publish(publisher, 2)).status).toBe(403)
    expect(await call(publisher)).toEqual(restricted)
    expect((await records.get(ID))?.version).toBe(3)
  })

  it.each(['invite', 'offer'] as const)('refuses an %s from a page that did not say its person cannot open the link', async (action) => {
    const { change, restrict, add } = await world()
    await restrict()
    expect(await change({ action, email: reader.email })).toEqual({ status: 409, body: { error: 'changed' } })
    await add()
    expect((await change({ action, email: reader.email })).status).toBe(200)
  })

  it('still knows after many changes that a link was opened to the Workspace', async () => {
    const { change, add, remove, publish } = await world('named')
    await change({ action: 'set-audience', audience: 'workspace' })
    for (let n = 0; n < 80; n += 1) {
      await add()
      await remove()
    }
    expect(await publish(owner, 1)).toMatchObject({ status: 409, body: { error: 'audience' } })
    const { owned } = (await change({ action: 'add-reader', email: reader.email })).body
    expect(owned.changes).toHaveLength(150)
    expect(owned.changes.at(-1).kind).toBe('opened')
    expect((await publish(owner, 1, 'workspace')).status).toBe(200)
  })

  it('returns no offer details when leaving ends the last read grant', async () => {
    const { call, change, restrict } = await world()
    await change({ action: 'invite', email: publisher.email })
    await change({ action: 'accept-invitation' }, publisher)
    await change({ action: 'offer', email: publisher.email })
    await restrict()
    expect(await change({ action: 'leave' }, publisher)).toEqual({ status: 204, body: null })
    expect(await call(publisher, 'GET', LINK + '/access')).toEqual(restricted)
  })

  it('rejects an invalid audience on creation and refuses to widen through a publish', async () => {
    const { records, call } = await world('named')
    const otherId = 'otherlink0000000'
    expect((await call(owner, 'PUT', '/s/' + otherId, { ...content, audience: 'everyone' })).status).toBe(400)
    expect(await records.get(otherId)).toBeNull()
    expect(await call(owner, 'PUT', LINK, { ...content, audience: 'workspace' }, 1)).toEqual({ status: 409, body: { error: 'audience' } })
    expect(await call(colleague)).toEqual(restricted)
    expect((await call(owner, 'GET', LINK + '/access')).body.owned.changes).toEqual([{ kind: 'restricted', by: owner.email, at: new Date(NOW).toISOString() }])
  })

  it('keeps the earlier owner by account on handover and preserves the audience on operator recovery', async () => {
    const { records, call, change, add } = await world('named')
    await add()
    await add(colleague.email)
    await change({ action: 'offer', email: reader.email })
    const accepted = await change({ action: 'accept-ownership' }, reader)
    expect(accepted.body.owned).toMatchObject({ audience: 'named', readers: [{ email: colleague.email }, { email: owner.email, bound: true, role: 'viewer' }] })
    expect(accepted.body.owned.changes.slice(0, 2)).toMatchObject([
      { kind: 'took-over', by: reader.email },
      { kind: 'named-reader', by: reader.email, who: owner.email, role: 'viewer' },
    ])
    expect((await call(owner)).status).toBe(200)
    expect(await call({ ...owner, uid: 'new' })).toEqual(restricted)
    const link = (await records.get(ID))!
    await records.changeAccess(ID, link, (current) => moveByOperator(current, reader.uid, publisher, NOW))
    expect((await call(publisher, 'GET', LINK + '/access')).body.owned.audience).toBe('named')
    expect((await call(colleague)).status).toBe(200)
    expect(await call(person('other'))).toEqual(restricted)
  })

  it.each(['handover', 'operator recovery'])('keeps the places of accounts whose address one of the owners has now, on %s', async (how) => {
    const { records, call, change, add } = await world('named')
    const [shared, gained] = [{ ...owner, email: 'team@acme.example' }, { ...reader, email: 'lead@acme.example' }]
    // A reader joins with one shared address and a publisher with another. Then the Workspace gives both to other people.
    await add(shared.email)
    await call({ ...colleague, email: shared.email })
    await add(gained.email)
    await change({ action: 'invite', email: gained.email })
    await call({ ...publisher, email: gained.email })
    await change({ action: 'accept-invitation' }, { ...publisher, email: gained.email })
    await change({ action: 'remove-reader', email: gained.email })
    await add(reader.email)
    await call(reader)

    if (how === 'handover') {
      await change({ action: 'offer', email: gained.email }, shared)
      expect((await change({ action: 'accept-ownership' }, gained)).status).toBe(200)
    } else {
      const link = (await records.get(ID))!
      await records.changeAccess(ID, link, (current) => moveByOperator(current, owner.uid, gained, NOW))
    }

    expect((await call(gained, 'GET', LINK + '/access')).body.part).toBe('owner')
    expect((await call(colleague)).status).toBe(200)
    expect((await call(publisher, 'GET', LINK + '/access')).body.part).toBe('publisher')
    expect((await call(shared)).status).toBe(how === 'handover' ? 200 : 403)
  })

  it('keeps the audience when listed, updated, unlisted and renewed after expiry', async () => {
    const { call, add, publish, wait } = await world('named')
    await add()
    expect((await call(owner, 'PUT', LINK + '/listing')).status).toBe(200)
    expect((await publish(owner, 1)).status).toBe(200)
    expect((await call(colleague, 'GET', '/directory')).body).toEqual(empty)
    expect((await call(owner, 'DELETE', LINK + '/listing')).status).toBe(204)
    wait(31)
    const fresh = (who: Who) => ({ ...who, authTime: NOW / 1000 + 31 * 86_400 })
    expect((await publish(fresh(owner), 2)).status).toBe(200)
    expect((await call(fresh(reader))).status).toBe(200)
    expect(await call(fresh(colleague))).toEqual(restricted)
  })

  it('recognizes old access but refuses unreadable audiences in every projection', async () => {
    const { db, call, publish } = await world()
    await call(owner, 'PUT', LINK + '/listing')
    const doc = db.collection('shares').doc(ID)
    const data = (await doc.get()).data!()!
    const legacy = { publishers: [], changes: [] }
    expect((await call(reader)).status).toBe(200)
    await doc.set({ ...data, access: JSON.stringify(legacy) })
    expect((await call(reader)).status).toBe(200)
    for (const access of [null, {}, 'bad JSON', ...[{ audience: 'unknown', readers: [] }, { readers: [] }, { audience: null }, { audience: 'named', readers: [{}] }, { audience: 'workspace' }].map((extra) => JSON.stringify({ ...legacy, ...extra }))]) {
      await doc.set({ ...data, access })
      expect(await call(reader)).toEqual(restricted)
      expect(await call(owner)).toEqual(restricted)
      expect((await publish(owner, 1)).status).toBe(403)
      expect((await call(owner, 'GET', '/directory')).body).toEqual(empty)
      expect((await call(owner, 'GET', '/me/shares')).body).toEqual({ shares: [] })
      expect((await call(owner, 'GET', '/me/watching')).body).toEqual({ watching: [] })
    }
  })
})

describe('changes in flight', () => {
  it('binds only the first account and keeps concurrent changes on a GET', async () => {
    const { records, add, call } = await world('named')
    await add()
    const land = records.changeAccess.bind(records)
    vi.spyOn(records, 'changeAccess').mockImplementationOnce(async (...args) => {
      await add(colleague.email)
      return land(...args)
    })
    expect((await call(reader, 'GET', LINK + '/head')).status).toBe(200)
    expect((await call(colleague)).status).toBe(200)
    const shared = person('shared')
    await add(shared.email)
    const accounts = [shared, { ...shared, uid: 'new' }]
    const results = await Promise.all(accounts.map((who) => call(who, 'GET', LINK + '/versions')))
    expect(results.map((one) => one.status).toSorted()).toEqual([200, 403])
    for (const [index, who] of accounts.entries()) expect((await call(who)).status).toBe(results[index]!.status)
  })

  it.each([['named', 'workspace'], ['workspace', 'named']] as const)('refuses a publish that was shown %s once the link is for %s', async (shown, now) => {
    const { records, env, post, call, change, add } = await world(shown)
    await add(publisher.email)
    await change({ action: 'invite', email: publisher.email })
    await change({ action: 'accept-invitation' }, publisher)
    await call(owner, 'PUT', LINK + '/hooks', hook)
    // The owner's change lands after the publish was let in, so only the transaction can see it.
    env.RECORDS = {
      ...records,
      publishVersion: async (...asked) => {
        await change({ action: 'set-audience', audience: now })
        return records.publishVersion(...asked)
      },
    }
    const publish = (expectedAudience: string) => call(publisher, 'PUT', LINK, { ...content, audience: expectedAudience }, 1)
    expect(await publish(shown)).toEqual({ status: 409, body: { error: 'audience' } })
    expect(post).not.toHaveBeenCalled()
    expect((await call(owner, 'GET', LINK + '/head')).body.version).toBe(1)
    expect((await publish(now)).status).toBe(200)
  })

  it('tells a removed publisher nothing about a changed audience, and refuses an expectation it cannot read', async () => {
    const { records, env, call, change, add } = await world('named')
    await add(publisher.email)
    await change({ action: 'invite', email: publisher.email })
    await change({ action: 'accept-invitation' }, publisher)
    for (const expectedAudience of ['everyone', null, 1]) {
      expect((await call(publisher, 'PUT', LINK, { ...content, audience: expectedAudience }, 1)).status).toBe(400)
    }
    env.RECORDS = {
      ...records,
      publishVersion: async (...asked) => {
        await change({ action: 'set-audience', audience: 'workspace' })
        await change({ action: 'remove', email: publisher.email })
        return records.publishVersion(...asked)
      },
    }
    expect(await call(publisher, 'PUT', LINK, { ...content, audience: 'named' }, 1)).toEqual({ status: 403, body: { error: 'word' } })
  })

  it('excludes versions published after the link was read and access was taken away', async () => {
    const { records, add, remove, call, publish } = await world('named')
    await add()
    const read = records.versions.bind(records)
    vi.spyOn(records, 'versions').mockImplementationOnce(async (...args) => {
      await remove()
      await publish(owner, 1)
      return read(...args)
    })
    expect((await call(reader, 'GET', LINK + '/versions')).body.versions).toMatchObject([{ n: 1 }])
    expect(await call(reader, 'GET', LINK + '/versions/2')).toEqual(restricted)
  })

  it('checks the grant again inside an invitation acceptance', async () => {
    const { records, add, remove, change, call } = await world('named')
    await add()
    await call(reader)
    await change({ action: 'invite', email: reader.email })
    const land = records.changeAccess.bind(records)
    vi.spyOn(records, 'changeAccess').mockImplementationOnce(async (...args) => {
      await remove()
      return land(...args)
    })
    expect((await change({ action: 'accept-invitation' }, reader)).status).toBe(403)
    expect(await call(reader)).toEqual(restricted)
  })

  it('delivers separate answers for competing claims in one transaction', async () => {
    const { records, add, call } = await world('named')
    await add()
    await add(colleague.email)
    const binding = vi.spyOn(records, 'changeAccess')
    const answers = await Promise.all([call(reader), call({ ...reader, uid: 'new-account' }), call(colleague)])
    expect(answers.map(answer => answer.status)).toEqual([200, 403, 200])
    expect(binding).toHaveBeenCalledOnce()
    expect(await call({ ...reader, uid: 'new-account' })).toEqual(restricted)
  })

  it('cannot bind a reader who was removed during the GET', async () => {
    const { records, add, remove, call } = await world('named')
    await add()
    const land = records.changeAccess.bind(records)
    vi.spyOn(records, 'changeAccess').mockImplementationOnce(async (...args) => {
      await remove()
      return land(...args)
    })
    expect(await call(reader, 'GET', LINK + '/versions/1')).toEqual(restricted)
    expect(await call(reader)).toEqual(restricted)
  })

  it.each(['watch', 'unwatch', 'setLastSeen'] as const)('rechecks the reader before %s', async (method) => {
    const { records, add, remove, call, publish } = await world('named')
    await add()
    if (method !== 'watch') await call(reader, 'PUT', LINK + '/watch')
    await publish(owner, 1)
    const before = await records.watchers(ID)
    const land = records[method].bind(records) as (...args: unknown[]) => Promise<boolean>
    vi.spyOn(records, method).mockImplementationOnce(async (...args: unknown[]) => {
      await remove()
      return land(...args)
    })
    const result = method === 'setLastSeen' ? await call(reader) : await call(reader, method === 'watch' ? 'PUT' : 'DELETE', LINK + '/watch')
    expect(result).toEqual(restricted)
    expect(await records.watchers(ID)).toEqual(before)
  })

  it('pauses old channels and refuses new channels and test messages until widened', async () => {
    const { records, call, change, restrict, post, publish } = await world()
    await call(owner, 'PUT', LINK + '/hooks', hook)
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      await restrict()
      return land(...args)
    })
    expect((await publish(owner, 1)).status).toBe(200)
    const paused = { status: 403, body: { error: 'private-channel' } }
    expect(await call(owner, 'PUT', LINK + '/hooks', hook)).toEqual(paused)
    expect(await call(owner, 'POST', LINK + '/hooks/1')).toEqual(paused)
    expect((await call(owner, 'GET', LINK + '/hooks')).body.hooks).toHaveLength(1)
    expect(post).not.toHaveBeenCalled()
    await change({ action: 'set-audience', audience: 'workspace' })
    // A page from before audiences were sent names none. It may not know that the link was opened up.
    expect(await publish(owner, 2)).toEqual({ status: 409, body: { error: 'audience' } })
    expect((await publish(owner, 2, 'workspace')).status).toBe(200)
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce())
  })

  it('rechecks the audience when a channel is saved and before each message', async () => {
    const { records, call, change, restrict, post, publish } = await world()
    const land = records.putHook.bind(records)
    vi.spyOn(records, 'putHook').mockImplementationOnce(async (...args) => {
      await restrict()
      return land(...args)
    })
    expect((await call(owner, 'PUT', LINK + '/hooks', hook)).body).toEqual({ error: 'private-channel' })
    expect((await call(owner, 'GET', LINK + '/hooks')).body.hooks).toEqual([])
    await change({ action: 'set-audience', audience: 'workspace' })
    for (const suffix of ['a', 'b']) await call(owner, 'PUT', LINK + '/hooks', { url: hook.url + suffix })
    post.mockImplementationOnce(async () => {
      await restrict()
      return true
    })
    await publish(owner, 1, 'workspace')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(post).toHaveBeenCalledOnce()
  })
})

describe('personal team links', () => {
  const path = '/s/personalteam0001'
  const maker = { ...owner, hd: undefined, personalGoogle: true }
  const first = { ...content, audience: 'personal' }
  it('requires explicit creation, a confirmed Google account and a named-only audience', async () => {
    const { call, records } = await world()
    for (const who of [personal, { ...maker, emailVerified: false }, { ...maker, authTime: 0 }, owner]) {
      expect((await call(who, 'PUT', path, first)).status).toBeGreaterThanOrEqual(400)
    }
    for (const audience of [undefined, 'named', 'workspace']) {
      expect((await call(maker, 'PUT', path, { ...content, audience })).status).toBeGreaterThanOrEqual(400)
    }
    expect((await call(maker, 'PUT', path, first)).status).toBe(201)
    const link = await records.get(path.slice(3))
    expect(link).toMatchObject({ personalTeam: true, access: { audience: 'named' } })
    expect(link?.teamDomain).toBeUndefined()
    expect((await call({ ...maker, authTime: 0 }, 'GET', path + '/access')).status).toBe(401)
    expect((await call(maker, 'GET', path + '/access')).body.owned).toMatchObject({ personalTeam: true, audience: 'named' })
    expect((await call(maker, 'POST', '/s/unusedpersonal01/cancel')).status).toBe(200)
    expect((await call(maker, 'GET', '/me/shares')).body.shares).toHaveLength(1)
    expect((await call(maker, 'PUT', path + '/listing')).status).toBe(403)
    expect((await call(maker, 'POST', path + '/access', { action: 'set-audience', audience: 'workspace' })).status).toBe(403)
  })

  it('refuses a new link past the limit, still updates the ones there, and makes room when one stops', async () => {
    const { call } = await world()
    // This account also owns the Workspace link the setup made. My links hides it, so it must not count.
    const at = (n: number) => `/s/personallink${String(n).padStart(4, '0')}`
    for (let n = 1; n <= PERSONAL_LINK_LIMIT; n++) expect((await call(maker, 'PUT', at(n), first)).status).toBe(201)
    expect(await call(maker, 'PUT', at(99), first)).toMatchObject({ status: 409, body: { error: 'links-full' } })
    expect((await call(maker, 'PUT', at(1), { ...content, audience: 'named' }, 1)).status).toBe(200)
    expect((await call(maker, 'DELETE', at(1))).status).toBeLessThan(300)
    expect((await call(maker, 'PUT', at(99), first)).status).toBe(201)
  })

  it('binds a verified address, supports publishing, and revokes across versions and watching', async () => {
    const { call } = await world()
    const change = (action: string, who: Who = maker) => call(who, 'POST', path + '/access', { action, email: reader.email })
    expect((await call(maker, 'PUT', path, first)).status).toBe(201)
    expect((await call(personal, 'GET', path)).status).toBeGreaterThanOrEqual(400)
    expect((await change('add-reader')).body.owned.personalTeam).toBe(true)
    expect((await call(maker, 'POST', path + '/access', { change: { action: 'settle' } })).body.owned.personalTeam).toBe(true)
    expect((await call({ ...personal, emailVerified: false }, 'GET', path)).status).toBeGreaterThanOrEqual(400)
    expect((await call(personal, 'GET', path)).status).toBe(200)
    expect((await call({ ...personal, uid: 'reassigned' }, 'GET', path)).status).toBeGreaterThanOrEqual(400)
    expect((await call(personal, 'PUT', path + '/watch')).status).toBe(200)
    expect((await call(personal, 'PUT', path, { ...content, audience: 'named' }, 1)).status).toBe(403)
    expect((await change('invite')).status).toBe(200)
    expect((await change('accept-invitation', personal)).status).toBe(200)
    expect((await call(personal, 'PUT', path, { ...content, audience: 'named' }, 1)).status).toBe(200)
    expect((await change('remove')).status).toBe(200)
    expect((await change('remove-reader')).status).toBe(200)
    for (const part of ['', '/head', '/versions/1', '/access']) expect((await call(personal, 'GET', path + part)).status).toBeGreaterThanOrEqual(400)
    expect((await call(personal, 'GET', '/me/watching')).body.watching).toEqual([])
  })
})

it('excludes personal and domainless links from Workspace operator recovery', () => {
  const move = (link: { personalTeam?: true; teamDomain?: string }) => moveByOperator({ ownerUid: owner.uid, ...link }, owner.uid, reader, NOW)
  expect(move({ teamDomain: owner.hd }).ok).toBe(true)
  expect(move({}).ok).toBe(false)
  expect(move({ personalTeam: true, teamDomain: owner.hd }).ok).toBe(false)
})

describe('bulk Workspace access', () => {
  const emails = Array.from({ length: 100 }, (_, i) => person('member' + i).email)

  it('adds 100 named readers at once and binds only their own verified accounts', () => checkRoster())

  it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('binds 100 simultaneous first opens in Firestore', async () => {
    const db = new Firestore({ projectId: 'demo-readers-' + Date.now() })
    try {
      await checkRoster(firestoreShareDb(db))
    } finally {
      await db.terminate()
    }
  }, 60_000)

  async function checkRoster(store?: ReturnType<typeof firestoreShareDb>) {
    const { call, add } = await world('named', store)
    const access = LINK + '/access'
    const original = (await call(owner, 'GET', access)).body.revision
    const change = { action: 'add-readers', emails }
    const result = await call(owner, 'POST', access, { revision: original, change })
    expect(result.status).toBe(200)
    expect(result.body.owned.readers).toHaveLength(100)
    expect(result.body.owned.changes).toHaveLength(101)
    expect(result.body.owned.changes.at(-1).kind).toBe('restricted')
    expect(result.body.owned.changes.slice(0, 100).map((event: { who: string }) => event.who)).toEqual([...emails].reverse())
    expect(result.body.revision).not.toBe(original)
    expect(await add()).toMatchObject({ status: 400, body: { error: 'readers-full' } })
    const members = emails.map((_, i) => person('member' + i))
    const opened = await Promise.allSettled(members.map(member => call(member)))
    expect(opened.filter(reply => reply.status === 'fulfilled' && reply.value.status === 200)).toHaveLength(100)
    for (const member of members) {
      const reply = await call(member, 'GET', access)
      expect(reply.status).toBe(200)
      expect(reply.body.owned).toBeUndefined()
    }
    expect((await call(owner, 'GET', access)).body.owned.readers.every((r: { bound: boolean }) => r.bound)).toBe(true)
    expect(await call({ ...person('member0'), uid: 'reassigned' })).toEqual(restricted)
    expect(await call(colleague)).toEqual(restricted)
  }

  it('rejects stale, unverified, unauthorized, invalid and oversized batches without partial grants', async () => {
    const { call, add } = await world()
    const access = LINK + '/access'
    const read = async () => (await call(owner, 'GET', access)).body
    const initial = await read()
    const change = { action: 'add-readers', emails: [reader.email, colleague.email] }
    expect((await call(owner, 'POST', access, change)).status).toBe(400)
    expect((await call(reader, 'POST', access, { change, revision: initial.revision })).status).toBe(403)
    expect((await call({ ...owner, emailVerified: false }, 'POST', access, { change, revision: initial.revision })).status).toBe(400)
    for (const invalid of [[], [reader.email, 'bad'], [reader.email, owner.email], [reader.email, 'x@other.example'], [reader.email, 2], [...emails, 'extra@acme.example']]) {
      expect((await call(owner, 'POST', access, { change: { ...change, emails: invalid }, revision: initial.revision })).status).toBe(400)
    }
    expect(await read()).toEqual(initial)
    await add()
    const revision = (await read()).revision
    expect((await call(owner, 'POST', access, { change, revision: initial.revision })).status).toBe(409)
    expect((await call(owner, 'POST', access, { revision, change: { ...change, emails } })).body.error).toBe('readers-full')
    expect((await read()).owned.readers).toHaveLength(1)
    const result = await call(owner, 'POST', access, { revision, change: { ...change, emails: [...change.emails, colleague.email.toUpperCase()] } })
    expect(result.body.owned.readers).toHaveLength(2)
    expect(result.body.owned.changes).toHaveLength(2)
  })
})
