import { describe, expect, it, vi } from 'vitest'
import type { AccessRequest } from '../../../src/io/linkAccess.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { moveByOperator } from '../accessRules.ts'
import { moveCode } from '../moveCode.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import type { Who } from '../http.ts'
import { answer } from '../service.ts'
import type { Env } from '../service.ts'
import { watchingList } from './session.ts'
import { shareRecords } from '../shareRecords.ts'

const NOW = Date.UTC(2026, 11, 20)
const DAY = 86_400_000
const LINK = 'abcdefghijklmnop'
const person = (uid: string, hd: string | undefined = 'acme.example'): Who => ({ uid, hd, authTime: NOW / 1000, signInProvider: 'google.com', email: `${uid}@${hd ?? 'mail.example'}`, emailVerified: true })
const [ana, ben, cat] = [person('ana'), person('ben'), person('cat')]
const eve = person('eve', 'other.example')
const personal: Who = { ...person('pat'), hd: undefined }

/** The service over one fake database, with a link that Ana made. */
async function world() {
  let at = NOW
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(at))
  const call = async (who: Who | null, method: string, path = '', body?: unknown, headers: Record<string, string> = {}, more: Partial<Env> = {}, id = LINK) => {
    const fresh = who && who.authTime !== 0 ? { ...who, authTime: at / 1000 } : who
    const env: Env = { SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} }, RECORDS: records, verifyFirebase: async () => fresh, clientAddress: () => '192.0.2.1', ...more }
    const request = new Request(`https://share.example/s/${id}${path}`, {
      method,
      headers: { ...(who ? { Authorization: 'Bearer token' } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const response = await answer(request, env, () => at)
    const text = await response.text()
    return { status: response.status, body: text === '' ? null : JSON.parse(text) }
  }
  const publish = (who: Who, title: string, version?: number, days = 30) =>
    call(who, 'PUT', '', { title, days, diagram: { version: 1, nodes: [] } }, version === undefined ? {} : { [VERSION_HEADER]: String(version) })
  const access = async (who: Who) => {
    const { revision: _revision, ...told } = (await call(who, 'GET', '/access')).body
    return told
  }
  const revision = async (who: Who): Promise<string> => (await call(who, 'GET', '/access')).body.revision
  const askOn = (who: Who, revision: string | undefined, change: AccessRequest) => call(who, 'POST', '/access', { change, revision })
  const ask = (who: Who, asked: AccessRequest) => call(who, 'POST', '/access', asked)
  /** Makes someone a publisher who has accepted. */
  const appoint = async (who: Who) => {
    await ask(ana, { action: 'invite', email: who.email! })
    await ask(who, { action: 'accept-invitation' })
  }
  await publish(ana, 'Checkout')
  return { db, records, call, publish, access, revision, ask, askOn, appoint, wait: (days: number) => (at += days * DAY) }
}

describe('publishers of a team link', () => {
  it('tells readers and publishers who can open a restricted link without sharing the list', async () => {
    const { access, ask, appoint } = await world()
    await appoint(ben)
    await ask(ana, { action: 'add-reader', email: cat.email! })
    await ask(ana, { action: 'set-audience', audience: 'named' })
    expect(await access(ben)).toEqual({ part: 'publisher', audience: 'named' })
    expect(await access(cat)).toEqual({ part: 'reader', audience: 'named' })
  })

  it('may publish once they have accepted, and nothing else', async () => {
    const { records, call, publish, access, ask } = await world()
    expect((await publish(ben, 'By Ben', 1)).status).toBe(403)
    expect((await ask(ana, { action: 'invite', email: ' Ben@Acme.example ' })).body.owned.publishers).toEqual([{ email: 'ben@acme.example', accepted: false }])
    expect(await access(ben)).toEqual({ part: 'invited', audience: 'workspace', invitedBy: 'ana@acme.example' })
    expect((await publish(ben, 'By Ben', 1)).status).toBe(403)

    expect((await ask(ben, { action: 'accept-invitation' })).body).toEqual({ part: 'publisher', audience: 'workspace', revision: expect.any(String) })
    expect((await publish(ben, 'By Ben', 1, 365)).status).toBe(200)
    expect(await records.get(LINK)).toMatchObject({ title: 'By Ben', version: 2, ownerUid: 'ana', days: 30 })
    expect((await records.versions(LINK, (await records.get(LINK))!)).map((one) => one.publishedBy)).toEqual(['ana@acme.example', 'ben@acme.example'])

    expect((await publish(ben, 'Old', 1)).status).toBe(409)
    for (const [method, path] of [['DELETE', ''], ['PUT', '/listing'], ['DELETE', '/listing'], ['GET', '/listing'], ['GET', '/hooks'], ['PUT', '/hooks']] as const) {
      expect((await call(ben, method, path, path === '/hooks' && method === 'PUT' ? { url: 'https://hooks.slack.com/x' } : undefined)).status, `${method} ${path}`).toBe(403)
    }
    for (const asked of [{ action: 'invite', email: 'cat@acme.example' }, { action: 'remove', email: 'ben@acme.example' }, { action: 'offer', email: 'ben@acme.example' }, { action: 'withdraw' }] as const) {
      expect((await ask(ben, asked)).status, asked.action).toBe(403)
    }
    expect((await records.get(LINK))?.ownerUid).toBe('ana')
  })

  it('cannot bring a stopped link back by publishing an update to it', async () => {
    const { records, call, publish, appoint } = await world()
    await appoint(ben)
    const land = records.publishVersion.bind(records)
    // The owner stops the link while Ben's publish is on its way, and Ben tries once more after it.
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      expect((await call(ana, 'DELETE')).status).toBe(204)
      return land(...args)
    })
    expect(await publish(ben, 'By Ben', 1)).toEqual({ status: 404, body: { error: 'none' } })
    expect(await publish(ben, 'By Ben', 1)).toEqual({ status: 404, body: { error: 'none' } })
    expect(await publish(ana, 'Checkout', 1)).toEqual({ status: 404, body: { error: 'none' } })
    expect(await records.get(LINK)).toBeNull()
    expect((await publish(ana, 'Checkout')).status).toBe(201)
  })

  it('lose the right at once when they are taken away, even while a publish runs', async () => {
    const { records, publish, ask, appoint, access } = await world()
    await appoint(ben)
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      await ask(ana, { action: 'remove', email: 'ben@acme.example' })
      return land(...args)
    })
    expect((await publish(ben, 'Late', 1)).status).toBe(403)
    expect(await records.get(LINK)).toMatchObject({ title: 'Checkout', version: 1 })
    expect(await access(ben)).toEqual({ part: 'reader', audience: 'workspace' })
    expect((await ask(ben, { action: 'accept-invitation' })).status).toBe(409)
  })

  it('cannot bring back an expired link, even one that expires while a publish runs', async () => {
    const { records, publish, appoint, wait } = await world()
    await appoint(ben)
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      wait(31)
      return land(...args)
    })
    expect((await publish(ben, 'Late', 1)).status).toBe(403)
    expect((await publish(ben, 'Later', 1)).status).toBe(403)
    expect(await records.get(LINK)).toMatchObject({ title: 'Checkout', version: 1 })
    expect((await publish(ana, 'Renewed', 1)).status).toBe(200)
  })

  it('tells only the owner of an expired link which audience to confirm when renewing it', async () => {
    const { call, ask, appoint, wait, records } = await world()
    await appoint(ben)
    await ask(ana, { action: 'set-audience', audience: 'named' })
    await ask(ana, { action: 'set-audience', audience: 'workspace' })
    wait(31)
    const none = { status: 404, body: { error: 'none' } }
    const renewalPath = '/access?for=renewal'
    expect(await call(ana, 'GET', '/access')).toEqual(none)
    expect(await call(ana, 'GET')).toEqual(none)
    expect(await call(ana, 'POST', renewalPath, { action: 'set-audience', audience: 'named' })).toEqual(none)
    for (const who of [ben, cat, eve, person('ana', 'other.example')]) expect(await call(who, 'GET', renewalPath)).toEqual(none)
    expect((await call({ ...ana, authTime: 0 }, 'GET', renewalPath)).status).toBe(401)
    expect(await call(ana, 'GET', renewalPath)).toEqual({ status: 200, body: { part: 'owner', audience: 'workspace' } })
    const renew = (audience?: 'named' | 'workspace') => call(ana, 'PUT', '', { title: 'Renewed', days: 30, diagram: {}, audience }, { [VERSION_HEADER]: '1' })
    expect(await renew()).toEqual({ status: 409, body: { error: 'audience' } })
    expect(await renew('named')).toEqual({ status: 409, body: { error: 'audience' } })
    expect(await records.get(LINK)).toMatchObject({ version: 1 })
    expect((await renew('workspace')).status).toBe(200)
    expect(await records.get(LINK)).toMatchObject({ version: 2, access: { audience: 'workspace' } })
  })

  it('cannot renew or unlist a listed link that expires while a publish waits for the directory', async () => {
    const { db, records, call, publish, appoint, wait } = await world()
    await appoint(ben)
    expect((await call(ana, 'PUT', '/listing')).status).toBe(200)
    const run = db.runTransaction.bind(db)
    vi.spyOn(db, 'runTransaction').mockImplementationOnce((change) => {
      let reads = 0
      return run((tx) => {
        const get = tx.get.bind(tx)
        vi.spyOn(tx, 'get').mockImplementation(async (target) => {
          if ('set' in target && ++reads === 2) wait(31)
          return get(target)
        })
        return change(tx)
      })
    })
    expect((await publish(ben, 'Late', 1)).status).toBe(403)
    expect(await records.get(LINK)).toMatchObject({ title: 'Checkout', version: 1, listedDomain: 'acme.example' })
  })

  it('stay when the owner publishes, and when one was named while that publish ran', async () => {
    const { records, publish, ask, appoint, access } = await world()
    await appoint(ben)
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      await ask(ana, { action: 'invite', email: 'cat@acme.example' })
      return land(...args)
    })
    expect((await publish(ana, 'Again', 1)).status).toBe(200)
    expect((await access(ana)).owned.publishers).toEqual([{ email: 'ben@acme.example', accepted: true }, { email: 'cat@acme.example', accepted: false }])
  })

  it('can decline or leave, and an owner cannot leave without someone to take over', async () => {
    const { ask, appoint, access } = await world()
    await ask(ana, { action: 'invite', email: 'cat@acme.example' })
    expect((await ask(cat, { action: 'decline-invitation' })).body).toEqual({ part: 'reader', audience: 'workspace', revision: expect.any(String) })
    await appoint(ben)
    expect((await ask(ben, { action: 'leave' })).body).toEqual({ part: 'reader', audience: 'workspace', revision: expect.any(String) })
    expect((await ask(ana, { action: 'leave' })).status).toBe(403)
    expect((await access(ana)).owned.changes.map((one: { kind: string; by: string }) => `${one.by} ${one.kind}`)).toEqual([
      'ben@acme.example left', 'ben@acme.example accepted', 'ana@acme.example invited', 'cat@acme.example declined', 'ana@acme.example invited',
    ])
  })

  it('are tied to the account that accepted, not to the address', async () => {
    const { publish, ask, appoint, access } = await world()
    await appoint(ben)
    const later = { ...person('someone-new'), email: ben.email! }
    expect(await access(later)).toEqual({ part: 'reader', audience: 'workspace' })
    expect((await publish(later, 'Mine now', 1)).status).toBe(403)
    expect((await ask(later, { action: 'accept-invitation' })).status).toBe(409)
  })

  it('must answer an invitation within thirty days', async () => {
    const { publish, ask, access, wait } = await world()
    await publish(ana, 'Checkout', 1, 365)
    await ask(ana, { action: 'invite', email: 'ben@acme.example' })
    await ask(ana, { action: 'offer', email: 'cat@acme.example' })
    wait(31)
    expect(await access(ben)).toEqual({ part: 'reader', audience: 'workspace' })
    expect((await ask(ben, { action: 'accept-invitation' })).status).toBe(409)
    expect((await ask(cat, { action: 'accept-ownership' })).status).toBe(409)
    expect((await access(ana)).owned).toMatchObject({ publishers: [] })
  })
})

