import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchLinkFeedback } from '../io/teamFeedback.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { useUi } from '../state/ui.ts'
import { versionLinkTo } from '../io/versionLink.ts'
import { forgetPublishedFindings, publishedFindings } from './publishedFindings.ts'

vi.mock('../io/importExport.ts', { spy: true })

const LINK = 'abcdefghijklmnop'
const ORIGINAL = firebaseAuth()
const named = (id: string, name: string) => ({ ...node(id, 'service'), name })
const call = edge('api', 'ledger', {}, 'call')
const bundle = (first: string) => ({
  version: 2,
  diagrams: [{ id: 'orders', name: 'Orders', model: model([named('api', first), named('ledger', 'Ledger')], [call]) }],
})
/** Version 2: the API calls a queue as well, so one more block and one more connection are asked about. */
const SECOND = {
  version: 2,
  diagrams: [{ id: 'orders', name: 'Orders', model: model([named('api', 'Reports'), named('ledger', 'Ledger'), named('queue', 'Order queue')], [call, edge('api', 'queue', {}, 'q')]) }],
}
const asked = (read: Awaited<ReturnType<typeof publishedFindings>>) => (read.ok && read.value ? [...read.value.asks].sort() : read)

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

let service: ReturnType<typeof fakeTeamService>
/** What was asked of the service, so reads of the version are counted. */
/** The `linkMadeAt` of the link as the service keeps it now, which a copy of it is bound to. */
let made: string
let requests: string[]
const readsOf = (n: number) => requests.filter((url) => url.endsWith(`/s/${LINK}/versions/${n}`)).length

async function linkMadeAt(): Promise<string> {
  const read = await fetchLinkFeedback(LINK, 'ana')
  if (!read.ok) throw new Error(read.reason)
  return read.value.linkMadeAt
}

beforeEach(async () => {
  const storage = fakeStorage()
  vi.stubGlobal('localStorage', storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(storage)
  service = fakeTeamService()
  service.signUp('ana', 'acme.example')
  firebaseAuthIs({ ...ORIGINAL, available: true, current: () => ({ uid: 'ana', email: null, hd: null }), idToken: async () => 'ana' })
  shareServiceIs('https://share.example')
  requests = []
  shareFetchIs(counting(service.request))
  forgetPublishedFindings()
  useUi.setState({ toasts: [] })
  for (const [lastSeen, diagram] of [[null, bundle('Orders API')], [1, SECOND]] as const) {
    expect((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen, diagram }, 'ana')).ok).toBe(true)
  }
  // From here the version is read alone: the link's own making is not counted.
  made = await linkMadeAt()
  requests = []
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('reads what the version asks of the diagram a copy came from, by the ids the published file gave them', async () => {
  await useDiagrams.getState().openShared({ id: LINK, key: null, version: 1, linkMadeAt: await linkMadeAt() }, () => {})
  const openId = useDiagrams.getState().id
  expect(openId).not.toBe('orders')
  expect(await publishedFindings(LINK, 1, openId, 'ana', made)).toEqual({
    ok: true,
    value: {
      linkMadeAt: await linkMadeAt(),
      diagram: 'orders',
      asks: new Set(['core-no-timeout:call', 'core-single-instance-service:api', 'core-single-instance-service:ledger']),
    },
  })
})

it('goes by the version and not by the copy, where the copy has changed since it was opened', async () => {
  await useDiagrams.getState().openShared({ id: LINK, key: null, version: 1, linkMadeAt: await linkMadeAt() }, () => {})
  const { id } = useDiagrams.getState()
  // A new block here asks its own question, and the connection is gone: neither is what the version says.
  await useDiagram.getState().open(model([named('api', 'Orders API'), named('ledger', 'Ledger'), node('reports', 'service')]))
  expect(asked(await publishedFindings(LINK, 1, id, 'ana', made))).toEqual(['core-no-timeout:call', 'core-single-instance-service:api', 'core-single-instance-service:ledger'])
})

it('says what each version asks, and never the latest in place of an earlier one', async () => {
  expect(asked(await publishedFindings(LINK, 1, 'orders', 'ana', made))).toEqual(['core-no-timeout:call', 'core-single-instance-service:api', 'core-single-instance-service:ledger'])
  expect(asked(await publishedFindings(LINK, 2, 'orders', 'ana', made))).toEqual(['core-no-timeout:call', 'core-no-timeout:q', 'core-single-instance-service:api', 'core-single-instance-service:ledger', 'core-single-instance-service:queue'])
  expect(await publishedFindings(LINK, 9, 'orders', 'ana', made)).toMatchObject({ ok: false, reason: 'none' })
})

it('returns null where the version does not hold the diagram, and no diagram id for a version of one diagram', async () => {
  expect(await publishedFindings(LINK, 1, 'added', 'ana', made)).toEqual({ ok: true, value: null })
  expect((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: 2, diagram: bundle('Orders API').diagrams[0]!.model }, 'ana')).ok).toBe(true)
  const single = await publishedFindings(LINK, 3, 'copy', 'ana', made)
  expect(single.ok && single.value?.diagram).toBeNull()
  expect(asked(single)).toEqual(['core-no-timeout:call', 'core-single-instance-service:api', 'core-single-instance-service:ledger'])
})

