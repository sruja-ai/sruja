import { describe, expect, it, vi } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import type { Who } from '../http.ts'
import { answer } from '../service.ts'
import type { Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { DIRECTORY_LIMIT } from './directory.ts'

const NOW = Date.UTC(2026, 11, 20)
const DAY = 86_400_000
const person = (uid: string, hd?: string): Who => ({ uid, hd, authTime: NOW / 1000, signInProvider: 'google.com', email: `${uid}@${hd ?? 'mail.example'}` })
const ana = person('ana', 'acme.example')
const ben = person('ben', 'acme.example')
const eve = person('eve', 'other.example')
const personal = person('pat')

const idOf = (n: number) => `link${String(n).padStart(12, '0')}`
const diagram = (...names: string[]) => ({
  version: 2,
  diagrams: [{ id: 'top', name: 'Top', model: { overview: { purpose: 'Takes payments' }, about: { owner: 'Payments team' }, nodes: names.map((name, at) => ({ id: `b${at}`, name, type: 'service', notes: 'private words' })), comments: [{ text: 'private words' }] } }],
})

/** The service over one fake database, called as the person given. */
function world(db = aFakeDb()) {
  let at = NOW
  const records = shareRecords(db, () => new Date(at))
  const call = async (who: Who | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}, more: Partial<Env> = {}) => {
    const env: Env = { SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} }, RECORDS: records, verifyFirebase: async () => who, clientAddress: () => '192.0.2.1', ...more }
    const request = new Request(`https://share.example${path}`, {
      method,
      headers: { ...(who ? { Authorization: 'Bearer token' } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const response = await answer(request, env, () => at)
    const text = await response.text()
    return { status: response.status, body: text === '' ? null : JSON.parse(text) }
  }
  const publish = (who: Who, n: number, title: string, names: string[] = [], version?: number) =>
    call(who, 'PUT', `/s/${idOf(n)}`, { title, days: 30, diagram: diagram(...names) }, version === undefined ? {} : { [VERSION_HEADER]: String(version) })
  const list = (who: Who, n: number) => call(who, 'PUT', `/s/${idOf(n)}/listing`)
  const search = (who: Who | null, q = '', cursor?: string) => call(who, 'GET', `/directory?${new URLSearchParams({ q, ...(cursor === undefined ? {} : { cursor }) })}`)
  const titles = async (who: Who, q = '') => (await search(who, q)).body.systems.map((row: { title: string }) => row.title)
  return { records, call, publish, list, search, titles, wait: (days: number) => (at += days * DAY) }
}

describe('listing a team link', () => {
  it('starts unlisted, shows the owner what would be listed, and unlists without closing the link', async () => {
    const { call, publish, list, titles } = world()
    await publish(ana, 1, 'Checkout', ['Payments API'])
    expect((await call(ana, 'GET', `/s/${idOf(1)}/listing`)).body).toEqual({ listed: false, title: 'Checkout', purpose: 'Takes payments', team: 'Payments team', blocks: ['Payments API'] })
    expect(await titles(ben)).toEqual([])

    expect(await list(ana, 1)).toEqual({ status: 200, body: { listed: true } })
    expect((await call(ana, 'GET', `/s/${idOf(1)}/listing`)).body.listed).toBe(true)
    expect(await titles(ben)).toEqual(['Checkout'])

    expect((await call(ana, 'DELETE', `/s/${idOf(1)}/listing`)).status).toBe(204)
    expect(await titles(ben)).toEqual([])
    expect((await call(ben, 'GET', `/s/${idOf(1)}`)).status).toBe(200)
  })

  it.each([
    ['a teammate', ben, 403],
    ['another Workspace', eve, 404],
    ['a personal account', personal, 403],
    ['an old sign-in', { ...ana, authTime: NOW / 1000 - 8 * 86_400 }, 401],
    ['no sign-in', null, 404],
  ] as const)('is refused to %s, who cannot tell from outside whether the link exists', async (_who, who, status) => {
    const { call, publish, titles } = world()
    await publish(ana, 1, 'Checkout')
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const answered = await call(who, method, `/s/${idOf(1)}/listing`)
      expect(answered.status).toBe(status)
      if (who !== ben) expect(answered).toEqual(await call(who, method, `/s/${idOf(2)}/listing`))
    }
    expect(await titles(ben)).toEqual([])
  })

  it('stops at the limit of a Workspace, and not for a link already listed', async () => {
    const { publish, list, wait } = world()
    for (let n = 0; n < DIRECTORY_LIMIT; n += 1) {
      await publish(ana, n, `System ${n}`)
      expect((await list(ana, n)).status).toBe(200)
    }
    await publish(ana, 500, 'One more')
    expect(await list(ana, 500)).toEqual({ status: 400, body: { error: 'full' } })
    expect((await list(ana, 1)).status).toBe(200)

    // Expired links do not count, though they are still in the database.
    wait(31)
    const later = { ...ana, authTime: NOW / 1000 + 31 * 86_400 }
    await publish(later, 501, 'Later')
    expect((await list(later, 501)).status).toBe(200)
  })

  it('gives the last place to one of two links listed at the same time', async () => {
    const { publish, list, search } = world()
    for (let n = 0; n < DIRECTORY_LIMIT - 1; n += 1) {
      await publish(ana, n, `System ${n}`)
      await list(ana, n)
    }
    await publish(ana, 500, 'One')
    await publish(ana, 501, 'Other')
    const answers = await Promise.all([list(ana, 500), list(ana, 501)])
    expect(answers.map((one) => one.status).toSorted()).toEqual([200, 400])
    expect((await search(ben)).body.total).toBe(DIRECTORY_LIMIT)
  })

  it('counts listings with the searches of a person', async () => {
    const { call, publish } = world()
    await publish(ana, 1, 'Checkout')
    const limit = vi.fn().mockResolvedValue({ success: false })
    expect((await call(ana, 'PUT', `/s/${idOf(1)}/listing`, undefined, {}, { UPLOADS: { limit } })).status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'directory:ana' })
  })

  it('leaves alone a link made again under its id while the request runs', async () => {
    const { records, call, publish, list, titles, wait } = world()
    await publish(ana, 1, 'Checkout')
    const makeAgain = async () => {
      await call(ana, 'DELETE', `/s/${idOf(1)}`)
      wait(1 / DAY)
      await publish(ana, 1, 'Made again')
    }
    const { list: enter, unlist: leave } = records
    vi.spyOn(records, 'list').mockImplementationOnce(async (...args) => {
      await makeAgain()
      return enter(...args)
    })
    expect((await list(ana, 1)).status).toBe(404)
    expect(await titles(ben)).toEqual([])

    await list(ana, 1)
    vi.spyOn(records, 'unlist').mockImplementationOnce(async (...args) => {
      await makeAgain()
      await enter(idOf(1), (await records.get(idOf(1)))!, DIRECTORY_LIMIT, new Date(NOW))
      return leave(...args)
    })
    await call(ana, 'DELETE', `/s/${idOf(1)}/listing`)
    expect(await titles(ben)).toEqual(['Made again'])
  })

  it('does not list a link that was published to another Workspace meanwhile', async () => {
    const { records, publish, list, titles } = world()
    const moved = person('ana', 'other.example')
    await publish(ana, 1, 'Checkout')
    const enter = records.list.bind(records)
    vi.spyOn(records, 'list').mockImplementationOnce(async (...args) => {
      const link = (await records.get(idOf(1)))!
      await records.put(idOf(1), { ...link, teamDomain: 'other.example' })
      return enter(...args)
    })
    expect((await list(ana, 1)).status).toBe(404)
    expect(await titles(eve)).toEqual([])
    expect(await titles(moved)).toEqual([])
  })
})