describe('handing a team link over', () => {
  it('needs the person named to accept, and keeps the link as it is', async () => {
    const { records, call, publish, access, ask, appoint } = await world()
    await appoint(cat)
    await call(ben, 'PUT', '/watch')
    await call(ana, 'PUT', '/listing')
    await publish(ana, 'Checkout', 1)
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    expect(await access(ben)).toEqual({ part: 'reader', audience: 'workspace', offeredBy: 'ana@acme.example' })
    expect((await publish(ben, 'Early', 2)).status).toBe(403)
    expect((await ask(cat, { action: 'accept-ownership' })).status).toBe(409)

    const { ownerUid: _before, access: _was, ownershipEpoch: epochBefore, ...kept } = (await records.get(LINK))!
    expect((await ask(ben, { action: 'accept-ownership' })).body).toMatchObject({ part: 'owner', owned: { publishers: [{ email: 'cat@acme.example', accepted: true }] } })
    const { ownerUid, access: _now, ownershipEpoch: epochAfter, ...after } = (await records.get(LINK))!
    expect(ownerUid).toBe('ben')
    expect(epochAfter).toBe((epochBefore ?? 0) + 1)
    expect(after).toEqual(kept)
    expect((await records.watchers(LINK)).map((one) => one.uid).toSorted()).toEqual(['ana', 'ben'])
    expect(await records.versions(LINK, (await records.get(LINK))!)).toHaveLength(2)
    expect((await records.listedIn('acme.example')).map((one) => one.id)).toEqual([LINK])

    expect(await access(ana)).toEqual({ part: 'reader', audience: 'workspace' })
    expect((await publish(ana, 'Mine still', 2)).status).toBe(403)
    expect((await call(ana, 'DELETE')).status).toBe(403)
    expect((await publish(ben, 'Mine', 2)).status).toBe(200)
    expect((await publish(cat, 'And hers', 3)).status).toBe(200)
    expect((await call(ben, 'DELETE')).status).toBe(204)
  })

  it('goes to one person when two accept at the same time', async () => {
    const { records, ask } = await world()
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    await ask(ana, { action: 'offer', email: 'cat@acme.example' })
    const answers = await Promise.all([ask(ben, { action: 'accept-ownership' }), ask(cat, { action: 'accept-ownership' })])
    expect(answers.map((one) => one.status)).toEqual([409, 200])
    expect((await records.get(LINK))?.ownerUid).toBe('cat')

    await ask(cat, { action: 'offer', email: 'ben@acme.example' })
    const twice = await Promise.all([ask(ben, { action: 'accept-ownership' }), ask(ben, { action: 'accept-ownership' }), ask(cat, { action: 'withdraw' })])
    expect(twice.filter((one) => one.status === 200)).toHaveLength(1)
    expect(twice[1]!.status).toBe(409)
  })

  it('does not let a publish that the earlier owner began land after it', async () => {
    const { records, publish, ask } = await world()
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      await ask(ben, { action: 'accept-ownership' })
      return land(...args)
    })
    expect((await publish(ana, 'Late', 1)).status).toBe(409)
    expect(await records.get(LINK)).toMatchObject({ title: 'Checkout', ownerUid: 'ben' })
  })

  it('does not let the earlier owner stop the link or change its channels after it', async () => {
    const hook = { url: 'https://hooks.slack.com/services/a/bcde' }
    for (const [write, method, path, body] of [['deleteTeam', 'DELETE', '', undefined], ['putHook', 'PUT', '/hooks', hook], ['deleteHook', 'DELETE', '/hooks/1', undefined]] as const) {
      const { records, call, ask } = await world()
      expect((await call(ana, 'PUT', '/hooks', hook)).status).toBe(201)
      await ask(ana, { action: 'offer', email: 'ben@acme.example' })
      const land = records[write].bind(records) as (...args: unknown[]) => Promise<'ok'>
      vi.spyOn(records, write).mockImplementationOnce(async (...args: unknown[]) => {
        await ask(ben, { action: 'accept-ownership' })
        return land(...args)
      })
      expect(await call(ana, method, path, body), write).toEqual({ status: 403, body: { error: 'word' } })
      const link = (await records.get(LINK))!
      expect(link.ownerUid).toBe('ben')
      expect((await records.hooks(LINK, link)).map((one) => one.n)).toEqual([1])
    }
  })

  it('does not tell the earlier owner that a link was unlisted when it was not', async () => {
    const { records, call, ask } = await world()
    await call(ana, 'PUT', '/listing')
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    const leave = records.unlist.bind(records)
    vi.spyOn(records, 'unlist').mockImplementationOnce(async (...args) => {
      await ask(ben, { action: 'accept-ownership' })
      return leave(...args)
    })
    expect((await call(ana, 'DELETE', '/listing')).status).toBe(403)
    expect((await records.get(LINK))?.listedDomain).toBe('acme.example')
    expect((await call(ben, 'DELETE', '/listing')).status).toBe(204)
    expect((await call(ben, 'DELETE', '/listing')).status).toBe(204)
    expect((await records.get(LINK))?.listedDomain).toBeUndefined()
  })

  it('can be done by an operator for an owner who has left', async () => {
    const { records, publish, access, ask, appoint } = await world()
    await appoint(ben)
    await ask(ana, { action: 'offer', email: 'cat@acme.example' })
    const link = (await records.get(LINK))!
    await records.changeAccess(LINK, link, (now) => moveByOperator(now, 'ana', { uid: 'ben', email: 'Ben@acme.example' }, NOW))
    expect(await access(ben)).toMatchObject({ part: 'owner', owned: { publishers: [], changes: [{ by: 'operator', kind: 'took-over', who: 'ben@acme.example' }, {}, {}, {}] } })
    expect((await ask(cat, { action: 'accept-ownership' })).status).toBe(409)
    expect((await publish(ana, 'Back', 1)).status).toBe(403)
    expect(await records.changeAccess(LINK, link, (now) => moveByOperator(now, 'ben', { uid: 'ben', email: '' }, NOW))).toEqual({ ok: false, reason: 'nothing-open' })
  })

  it('is not done by an operator when a colleague took the link over since the operator looked', async () => {
    const { records, ask } = await world()
    await ask(ana, { action: 'offer', email: 'cat@acme.example' })
    const shown = (await records.get(LINK))!
    await ask(cat, { action: 'accept-ownership' })
    expect(await records.changeAccess(LINK, shown, (now) => moveByOperator(now, shown.ownerUid, { uid: 'ben', email: 'ben@acme.example' }, NOW))).toEqual({ ok: false, reason: 'not-allowed' })
    const kept = (await records.get(LINK))!
    expect(kept.ownerUid).toBe('cat')
    const code = moveCode(shown, 'ben')
    expect([moveCode(kept, 'ben'), moveCode(shown, 'eve'), moveCode({ ...shown, createdAt: new Date(NOW + 1) }, 'ben')]).not.toContain(code)
  })

  it('can be withdrawn or declined', async () => {
    const { ask, access } = await world()
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    expect((await ask(ana, { action: 'withdraw' })).body.owned).not.toHaveProperty('offeredTo')
    expect((await ask(ben, { action: 'accept-ownership' })).status).toBe(409)
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    expect((await ask(ben, { action: 'decline-ownership' })).body).toEqual({ part: 'reader', audience: 'workspace', revision: expect.any(String) })
    expect((await access(ana)).owned.changes[0]).toEqual({ at: new Date(NOW).toISOString(), by: 'ben@acme.example', kind: 'refused-offer' })
  })
})