it('gives null, and no link, where the service says the version is of a link made at another time than the copy is bound to', async () => {
  const plain = await (await service.request('https://share.example' + `/s/${LINK}/versions/1`, { headers: { Authorization: 'Bearer ana' } })).json()
  shareFetchIs(counting(async () => Response.json({ ...plain, linkMadeAt: '2026-12-21T10:00:00.000Z' })))
  // The link's name was given to a new link: its version 1 asks the same things, and none of them is this copy's.
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toEqual({ ok: true, value: null })
  // A copy bound to that other link is told what it asks, from the same reading.
  const other = await publishedFindings(LINK, 1, 'orders', 'ana', '2026-12-21T10:00:00.000Z')
  expect(asked(other)).toContain('core-single-instance-service:api')
  expect(other.ok && other.value?.linkMadeAt).toBe('2026-12-21T10:00:00.000Z')
  // A caller not bound yet is told which instance the reading is of, so that it can bind to it where it trusts its naming of the link.
  const unbound = await publishedFindings(LINK, 1, 'orders', 'ana', null)
  expect(unbound.ok && unbound.value?.linkMadeAt).toBe('2026-12-21T10:00:00.000Z')
  expect(readsOf(1)).toBe(1)
})

it('reads a version once for an account while the page lives, and once more for another copy, another version or another account', async () => {
  expect(asked(await publishedFindings(LINK, 1, 'orders', 'ana', made))).toEqual(['core-no-timeout:call', 'core-single-instance-service:api', 'core-single-instance-service:ledger'])
  expect(readsOf(1)).toBe(1)
  expect(asked(await publishedFindings(LINK, 1, 'orders', 'ana', made))).toEqual(['core-no-timeout:call', 'core-single-instance-service:api', 'core-single-instance-service:ledger'])
  expect(readsOf(1)).toBe(1)
  // Two asks at once share one read.
  await Promise.all([publishedFindings(LINK, 1, 'orders', 'ana', made), publishedFindings(LINK, 1, 'orders', 'ana', made)])
  expect(readsOf(1)).toBe(1)
  // Another copy is asked about by its own id, which the version does not know, and another version is another reading.
  expect(await publishedFindings(LINK, 1, 'another-copy', 'ana', made)).toEqual({ ok: true, value: null })
  expect(readsOf(1)).toBe(2)
  await publishedFindings(LINK, 2, 'orders', 'ana', made)
  expect(readsOf(2)).toBe(1)
  // Another Workspace is not handed the first account's reading: it asks for itself, and the service refuses it.
  firebaseAuthIs({ ...ORIGINAL, available: true, current: () => ({ uid: 'zed', email: null, hd: 'other.example' }), idToken: async () => 'zed' })
  expect(await publishedFindings(LINK, 1, 'orders', 'zed', made)).toMatchObject({ ok: false })
  expect(readsOf(1)).toBe(3)
})

/** The service as it answers now, with each ask counted. */
const counting = (answer: typeof fetch) => (input: RequestInfo | URL, init?: RequestInit) => {
  requests.push(String(input))
  return answer(input, init)
}

it('reads again where a read could not be made, and keeps what could', async () => {
  shareFetchIs(counting(async () => Response.json({ error: 'none' }, { status: 404 })))
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toMatchObject({ ok: false })
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toMatchObject({ ok: false })
  expect(readsOf(1)).toBe(2)
  shareFetchIs(counting(service.request))
  expect(asked(await publishedFindings(LINK, 1, 'orders', 'ana', made))).toContain('core-single-instance-service:api')
  expect(readsOf(1)).toBe(3)
  expect(asked(await publishedFindings(LINK, 1, 'orders', 'ana', made))).toContain('core-single-instance-service:api')
  expect(readsOf(1)).toBe(3)
})

it('makes no link from a published id that cannot be written into an address, and throws nothing', async () => {
  // A file read by hand can carry a surrogate without its pair in an id. It is asked about like any other, and no link is made from it.
  const lone = '\ud800'
  const { diagrams } = bundle('Orders API')
  shareFetchIs(counting(async () => Response.json({ diagram: { version: 2, diagrams: [{ ...diagrams[0]!, id: lone }] }, version: 1, linkMadeAt: made, note: '', publishedAt: made, publishedBy: 'ana@acme.example', summary: '' })))
  const read = await publishedFindings(LINK, 1, lone, 'ana', made)
  expect(() => JSON.stringify(read)).not.toThrow()
  if (read.ok && read.value !== null) {
    expect(read.value.diagram).toBe(lone)
    expect(versionLinkTo('https://app.sruja.ai/', LINK, 1, made, { diagram: read.value.diagram, rule: 'core-single-instance-service', target: 'api' })).toBeNull()
  } else {
    expect(read).toEqual({ ok: false, reason: 'bad-answer' })
  }
})

it('refuses where the version cannot be confirmed, read or opened by this account', async () => {
  const path = 'https://share.example/s/' + LINK + '/versions/1'
  const plain = await (await service.request(path, { headers: { Authorization: 'Bearer ana' } })).json()
  shareFetchIs(async () => Response.json({ ...plain, linkMadeAt: undefined }))
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toEqual({ ok: false, reason: 'bad-answer' })
  shareFetchIs(async () => Response.json({ ...plain, diagram: { version: 99 } }))
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toEqual({ ok: false, reason: 'bad-answer' })
  shareFetchIs(async () => Response.json({ ...plain, diagram: 'not a diagram' }))
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toEqual({ ok: false, reason: 'bad-answer' })
  shareFetchIs(async () => Response.json({ error: 'none' }, { status: 404 }))
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toMatchObject({ ok: false })
  shareFetchIs(() => Promise.reject(new TypeError('offline')))
  expect(await publishedFindings(LINK, 1, 'orders', 'ana', made)).toEqual({ ok: false, reason: 'no-answer' })
})
