import { describe, expect, it, vi } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import type { Who } from '../http.ts'
import { answer } from '../service.ts'
import type { Env } from '../service.ts'
import type { ShareDoc, ShareProjection } from '../shareDb.ts'
import { shareRecords } from '../shareRecords.ts'

const NOW = Date.UTC(2026, 11, 20)
const DAY = 86_400_000
const person = (uid: string, hd?: string): Who => ({ uid, hd, authTime: NOW / 1000, signInProvider: 'google.com', email: `${uid}@${hd ?? 'mail.example'}`, emailVerified: true })
const ana = person('ana', 'acme.example')
const ben = person('ben', 'acme.example')
const eve = person('eve', 'other.example')

const idOf = (n: number) => `link${String(n).padStart(12, '0')}`
/** The system every test asks about. */
const TARGET = 0
const NOTHING = { status: 404, body: { error: 'none' } }

/** The service over one fake database, with recording on unless `isOn` is set to false. */
function world(db = aFakeDb()) {
  let at = NOW
  const state = { isOn: true }
  const records = shareRecords(db, () => new Date(at))
  const call = async (who: Who | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}, more: Partial<Env> = {}) => {
    const env: Env = { SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} }, RECORDS: records, verifyFirebase: async () => who && { ...who, authTime: at / 1000 }, clientAddress: () => '192.0.2.1', DEPENDANTS: state.isOn, ...more }
    const request = new Request(`https://share.example${path}`, {
      method,
      headers: { ...(who ? { Authorization: 'Bearer token' } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const response = await answer(request, env, () => at)
    const text = await response.text()
    return { status: response.status, body: text === '' ? null : JSON.parse(text) }
  }
  /** Publishes a system whose blocks point at the systems named. `version` is the one it stands on. */
  const publish = (who: Who, n: number, pointsAt: number[] = [], version?: number) => {
    const diagram = {
      version: 2, about: { owner: `Team ${n}` }, overview: { purpose: 'private words' },
      nodes: pointsAt.map((to) => ({ id: `b${to}`, name: 'private words', type: 'service' })),
      linkedSystems: pointsAt.map((to) => ({ block: `b${to}`, link: idOf(to) })),
    }
    return call(who, 'PUT', `/s/${idOf(n)}`, { title: `System ${n}`, days: 30, diagram }, version === undefined ? {} : { [VERSION_HEADER]: String(version) })
  }
  const list = (who: Who, n: number) => call(who, 'PUT', `/s/${idOf(n)}/listing`)
  const unlist = (who: Who, n: number) => call(who, 'DELETE', `/s/${idOf(n)}/listing`)
  const stop = (who: Who, n: number) => call(who, 'DELETE', `/s/${idOf(n)}`)
  const add = async (who: Who, n: number, pointsAt: number[] = []) => {
    expect((await publish(who, n, pointsAt)).status).toBe(201)
    expect((await list(who, n)).status).toBe(200)
  }
  const restrict = (who: Who, n: number) => call(who, 'POST', `/s/${idOf(n)}/access`, { action: 'set-audience', audience: 'named' })
  const ask = (who: Who | null, n = TARGET, more: Partial<Env> = {}) => call(who, 'GET', `/s/${idOf(n)}/dependants`, undefined, {}, more)
  const titles = async (who: Who, n = TARGET) => (await ask(who, n)).body.systems.map((row: { title: string }) => row.title)
  const kept = async (n: number) => (await db.collection('shares').doc(idOf(n)).get()).data?.() ?? {}
  return { db, records, state, call, publish, list, unlist, stop, add, restrict, ask, titles, kept, wait: (days: number) => (at += days * DAY) }
}

describe('who depends on a system', () => {
  it('names each system that points at it, by title, and nothing else of it', async () => {
    const { add, ask, publish } = world()
    await add(ana, TARGET)
    await add(ana, 2, [TARGET])
    await add(ben, 1, [TARGET, 2])
    await add(ana, 3, [2])
    await publish(ben, 1, [TARGET], 1)
    const answered = await ask(ben)
    expect(answered).toEqual({ status: 200, body: { systems: [
      { id: idOf(1), title: 'System 1', team: 'Team 1', version: 2, publishedAt: new Date(NOW).toISOString() },
      { id: idOf(2), title: 'System 2', team: 'Team 2', version: 1, publishedAt: new Date(NOW).toISOString() },
    ] } })
    // System 3 reaches it only through system 2, so it is not a direct neighbour.
    expect(JSON.stringify(answered.body)).not.toMatch(/private|@|System 3/)
  })

  it('leaves out a system that points at itself', async () => {
    const { add, titles } = world()
    await add(ana, TARGET, [TARGET])
    expect(await titles(ben)).toEqual([])
  })

  it('follows each publish of the system that points', async () => {
    const { add, publish, titles } = world()
    await add(ana, TARGET)
    await add(ana, 9)
    await add(ana, 1, [TARGET])
    await publish(ana, 1, [9], 1)
    expect([await titles(ben), await titles(ben, 9)]).toEqual([[], ['System 1']])
    await publish(ana, 1, [TARGET], 2)
    expect([await titles(ben), await titles(ben, 9)]).toEqual([['System 1'], []])
    await publish(ana, 1, [], 3)
    expect([await titles(ben), await titles(ben, 9)]).toEqual([[], []])
  })
})

describe('access at both ends', () => {
  it('answers for a system the caller cannot open as for one that does not exist', async () => {
    const { add, restrict, ask, stop, wait } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    expect(await ask(eve)).toEqual(NOTHING)
    expect(await ask(null)).toEqual(NOTHING)
    expect((await restrict(ana, TARGET)).status).toBe(200)
    expect(await ask(ben)).toEqual(NOTHING)
    expect((await ask(ana)).body.systems).toHaveLength(1)
    await add(ana, 2)
    await stop(ana, 2)
    expect(await ask(ana, 2)).toEqual(NOTHING)
    expect(await ask(ana, 77)).toEqual(NOTHING)
    wait(31)
    expect(await ask(ana)).toEqual(NOTHING)
  })

  it.each([
    ['a personal account', person('pat'), 403],
    ['an old sign-in', null, 401],
  ] as const)('refuses %s the same whether or not the system exists', async (_who, who, status) => {
    const { add, ask } = world()
    await add(ana, TARGET)
    const more = who === null ? { verifyFirebase: async () => ({ ...ben, authTime: NOW / 1000 - 8 * 86_400 }) } : {}
    const answered = await ask(who ?? ben, TARGET, more)
    expect(answered.status).toBe(status)
    expect(await ask(who ?? ben, 77, more)).toEqual(answered)
  })

  it('gives no sign of a system that points here and is closed to the caller', async () => {
    const { add, restrict, ask, titles } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    const before = await ask(ben)
    await add(ana, 2, [TARGET])
    await restrict(ana, 2)
    expect(await ask(ben)).toEqual(before)
    expect(await titles(ana)).toEqual(['System 1', 'System 2'])
  })

  it('shows a restricted system to a reader it names, and stops when they are taken away', async () => {
    const { call, add, restrict, titles } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    await restrict(ana, 1)
    const change = (action: string) => call(ana, 'POST', `/s/${idOf(1)}/access`, { action, email: ben.email })
    expect((await change('add-reader')).status).toBe(200)
    expect(await titles(ben)).toEqual(['System 1'])
    expect((await change('remove-reader')).status).toBe(200)
    expect(await titles(ben)).toEqual([])
  })

  it('never reads or shows what another Workspace published', async () => {
    const { add, titles, records } = world()
    await add(ana, TARGET)
    await add(eve, 1, [TARGET])
    expect(await titles(ben)).toEqual([])
    expect(await records.dependantsOf(idOf(TARGET), 'acme.example')).toEqual([])
  })

  it('counts every question before it looks at the system', async () => {
    const { add, ask } = world()
    await add(ana, TARGET)
    const limit = vi.fn().mockResolvedValue({ success: false })
    const answered = await ask(ben, TARGET, { UPLOADS: { limit } })
    expect(answered).toEqual({ status: 429, body: { error: 'often' } })
    expect(await ask(ben, 77, { UPLOADS: { limit } })).toEqual(answered)
    expect(limit).toHaveBeenCalledWith({ key: 'directory:ben' })
  })
})

describe('a link that ends', () => {
  it('goes when the system that points is stopped, unlisted or expires', async () => {
    const { add, stop, unlist, titles, kept, wait, list, publish } = world()
    await add(ana, 1, [TARGET])
    wait(5)
    await add(ana, TARGET)
    for (const n of [2, 3, 4]) await add(ana, n, [TARGET])
    await stop(ana, 2)
    await unlist(ana, 3)
    expect(Object.keys(await kept(3)).filter((field) => /depends|directory|listed/.test(field))).toEqual([])
    expect(await titles(ben)).toEqual(['System 4'])
    // Listed again, it is recorded from the version it has.
    await list(ana, 3)
    expect(await titles(ben)).toEqual(['System 3', 'System 4'])
    wait(26)
    // Expired, published again and so unlisted: it points here, and is in no directory.
    await publish(ana, 1, [TARGET], 1)
    expect(await titles(ben)).toEqual(['System 3', 'System 4'])
    expect(await kept(1)).not.toHaveProperty('dependsOn')
  })

  it('goes when the system that points is made again under its id', async () => {
    const { add, stop, publish, titles, wait } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    await stop(ana, 1)
    wait(1)
    await publish(ben, 1, [TARGET])
    expect(await titles(ben)).toEqual([])
  })

  it('does not count for another system made later under the same id', async () => {
    const { add, stop, publish, unlist, list, titles, wait } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    await stop(ana, TARGET)
    wait(1)
    await add(ben, TARGET)
    expect(await titles(ben)).toEqual([])
    // Listing again publishes nothing, so it still points at the earlier one.
    await unlist(ana, 1)
    await list(ana, 1)
    expect(await titles(ben)).toEqual([])
    await publish(ana, 1, [TARGET], 1)
    expect(await titles(ben)).toEqual(['System 1'])
  })

  it('has no dependants while the system asked about is out of the directory', async () => {
    const { add, unlist, list, ask, titles } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    await unlist(ana, TARGET)
    expect(await ask(ben)).toEqual({ status: 200, body: { systems: [] } })
    await list(ana, TARGET)
    expect(await titles(ben)).toEqual(['System 1'])
  })

  it('never hides a live one, however many ended before it', async () => {
    const db = aFakeDb()
    const { add, titles, wait } = world(db)
    const asked: [string, string, unknown][] = []
    const collection = db.collection.bind(db)
    db.collection = (name) => {
      const base = collection(name)
      if (name !== 'shares') return base
      const select = base.select.bind(base)
      return {
        ...base,
        select: (...fields: string[]) => {
          const wrap = (query: ShareProjection): ShareProjection => ({
            get: () => query.get(),
            where: (field, op, value) => {
              if (field === 'expiresAt') asked.push([field, op, value])
              return wrap(query.where(field, op, value))
            },
          })
          return wrap(select(...fields))
        },
      }
    }
    for (let n = 1; n <= 200; n += 1) await add(ana, n, [TARGET])
    wait(31)
    await add(ana, TARGET)
    // The system asked about takes one of the 200 places in the directory.
    for (let n = 301; n < 500; n += 1) await add(ana, n, [TARGET])
    expect(await titles(ben)).toHaveLength(199)
    // The expired ones are left out by the query itself, not fetched and dropped afterwards.
    expect(asked).toEqual([['expiresAt', '>', new Date(NOW + 31 * DAY)]])
  })
})

describe('publishes that meet or fail', () => {
  it('keeps what the winner of two publishes points at', async () => {
    const { add, publish, titles, kept } = world()
    await add(ana, TARGET)
    await add(ana, 9)
    await add(ana, 1)
    const answers = await Promise.all([publish(ana, 1, [TARGET], 1), publish(ana, 1, [9], 1)])
    expect(answers.map((one) => one.status).toSorted()).toEqual([200, 409])
    const winner = answers[0]!.status === 200 ? TARGET : 9
    expect((await kept(1)).dependsOn).toEqual([`acme.example/${idOf(winner)}`])
    expect(await titles(ben, winner)).toEqual(['System 1'])
    expect(await titles(ben, winner === 9 ? TARGET : 9)).toEqual([])
  })

  it('leaves the rows alone when a publish is refused', async () => {
    const { add, publish, kept } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    const before = await kept(1)
    expect((await publish(ana, 1, [9], 7)).status).toBe(409)
    expect((await publish(ben, 1, [9], 1)).status).toBe(403)
    expect(await kept(1)).toBe(before)
  })

  it('leaves the rows with the version that is published when a write fails half way', async () => {
    const { db, add, publish, kept, titles } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    const before = await kept(1)
    const run = db.runTransaction.bind(db)
    const setBeforeFailure: ShareDoc[] = []
    vi.spyOn(db, 'runTransaction').mockImplementationOnce((fn) => run((tx) => {
      const set = tx.set.bind(tx)
      // The directory and the link go through, and the version doc after them does not.
      vi.spyOn(tx, 'set').mockImplementation(async (doc, data) => {
        if (setBeforeFailure.length === 2) throw new Error('unavailable')
        setBeforeFailure.push(doc)
        return set(doc, data)
      })
      return fn(tx)
    }))
    await expect(publish(ana, 1, [9], 1)).rejects.toThrow('unavailable')
    expect(setBeforeFailure).toHaveLength(2)
    expect(await kept(1)).toBe(before)
    expect(await titles(ben)).toEqual(['System 1'])
  })
})

describe('with the switch off', () => {
  it('writes nothing and answers as for a path that is not there, before any read', async () => {
    const { state, records, add, publish, ask, call, kept } = world()
    state.isOn = false
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    await publish(ana, 1, [TARGET], 1)
    expect(Object.keys(await kept(1)).filter((field) => field.startsWith('depends'))).toEqual([])
    const get = vi.spyOn(records, 'get')
    const missing = await call(ben, 'GET', `/s/${idOf(TARGET)}/nothing-here`)
    expect(await ask(ben)).toEqual(missing)
    expect(await ask(null)).toEqual(missing)
    expect(missing).toEqual({ status: 404, body: { error: 'unknown' } })
    expect(get).not.toHaveBeenCalled()
  })

  it('drops what was recorded at the next publish, so nothing old is there when it is turned on again', async () => {
    const { state, add, publish, titles } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    state.isOn = false
    await publish(ana, 1, [9], 1)
    state.isOn = true
    expect(await titles(ben)).toEqual([])
    await publish(ana, 1, [TARGET], 2)
    expect(await titles(ben)).toEqual(['System 1'])
  })

  it('leaves out a link an earlier service version unlisted, which keeps the fields it does not know', async () => {
    const { db, add, kept, titles } = world()
    await add(ana, TARGET)
    await add(ana, 1, [TARGET])
    const { listedDomain: _domain, directoryEntry: _entry, ...left } = await kept(1)
    await db.collection('shares').doc(idOf(1)).set(left)
    expect(await titles(ben)).toEqual([])
  })
})