describe('publishing a listed link', () => {
  it('updates its one entry', async () => {
    const { publish, list, search } = world()
    await publish(ana, 1, 'Checkout', ['Old API'])
    await list(ana, 1)
    await publish(ana, 1, 'Checkout and tax', ['New API'], 1)
    expect((await search(ben, 'api')).body).toMatchObject({ total: 1, systems: [{ id: idOf(1), title: 'Checkout and tax', version: 2, matches: [{ name: 'New API' }] }] })
    expect((await search(ben, 'old api')).body.total).toBe(0)
  })

  it('starts unlisted again when it had expired', async () => {
    const { publish, list, titles, wait } = world()
    await publish(ana, 1, 'Checkout')
    await list(ana, 1)
    wait(31)
    const [anaLater, benLater] = [ana, ben].map((who) => ({ ...who, authTime: NOW / 1000 + 31 * 86_400 })) as [Who, Who]
    expect((await publish(anaLater, 1, 'Checkout', [], 1)).status).toBe(200)
    expect(await titles(benLater)).toEqual([])
    await list(anaLater, 1)
    expect(await titles(benLater)).toEqual(['Checkout'])
  })

  it('does not list it again when the owner unlists while the publish runs', async () => {
    const { records, publish, list, titles } = world()
    await publish(ana, 1, 'Checkout')
    await list(ana, 1)
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      await records.unlist(idOf(1), (await records.get(idOf(1)))!)
      return land(...args)
    })
    expect((await publish(ana, 1, 'Checkout', [], 1)).status).toBe(200)
    expect(await titles(ben)).toEqual([])
  })

  it('does not land on a link made again under its id while the publish runs', async () => {
    for (const next of [{ ...ana, hd: 'other.example' }, eve, ana]) {
      const { records, call, publish, wait } = world()
      await publish(ana, 1, 'Checkout')
      const land = records.publishVersion.bind(records)
      vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
        await call(ana, 'DELETE', `/s/${idOf(1)}`)
        wait(1 / DAY)
        expect((await publish(next, 1, 'Made again')).status).toBe(201)
        return land(...args)
      })
      expect(await publish(ana, 1, 'Private to Acme', [], 1)).toEqual({ status: 409, body: { error: 'version' } })
      expect(await records.get(idOf(1))).toMatchObject({ title: 'Made again', teamDomain: next.hd, version: 1 })
      expect(await records.versions(idOf(1), (await records.get(idOf(1)))!)).toHaveLength(1)
    }
  })

  it('does not go over the limit when a place is taken as the link expires', async () => {
    const { records, publish, list, wait } = world()
    for (let n = 0; n < DIRECTORY_LIMIT; n += 1) {
      await publish(ana, n, `System ${n}`)
      await list(ana, n)
      if (n === 0) wait(1)
    }
    await publish(ana, 500, 'Next')
    wait(29)
    const later = { ...ana, authTime: NOW / 1000 + 30 * 86_400 }
    await Promise.all([publish(later, 0, 'System 0', [], 1), list(later, 500)])
    const live = (await records.listedIn('acme.example')).filter((one) => one.expiresAt.getTime() > NOW + 30 * DAY)
    expect(live).toHaveLength(DIRECTORY_LIMIT)
  })

  it('does not go over the limit when it expires, and its place is taken, before the publish reads the directory', async () => {
    const db = aFakeDb()
    const { records, publish, list, wait } = world(db)
    for (let n = 0; n < DIRECTORY_LIMIT; n += 1) {
      await publish(ana, n, `System ${n}`)
      await list(ana, n)
      if (n === 0) wait(1)
    }
    await publish(ana, 500, 'Next')
    const later = { ...ana, authTime: NOW / 1000 + 30 * 86_400 }
    const run = db.runTransaction.bind(db)
    vi.spyOn(db, 'runTransaction').mockImplementationOnce((fn) => {
      let reads = 0
      return run((tx) => {
        const get = tx.get.bind(tx)
        vi.spyOn(tx, 'get').mockImplementation(async (target) => {
          if ('set' in target && ++reads === 2) {
            wait(29)
            expect((await list(later, 500)).status).toBe(200)
          }
          return get(target)
        })
        return fn(tx)
      })
    })
    expect((await publish(ana, 0, 'System 0', [], 1)).status).toBe(200)
    expect((await records.get(idOf(0)))?.listedDomain).toBeUndefined()
    expect((await records.listedIn('acme.example')).filter((one) => one.expiresAt.getTime() > NOW + 30 * DAY)).toHaveLength(DIRECTORY_LIMIT)
  })

  it('gives up its place when it expires while the publish runs', async () => {
    const { records, publish, list, wait } = world()
    await publish(ana, 1, 'Checkout')
    await list(ana, 1)
    const land = records.publishVersion.bind(records)
    vi.spyOn(records, 'publishVersion').mockImplementationOnce(async (...args) => {
      wait(31)
      return land(...args)
    })
    await publish(ana, 1, 'Checkout', [], 1)
    expect((await records.get(idOf(1)))?.listedDomain).toBeUndefined()
  })

  it('stays in its Workspace, with its history, when its owner publishes from another', async () => {
    const { call, publish, list, titles } = world()
    await publish(ana, 1, 'Checkout')
    await list(ana, 1)
    const moved = { ...ana, hd: 'other.example' }
    expect(await publish(moved, 1, 'Checkout', [], 1)).toEqual({ status: 403, body: { error: 'team' } })
    expect((await call(moved, 'DELETE', `/s/${idOf(1)}/listing`)).status).toBe(404)
    expect(await titles(ben)).toEqual(['Checkout'])
    expect(await titles(eve)).toEqual([])
    expect((await call(eve, 'GET', `/s/${idOf(1)}/versions`)).status).toBe(403)
    // The owner can still stop it, and make a new one.
    expect((await call(moved, 'DELETE', `/s/${idOf(1)}`)).status).toBeLessThan(300)
    expect((await publish(moved, 1, 'Checkout')).status).toBeLessThan(300)
  })
})

