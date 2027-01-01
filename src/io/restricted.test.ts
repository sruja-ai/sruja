import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from './firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'
import { prepareRestricted, restrictedChange, restrictedEnabled, restrictedImage, restrictedList } from './restricted.ts'

const auth = firebaseAuth()
const who = { uid: 'owner', hd: 'team.example', email: 'a@team.example' }
const id = 'abcdefghijklmnop'
const image = 'data:image/png;base64,YQ=='
const title = 'Orders'
const madeAt = '2027-01-01T00:00:00.000Z'
const link = { id, title, madeAt, expiresAt: madeAt, version: 1, revision: 1, days: 30 as const, readers: [] }
const snapshot = vi.hoisted(() => vi.fn())
vi.mock('./restrictedSnapshot.ts', () => ({ snapshot }))
const kept = new Map<string, string>()
vi.mock('./storage.ts', () => ({ pageStorage: () => ({ getItem: (key: string) => kept.get(key), setItem: (key: string, value: string) => kept.set(key, value) }) }))

beforeEach(() => {
  kept.clear()
  firebaseAuthIs({ ...auth, current: () => who, idToken: async () => 'token' })
  shareServiceIs('https://test.example')
  snapshot.mockResolvedValue({ diagramId: 'local', title, image })
})
afterEach(() => {
  firebaseAuthIs(auth)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('requires explicit service capability', async () => {
  shareFetchIs(async () => Response.json({ days: 90, maxBytes: 40 }))
  expect(await restrictedEnabled()).toBe(false)
  shareFetchIs(async () => Response.json({ days: 90, maxBytes: 40, restrictedLinks: true }))
  expect(await restrictedEnabled()).toBe(true)
})

it('recovers a lost create response and republishes to the verified destination only', async () => {
  let made = link
  const actions: string[] = []
  shareFetchIs(async (url, init) => {
    if (!init?.body) return Response.json(String(url).endsWith('/restricted') ? { links: [made] } : { ...made, image })
    const body = JSON.parse(String(init.body))
    actions.push(body.action)
    if (body.action === 'create') {
      made = { ...link, id: String(url).slice(-16) }
      throw new Error('lost reply')
    }
    expect(body).toEqual({ action: 'publish', image, title, days: 30, revision: 1, madeAt })
    return Response.json({ ...made, version: 2, revision: 2 })
  })
  const first = await prepareRestricted()
  expect(await first.publish(30)).toEqual(made)
  const next = await prepareRestricted()
  expect(next.target).toEqual(made)
  expect((await next.publish(30)).version).toBe(2)
  expect(actions).toEqual(['create', 'publish'])
})

it('does not accept a new generation or another account for a prepared update', async () => {
  kept.set('sruja:restricted:' + JSON.stringify(['owner team.example', 'local']), JSON.stringify([id, madeAt]))
  shareFetchIs(async () => Response.json({ links: [{ ...link, madeAt: madeAt.replace('01T', '02T') }] }))
  const draft = await prepareRestricted()
  expect(draft.target).toBeUndefined()
  firebaseAuthIs({ ...auth, current: () => ({ ...who, uid: 'other' }) })
  await expect(draft.publish(30)).rejects.toThrow()
})

it('rejects metadata-only replies, non-PNG content and malformed owner lists', async () => {
  shareFetchIs(async () => Response.json({ ...link, image: 'data:text/html,hello' }))
  await expect(restrictedImage(id)).rejects.toThrow()
  await expect(restrictedList()).rejects.toThrow()
  shareFetchIs(async () => Response.json({ ...link, image }))
  expect(await restrictedImage(id)).toEqual({ title, image, expiresAt: madeAt, version: 1 })
})

it('binds access changes to the exact revision and drops replies after account switches', async () => {
  let sent
  shareFetchIs(async (_, init) => {
    sent = JSON.parse(String(init?.body))
    firebaseAuthIs({ ...auth, current: () => null })
    return Response.json(link)
  })
  await expect(restrictedChange(link, 'remove', ['b@example.org'])).rejects.toThrow()
  expect(sent).toEqual({ action: 'remove', emails: ['b@example.org'], revision: 1, madeAt })
})