describe('who can ask about access', () => {
  it('tells someone from outside nothing, not even that the link exists', async () => {
    const { call, ask, publish } = await world()
    await ask(ana, { action: 'invite', email: eve.email! })
    await ask(ana, { action: 'offer', email: eve.email! })
    const none = { status: 404, body: { error: 'none' } }
    expect(await call(eve, 'GET', '/access')).toEqual(none)
    expect(await ask(eve, { action: 'accept-invitation' })).toEqual(none)
    expect(await ask(eve, { action: 'accept-ownership' })).toEqual(none)
    expect(await call(null, 'GET', '/access')).toEqual(none)
    expect((await publish(eve, 'Taken', 1)).status).toBe(403)
    expect((await call(personal, 'GET', '/access')).status).toBe(403)
    expect((await call({ ...ana, authTime: 0 }, 'GET', '/access')).status).toBe(401)
    expect((await call({ ...ben, signInProvider: 'password' }, 'GET', '/access')).status).toBe(401)
  })

  it('refuses what is not a change it knows, more than 100 publishers, and too many requests', async () => {
    const { call, ask } = await world()
    for (const asked of [{}, [], { action: 'own' }, { action: 'invite' }, { action: 'invite', email: 4 }, { action: 'invite', email: 'ben' }, { action: 'invite', email: 'a@b c' }, { action: 'invite', email: ana.email }, { action: 'offer', email: ana.email }, { action: 'invite', email: `${'a'.repeat(2_000)}@acme.example` }]) {
      expect((await call(ana, 'POST', '/access', asked)).status, JSON.stringify(asked).slice(0, 60)).toBe(400)
    }
    for (let n = 0; n < 100; n += 1) expect((await ask(ana, { action: 'invite', email: `p${n}@acme.example` })).status).toBe(200)
    expect(await ask(ana, { action: 'invite', email: 'one-more@acme.example' })).toEqual({ status: 400, body: { error: 'full' } })
    const limit = vi.fn().mockResolvedValue({ success: false })
    expect((await call(ana, 'POST', '/access', { action: 'withdraw' }, {}, { UPLOADS: { limit } })).status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'access:ana' })
  })

  it('leaves alone a link made again under the same id, and one that has expired', async () => {
    const { records, call, publish, ask, wait } = await world()
    const change = records.changeAccess.bind(records)
    vi.spyOn(records, 'changeAccess').mockImplementationOnce(async (...args) => {
      await call(ana, 'DELETE')
      wait(1 / DAY)
      await publish(cat, 'Cat’s')
      return change(...args)
    })
    expect((await ask(ana, { action: 'offer', email: 'ben@acme.example' })).status).toBe(404)
    expect(await records.get(LINK)).toMatchObject({ ownerUid: 'cat' })
    expect((await records.get(LINK))?.access).toEqual({ audience: 'workspace', readers: [], publishers: [], changes: [], revision: expect.any(String) })
    wait(31)
    expect((await ask(cat, { action: 'invite', email: 'ben@acme.example' })).status).toBe(404)
  })

  it('takes no account whose address is not verified', async () => {
    const { ask, access, publish } = await world()
    await ask(ana, { action: 'invite', email: 'ben@acme.example' })
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    for (const emailVerified of [false, undefined]) {
      const unverified = { ...ben, emailVerified }
      expect(await access(unverified)).toEqual({ part: 'reader', audience: 'workspace' })
      expect((await ask(unverified, { action: 'accept-ownership' })).status).toBe(400)
      expect((await ask(unverified, { action: 'accept-invitation' })).status).toBe(400)
      expect((await publish(unverified, 'Taken', 1)).status).toBe(403)
    }
  })

  it('gives nothing for stored access that is not whole', async () => {
    const { db, access, ask, publish } = await world()
    const doc = db.collection('shares').doc(LINK)
    const data = (await doc.get()).data!()!
    const named = { email: 'cat@acme.example', by: 'ana@acme.example', since: new Date(NOW).toISOString() }
    for (const stored of ['{}', 'null', '[]', 'not JSON', '{"publishers":{},"changes":{}}', '{"publishers":[{"uid":"cat"}]}']) {
      await doc.set({ ...data, access: stored })
      expect((await publish(cat, 'Taken', 1)).status, stored).toBe(403)
      expect(await access(cat), stored).toEqual({ error: 'restricted' })
      expect((await ask(cat, { action: 'accept-ownership' })).status, stored).toBe(403)
      expect(await access(ana), stored).toEqual({ error: 'restricted' })
    }

    // The legacy format is readable, but incomplete invitations cannot grant access.
    const stored = { publishers: [null, { ...named, uid: '' }, { ...named, uid: 'cat', since: 'soon' }], offer: { ...named, email: 4 }, changes: [null, {}] }
    await doc.set({ ...data, access: JSON.stringify(stored) })
    expect((await publish(cat, 'Taken', 1)).status).toBe(403)
    expect(await access(cat)).toEqual({ part: 'reader', audience: 'workspace' })
    expect((await ask(cat, { action: 'accept-ownership' })).status).toBe(409)
    expect((await access(ana)).owned).toEqual({ publishers: [], changes: [], audience: 'workspace', readers: [] })
  })

  it('keeps the last 150 changes', async () => {
    const { ask, access } = await world()
    for (let n = 0; n < 80; n += 1) {
      await ask(ana, { action: 'offer', email: `p${n}@acme.example` })
      await ask(ana, { action: 'withdraw' })
    }
    expect((await access(ana)).owned.changes).toHaveLength(150)
  })
})