describe('searching the directory', () => {
  it('shows a Workspace only its own links, whatever the request asks', async () => {
    const { call, publish, list, titles } = world()
    await publish(ana, 1, 'Checkout')
    await publish(eve, 2, 'Checkout')
    await list(ana, 1)
    await list(eve, 2)
    expect((await call(ben, 'GET', '/directory?q=checkout&domain=other.example&hd=other.example')).body).toMatchObject({ total: 1, systems: [{ id: idOf(1) }] })
    expect(await titles(eve)).toEqual(['Checkout'])
  })

  it('refuses a personal account, an old sign-in and no sign-in', async () => {
    const { search } = world()
    expect(await search(personal)).toEqual({ status: 403, body: { error: 'team' } })
    expect((await search({ ...ben, authTime: 0 })).status).toBe(401)
    expect((await search(null)).status).toBe(401)
  })

  it('leaves out stopped and expired links at once, and from the count', async () => {
    const { call, publish, list, search, wait } = world()
    for (const n of [1, 2]) {
      await publish(ana, n, `System ${n}`)
      await list(ana, n)
    }
    await call(ana, 'DELETE', `/s/${idOf(1)}`)
    expect((await search(ben)).body).toMatchObject({ total: 1, systems: [{ title: 'System 2' }] })
    wait(31)
    const later = { ...ben, authTime: NOW / 1000 + 31 * 86_400 }
    expect((await search(later)).body).toEqual({ systems: [], total: 0, teams: [] })
  })

  it('finds by title, team and block, says where a block is, and sends nothing private', async () => {
    const { publish, list, search, titles } = world()
    await publish(ana, 1, 'Checkout', ['Ledger', 'Card gateway'])
    await list(ana, 1)
    expect(await titles(ben, 'CHECK')).toEqual(['Checkout'])
    expect(await titles(ben, 'payments team')).toEqual(['Checkout'])
    const found = await search(ben, 'gateway')
    expect(found.body.systems).toEqual([
      { id: idOf(1), title: 'Checkout', purpose: 'Takes payments', team: 'Payments team', version: 1, publishedAt: new Date(NOW).toISOString(), matches: [{ diagram: 'top', diagramName: 'Top', block: 'b1', name: 'Card gateway' }], matchCount: 1 },
    ])
    expect(JSON.stringify(found.body)).not.toMatch(/private|ana@|ana"/)
    expect(await titles(ben, 'private words')).toEqual([])
  })

  it('shows no email address, in the title, the cursor or a block', async () => {
    const { call, publish, list, search } = world()
    for (let n = 0; n < 21; n += 1) {
      await publish(ana, n, `Checkout ${String(n).padStart(2, '0')} (ana${n === 19 ? '＠' : '@'}example.com)`, ['Ledger <bo@example.com>'])
      await list(ana, n)
    }
    const found = await search(ben, 'ledger')
    expect(found.body.systems[0]).toMatchObject({ title: 'Checkout 00', matches: [{ name: 'Ledger' }] })
    expect(found.body.cursor).toBeTypeOf('string')
    expect(JSON.stringify(found.body)).not.toMatch(/[@＠]/)
    expect((await search(ben, 'ana@example')).body.total).toBe(0)
    expect((await search(ben, 'ledger', found.body.cursor)).body.systems).toMatchObject([{ title: 'Checkout 20' }])
    expect(JSON.stringify((await call(ana, 'GET', `/s/${idOf(1)}/listing`)).body)).not.toContain('@')
  })

  it('keeps to one team, and names the teams of the listed links the caller can see', async () => {
    const { call, list } = world()
    const ownedBy = async (who: Who, n: number, title: string, owner?: string) => {
      const made = diagram('API')
      Object.assign(made.diagrams[0]!.model, { about: owner === undefined ? {} : { owner } })
      await call(who, 'PUT', `/s/${idOf(n)}`, { title, days: 30, diagram: made })
    }
    await ownedBy(ana, 1, 'Billing', 'Payments')
    await ownedBy(ana, 2, 'Tax', 'payments')
    await ownedBy(ana, 3, 'Search', 'Discovery')
    await ownedBy(ana, 4, 'Nobody knows')
    await ownedBy(ana, 5, 'Not listed', 'Secret team')
    await ownedBy(eve, 6, 'Elsewhere', 'Other company')
    for (const n of [1, 2, 3, 4]) await list(ana, n)
    await list(eve, 6)

    const found = async (query: string) => {
      const { body } = await call(ben, 'GET', `/directory?${query}`)
      return { titles: body.systems.map((row: { title: string }) => row.title), total: body.total, teams: body.teams }
    }
    const teams = ['Discovery', expect.stringMatching(/^payments$/i)]
    expect(await found('team=PAYMENTS')).toEqual({ titles: ['Billing', 'Tax'], total: 2, teams })
    expect(await found('team=Payments&q=tax')).toEqual({ titles: ['Tax'], total: 1, teams })
    expect(await found('team=Secret+team')).toEqual({ titles: [], total: 0, teams })
    expect((await found('')).titles).toEqual(['Billing', 'Nobody knows', 'Search', 'Tax'])
    expect((await call(ben, 'GET', `/directory?team=${'t'.repeat(101)}`)).status).toBe(400)
  })

  it('pages through links that share a title, each once', async () => {
    const { publish, list, search } = world()
    for (let n = 1; n <= 45; n += 1) {
      await publish(ana, n, n % 2 ? 'Same' : 'same')
      await list(ana, n)
    }
    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const { body } = await search(ben, 'same', cursor)
      expect(body.total).toBe(45)
      seen.push(...body.systems.map((row: { id: string }) => row.id))
      cursor = body.cursor
      pages += 1
    } while (cursor !== undefined)
    expect([pages, seen.length, new Set(seen).size]).toEqual([3, 45, 45])
  })

  it.each(['x', '[]', '[1,2]', '{"a":1}'])('refuses the cursor %s', async (cursor) => {
    expect((await world().search(ben, '', cursor)).status).toBe(400)
  })

  it('refuses a very long query, and limits searches per person', async () => {
    const { call, search } = world()
    expect((await search(ben, 'q'.repeat(101))).status).toBe(400)
    const limit = vi.fn().mockResolvedValue({ success: false })
    expect((await call(ben, 'GET', '/directory', undefined, {}, { UPLOADS: { limit } })).status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'directory:ben' })
  })

  it('shares one read between searches, and never one that began before a link was unlisted', async () => {
    const db = aFakeDb()
    const { records, publish, list } = world(db)
    await publish(ana, 1, 'Checkout')
    await list(ana, 1)

    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const collection = db.collection.bind(db)
    let reads = 0
    db.collection = (name) => ({
      ...collection(name),
      select: (...fields) => ({
        ...collection(name).select(...fields),
        where: (...asked) => {
          const found = collection(name).select(...fields).where(...asked)
          return {
            ...found,
            where: found.where.bind(found),
            async get() {
              const result = await found.get()
              reads += 1
              if (reads === 1) await held
              return result
            },
          }
        },
      }),
    })

    const before = records.listedIn('acme.example')
    await records.unlist(idOf(1), (await records.get(idOf(1)))!)
    const after = [records.listedIn('acme.example'), records.listedIn('acme.example')]
    release()
    expect(await before).toHaveLength(1)
    expect(await Promise.all(after)).toEqual([[], []])
    expect(reads).toBe(2)
    expect(await records.listedIn('acme.example')).toEqual([])
    expect(reads).toBe(3)
  })

  it('reads again after a read that did not work', async () => {
    const db = aFakeDb()
    const { records } = world(db)
    const collection = db.collection.bind(db)
    db.collection = () => { throw new Error('unavailable') }
    const broken = records.listedIn('acme.example').catch(() => 'unavailable')
    db.collection = collection
    expect(await broken).toBe('unavailable')
    expect(await records.listedIn('acme.example')).toEqual([])
  })
})
