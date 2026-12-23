import { describe, expect, it, vi } from 'vitest'
import type { AccessRequest } from '../../../src/io/linkAccess.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { moveByOperator } from '../accessRules.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import type { Who } from '../http.ts'
import { answer } from '../service.ts'
import type { Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'

const NOW = Date.UTC(2026, 11, 20)
const DAY = 86_400_000
const LINK = 'abcdefghijklmnop'
const person = (uid: string, hd: string | undefined = 'acme.example'): Who => ({ uid, hd, authTime: NOW / 1000, signInProvider: 'google.com', email: `${uid}@${hd ?? 'mail.example'}` })
const [ana, ben, cat] = [person('ana'), person('ben'), person('cat')]
const eve = person('eve', 'other.example')
const personal: Who = { ...person('pat'), hd: undefined }

/** The service over one fake database, with a link that Ana made. */
async function world() {
  let at = NOW
  const records = shareRecords(aFakeDb(), () => new Date(at))
  const call = async (who: Who | null, method: string, path = '', body?: unknown, headers: Record<string, string> = {}, more: Partial<Env> = {}) => {
    const fresh = who && who.authTime !== 0 ? { ...who, authTime: at / 1000 } : who
    const env: Env = { SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} }, RECORDS: records, verifyFirebase: async () => fresh, clientAddress: () => '192.0.2.1', ...more }
    const request = new Request(`https://share.example/s/${LINK}${path}`, {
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
  const access = async (who: Who) => (await call(who, 'GET', '/access')).body
  const ask = (who: Who, asked: AccessRequest) => call(who, 'POST', '/access', asked)
  /** Makes someone a publisher who has accepted. */
  const appoint = async (who: Who) => {
    await ask(ana, { action: 'invite', email: who.email! })
    await ask(who, { action: 'accept-invitation' })
  }
  await publish(ana, 'Checkout')
  return { records, call, publish, access, ask, appoint, wait: (days: number) => (at += days * DAY) }
}

describe('publishers of a team link', () => {
  it('may publish once they have accepted, and nothing else', async () => {
    const { records, call, publish, access, ask } = await world()
    expect((await publish(ben, 'By Ben', 1)).status).toBe(403)
    expect((await ask(ana, { action: 'invite', email: ' Ben@Acme.example ' })).body.owned.publishers).toEqual([{ email: 'ben@acme.example', accepted: false }])
    expect(await access(ben)).toEqual({ part: 'invited', invitedBy: 'ana@acme.example' })
    expect((await publish(ben, 'By Ben', 1)).status).toBe(403)

    expect((await ask(ben, { action: 'accept-invitation' })).body).toEqual({ part: 'publisher' })
    expect((await publish(ben, 'By Ben', 1, 365)).status).toBe(200)
    expect(await records.get(LINK)).toMatchObject({ title: 'By Ben', version: 2, ownerUid: 'ana', days: 30 })
    expect((await records.versions(LINK)).map((one) => one.publishedBy)).toEqual(['ana@acme.example', 'ben@acme.example'])

    expect((await publish(ben, 'Old', 1)).status).toBe(409)
    for (const [method, path] of [['DELETE', ''], ['PUT', '/listing'], ['DELETE', '/listing'], ['GET', '/listing'], ['GET', '/hooks'], ['PUT', '/hooks']] as const) {
      expect((await call(ben, method, path, path === '/hooks' && method === 'PUT' ? { url: 'https://hooks.slack.com/x' } : undefined)).status, `${method} ${path}`).toBe(403)
    }
    for (const asked of [{ action: 'invite', email: 'cat@acme.example' }, { action: 'remove', email: 'ben@acme.example' }, { action: 'offer', email: 'ben@acme.example' }, { action: 'withdraw' }] as const) {
      expect((await ask(ben, asked)).status, asked.action).toBe(403)
    }
    expect((await records.get(LINK))?.ownerUid).toBe('ana')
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
    expect(await access(ben)).toEqual({ part: 'reader' })
    expect((await ask(ben, { action: 'accept-invitation' })).status).toBe(409)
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
    expect((await ask(cat, { action: 'decline-invitation' })).body).toEqual({ part: 'reader' })
    await appoint(ben)
    expect((await ask(ben, { action: 'leave' })).body).toEqual({ part: 'reader' })
    expect((await ask(ana, { action: 'leave' })).status).toBe(403)
    expect((await access(ana)).owned.changes.map((one: { kind: string; by: string }) => `${one.by} ${one.kind}`)).toEqual([
      'ben@acme.example left', 'ben@acme.example accepted', 'ana@acme.example invited', 'cat@acme.example declined', 'ana@acme.example invited',
    ])
  })

  it('are tied to the account that accepted, not to the address', async () => {
    const { publish, ask, appoint, access } = await world()
    await appoint(ben)
    const later = { ...person('someone-new'), email: ben.email! }
    expect(await access(later)).toEqual({ part: 'reader' })
    expect((await publish(later, 'Mine now', 1)).status).toBe(403)
    expect((await ask(later, { action: 'accept-invitation' })).status).toBe(409)
  })

  it('must answer an invitation within thirty days', async () => {
    const { publish, ask, access, wait } = await world()
    await publish(ana, 'Checkout', 1, 365)
    await ask(ana, { action: 'invite', email: 'ben@acme.example' })
    await ask(ana, { action: 'offer', email: 'cat@acme.example' })
    wait(31)
    expect(await access(ben)).toEqual({ part: 'reader' })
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
    expect(await access(ben)).toEqual({ part: 'reader', offeredBy: 'ana@acme.example' })
    expect((await publish(ben, 'Early', 2)).status).toBe(403)
    expect((await ask(cat, { action: 'accept-ownership' })).status).toBe(409)

    const { ownerUid: _before, access: _was, ...kept } = (await records.get(LINK))!
    expect((await ask(ben, { action: 'accept-ownership' })).body).toMatchObject({ part: 'owner', owned: { publishers: [{ email: 'cat@acme.example', accepted: true }] } })
    const { ownerUid, access: _now, ...after } = (await records.get(LINK))!
    expect(ownerUid).toBe('ben')
    expect(after).toEqual(kept)
    expect((await records.watchers(LINK)).map((one) => one.uid).toSorted()).toEqual(['ana', 'ben'])
    expect(await records.versions(LINK)).toHaveLength(2)
    expect((await records.listedIn('acme.example')).map((one) => one.id)).toEqual([LINK])

    expect(await access(ana)).toEqual({ part: 'reader' })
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

  it('can be done by an operator for an owner who has left', async () => {
    const { records, publish, access, ask, appoint } = await world()
    await appoint(ben)
    await ask(ana, { action: 'offer', email: 'cat@acme.example' })
    const link = (await records.get(LINK))!
    await records.changeAccess(LINK, link, (now) => moveByOperator(now, { uid: 'ben', email: 'Ben@acme.example' }, NOW))
    expect(await access(ben)).toMatchObject({ part: 'owner', owned: { publishers: [], changes: [{ by: 'operator', kind: 'took-over', who: 'ben@acme.example' }, {}, {}, {}] } })
    expect((await ask(cat, { action: 'accept-ownership' })).status).toBe(409)
    expect((await publish(ana, 'Back', 1)).status).toBe(403)
    expect(await records.changeAccess(LINK, link, (now) => moveByOperator(now, { uid: 'ben', email: '' }, NOW))).toEqual({ ok: false, reason: 'nothing-open' })
  })

  it('can be withdrawn or declined', async () => {
    const { ask, access } = await world()
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    expect((await ask(ana, { action: 'withdraw' })).body.owned).not.toHaveProperty('offeredTo')
    expect((await ask(ben, { action: 'accept-ownership' })).status).toBe(409)
    await ask(ana, { action: 'offer', email: 'ben@acme.example' })
    expect((await ask(ben, { action: 'decline-ownership' })).body).toEqual({ part: 'reader' })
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

  it('refuses what is not a change it knows, more than twenty publishers, and too many requests', async () => {
    const { call, ask } = await world()
    for (const asked of [{}, [], { action: 'own' }, { action: 'invite' }, { action: 'invite', email: 4 }, { action: 'invite', email: 'ben' }, { action: 'invite', email: 'a@b c' }, { action: 'invite', email: ana.email }, { action: 'offer', email: ana.email }, { action: 'invite', email: `${'a'.repeat(2_000)}@acme.example` }]) {
      expect((await call(ana, 'POST', '/access', asked)).status, JSON.stringify(asked).slice(0, 60)).toBe(400)
    }
    for (let n = 0; n < 20; n += 1) expect((await ask(ana, { action: 'invite', email: `p${n}@acme.example` })).status).toBe(200)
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
    expect((await records.get(LINK))?.access).toBeUndefined()
    wait(31)
    expect((await ask(cat, { action: 'invite', email: 'ben@acme.example' })).status).toBe(404)
  })

  it('keeps the last fifty changes', async () => {
    const { ask, access } = await world()
    for (let n = 0; n < 30; n += 1) {
      await ask(ana, { action: 'offer', email: `p${n}@acme.example` })
      await ask(ana, { action: 'withdraw' })
    }
    expect((await access(ana)).owned.changes).toHaveLength(50)
  })
})