describe('a link made again under the id of a stopped one', () => {
  it('has nothing of the earlier link, whenever that was written', async () => {
    const { db, records, call, publish, wait } = await world()
    await call(ben, 'PUT', '/watch')
    await call(ana, 'PUT', '/hooks', { url: 'https://hooks.slack.com/services/a/bcde' })
    await publish(ana, 'Private to Acme', 1)
    const earlier = (await records.get(LINK))!
    // What a delete that did not finish would leave behind.
    const under = ['versions', 'watchers', 'hooks'].map((name) => db.collection(`shares/${LINK}/${name}`))
    const left = await Promise.all(under.map(async (one) => (await one.get()).docs.map(({ id, data }) => ({ id, data: data() }))))
    expect(left.map((docs) => docs.length)).toEqual([2, 2, 1])
    await call(ana, 'DELETE')
    expect(await Promise.all(under.map(async (one) => (await one.get()).docs.length))).toEqual([0, 0, 0])

    wait(1 / DAY)
    for (const isMarked of [true, false]) {
      for (const [at, docs] of left.entries()) for (const { id, data: { linkMadeAt, ...data } } of docs) await under[at]!.doc(id).set(isMarked ? { ...data, linkMadeAt } : data)
      expect((await publish(eve, 'Other', undefined)).status).toBe(201)
      expect((await call(eve, 'GET', '/versions')).body.versions.map((one: { n: number }) => one.n)).toEqual([1])
      expect((await call(eve, 'GET', '/versions/2')).status).toBe(404)
      expect((await call(eve, 'GET', '/hooks')).body).toEqual({ hooks: [] })
      expect(await watchingList(records, ben, NOW)).toEqual([])
      expect(await watchingList(records, eve, NOW)).toHaveLength(1)
      await call(eve, 'DELETE')
      wait(1 / DAY)
    }

    await publish(eve, 'Other', undefined)
    const channel = { n: 1, url: 'https://hooks.slack.com/services/a/bcde', failures: 0, disabled: false, createdAt: new Date(NOW), expiresAt: earlier.expiresAt }
    expect(await records.putHook(LINK, earlier, channel)).toBe('gone')
    expect(await records.deleteTeam(LINK, earlier)).toBe('gone')
    await records.watch(LINK, earlier, { uid: 'ben', since: new Date(NOW), lastSeenVersion: 1, expiresAt: earlier.expiresAt })
    expect(await watchingList(records, ben, NOW)).toEqual([])
  })

  it('keeps its channel on when a notice of the earlier one goes unanswered', async () => {
    const { records, call, publish, wait } = await world()
    const url = 'https://hooks.slack.com/services/a/bcde'
    await call(ana, 'PUT', '/hooks', { url })
    const [channel] = await records.hooks(LINK, (await records.get(LINK))!)
    await records.putHook(LINK, (await records.get(LINK))!, { ...channel!, failures: 2 })
    const post = vi.fn(async () => {
      await call(ana, 'DELETE')
      wait(1 / DAY)
      await publish(eve, 'Other')
      await call(eve, 'PUT', '/hooks', { url })
      return false
    })
    const counted = vi.spyOn(records, 'adjustIfKept')
    await call(ana, 'PUT', '', { title: 'Checkout', days: 30, diagram: { version: 1, nodes: [] } }, { [VERSION_HEADER]: '1' }, { NOTIFY: { post } })
    await vi.waitFor(() => expect(counted).toHaveBeenCalledOnce())
    await counted.mock.results[0]!.value
    expect(await records.hooks(LINK, (await records.get(LINK))!)).toMatchObject([{ failures: 0, disabled: false }])
  })

  it('keeps its own history when the earlier one is still being cleared', async () => {
    const { db, records, call, publish, wait } = await world()
    const versions = db.collection(`shares/${LINK}/versions`)
    const run = db.runTransaction.bind(db)
    let runs = 0
    vi.spyOn(db, 'runTransaction').mockImplementation(async (change) => {
      runs += 1
      // The first run removes the link, and the second would clear its first version.
      if (runs === 2) {
        wait(1 / DAY)
        expect((await publish(eve, 'Other', undefined)).status).toBe(201)
      }
      return run(change)
    })
    expect((await call(ana, 'DELETE')).status).toBe(204)
    expect(await records.versions(LINK, (await records.get(LINK))!)).toHaveLength(1)
    expect((await versions.get()).docs).toHaveLength(1)
  })
})

describe('a change on the access a person was shown', () => {
  it('refuses an ownership offer prepared for a Workspace link replaced under the same ID', async () => {
    const { askOn, call, publish, revision, access } = await world()
    const earlier = await revision(ana)
    expect((await call(ana, 'DELETE')).status).toBe(204)
    expect((await publish(ana, 'Replacement')).status).toBe(201)
    const replacement = await revision(ana)
    expect(await askOn(ana, earlier, { action: 'offer', email: ben.email! })).toEqual({ status: 409, body: { error: 'changed' } })
    expect((await access(ana)).owned.offeredTo).toBeUndefined()
    expect(replacement).not.toBe(earlier)
    expect((await askOn(ana, replacement, { action: 'offer', email: ben.email! })).status).toBe(200)
  })

  it('is refused once anything about the access has changed, whoever changed it', async () => {
    const { ask, askOn, access, revision, appoint } = await world()
    const shown = await revision(ana)
    expect(await revision(ana)).toBe(shown)
    await appoint(ben)
    expect(await askOn(ana, shown, { action: 'set-audience', audience: 'named' })).toEqual({ status: 409, body: { error: 'changed' } })
    expect((await access(ana)).owned.audience).toBe('workspace')
    const answered = await askOn(ana, await revision(ana), { action: 'set-audience', audience: 'named' })
    expect(answered.status).toBe(200)
    expect(answered.body.revision).toBe(await revision(ana))
    // A page from before revisions moves it on too.
    await ask(ana, { action: 'set-audience', audience: 'workspace' })
    expect((await askOn(ana, answered.body.revision, { action: 'withdraw' })).status).toBe(409)
  })

  it('refuses one without a revision, or in a form it cannot read', async () => {
    const { askOn, call } = await world()
    expect((await askOn(ana, undefined, { action: 'invite', email: ben.email! })).status).toBe(400)
    for (const change of [null, 1, {}, { action: 'invite' }, { action: 'everything' }]) {
      expect((await call(ana, 'POST', '/access', { change, revision: 'x' })).status, JSON.stringify(change)).toBe(400)
    }
  })

  it('can no longer be made once the access is settled, which changes nothing else', async () => {
    const { askOn, access, revision, call } = await world()
    await askOn(ana, await revision(ana), { action: 'set-audience', audience: 'named' })
    const late = await revision(ana)
    const before = await access(ana)
    const settled = await call(ana, 'POST', '/access', { change: { action: 'settle' } })
    expect(settled.status).toBe(200)
    expect(settled.body.revision).not.toBe(late)
    expect(await access(ana)).toEqual(before)
    expect((await askOn(ana, late, { action: 'set-audience', audience: 'workspace' })).status).toBe(409)
    expect((await access(ana)).owned.audience).toBe('named')
  })

  it('lets only people with a part in the link settle it', async () => {
    const { ask, askOn, appoint } = await world()
    await appoint(ben)
    await ask(ana, { action: 'offer', email: cat.email! })
    for (const who of [ana, ben, cat]) expect((await askOn(who, undefined, { action: 'settle' })).status).toBe(200)
    expect((await askOn(person('dan'), undefined, { action: 'settle' })).status).toBe(403)
    await ask(ana, { action: 'set-audience', audience: 'named' })
    expect((await askOn(cat, undefined, { action: 'settle' })).body).toEqual({ error: 'restricted' })
  })

  it.each(['invite', 'offer'] as const)('names a reader together with an %s to someone who could not open the link, or does neither', async (action) => {
    const { ask, askOn, access, revision } = await world()
    await ask(ana, { action: 'set-audience', audience: 'named' })
    expect((await askOn(ana, await revision(ana), { action, email: 'eve@other.example' })).status).toBe(400)
    expect((await access(ana)).owned).toMatchObject({ readers: [], publishers: [] })
    const sent = await askOn(ana, await revision(ana), { action, email: ' Ben@acme.example' })
    expect(sent.body.owned.readers).toEqual([{ email: ben.email, bound: false, role: 'viewer' }])
    expect(sent.body.owned.changes.map((one: { kind: string }) => one.kind).slice(0, 2)).toEqual([action === 'invite' ? 'invited' : 'offered', 'named-reader'])
    expect(await access(ben)).toMatchObject(action === 'invite' ? { part: 'invited' } : { offeredBy: ana.email })
    for (let n = 0; n < 99; n += 1) await ask(ana, { action: 'add-reader', email: `p${n}@acme.example` })
    expect(await askOn(ana, await revision(ana), { action, email: cat.email! })).toEqual({ status: 400, body: { error: 'readers-full' } })
    expect(JSON.stringify((await access(ana)).owned)).not.toContain(cat.email)
  })
})

describe('a first publish whose answer was lost', () => {
  const cancel = (call: Awaited<ReturnType<typeof world>>['call'], who: Who | null, id: string) => call(who, 'POST', '/cancel', undefined, {}, undefined, id)

  it('makes no link when it arrives after it was cancelled', async () => {
    const { call, records } = await world()
    const id = 'otherlink0000000'
    const make = (who: Who) => call(who, 'PUT', '', { title: 'Late', days: 30, diagram: {} }, {}, undefined, id)
    expect(await cancel(call, ana, id)).toEqual({ status: 200, body: { made: false } })
    expect((await make(ana)).status).toBe(403)
    expect(await records.get(id)).toBeNull()
    // It holds for the person who cancelled, so nobody can keep an id from someone else.
    expect((await make(ben)).status).toBe(201)
  })

  it('keeps both cancellations when accounts give up the same proposed link ID', async () => {
    const { call, records } = await world()
    const id = 'otherlink0000000'
    for (const who of [ana, ben]) expect(await cancel(call, who, id)).toEqual({ status: 200, body: { made: false } })
    const make = (who: Who) => call(who, 'PUT', '', { title: 'Late', days: 30, diagram: {} }, {}, undefined, id)
    for (const who of [ana, ben]) expect(await make(who)).toEqual({ status: 403, body: { error: 'word' } })
    expect(await records.get(id)).toBeNull()
    expect((await make(cat)).status).toBe(201)
  })

  it('cancels a first publish while somebody else holds its proposed ID', async () => {
    const { call, records } = await world()
    expect(await cancel(call, ben, LINK)).toEqual({ status: 200, body: { made: false } })
    expect(await records.get(LINK)).toMatchObject({ ownerUid: ana.uid })
    expect((await call(ana, 'DELETE', '')).status).toBe(204)
    const make = (who: Who) => call(who, 'PUT', '', { title: 'Late', days: 30, diagram: {} })
    expect(await make(ben)).toEqual({ status: 403, body: { error: 'word' } })
    expect(await records.get(LINK)).toBeNull()
    expect((await make(cat)).status).toBe(201)
  })

  it('still honors a cancellation written before records were scoped to accounts', async () => {
    const { call, db } = await world()
    const id = 'otherlink0000000'
    await db.collection('cancelledPublishes').doc(id).set({ uid: ana.uid, expiresAt: new Date(NOW + DAY) })
    expect((await cancel(call, ben, id)).body).toEqual({ made: false })
    expect((await call(ana, 'PUT', '', { title: 'Late', days: 30, diagram: {} }, {}, undefined, id)).status).toBe(403)
  })

  it('says when it did make a link, leaves the link alone, and tells nobody about another person’s', async () => {
    const { call, records } = await world()
    expect((await cancel(call, ana, LINK)).body).toEqual({ made: true })
    expect((await cancel(call, ben, LINK)).body).toEqual({ made: false })
    expect(await records.get(LINK)).not.toBeNull()
    expect((await cancel(call, null, LINK)).status).toBe(404)
    expect((await cancel(call, personal, LINK)).status).toBe(403)
    expect((await cancel(call, { ...ana, authTime: 0 }, LINK)).status).toBe(401)
  })
})
