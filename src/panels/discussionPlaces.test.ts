import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import { sendTeamShare, shareFetchIs, shareServiceIs } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { openThreadPlace } from './discussionOpen.ts'
import { askPlaces } from './discussionPlaces.ts'

vi.mock('../io/importExport.ts', { spy: true })

const LINK = 'abcdefghijklmnop'
const ORIGINAL = firebaseAuth()
const NOTHING = { nodes: [], edges: [] }
const named = (id: string, name: string) => ({ ...node(id, 'service'), name })
const bundle = (first: string) => ({
  version: 2,
  diagrams: [
    { id: 'top', name: 'Shop', model: model([{ ...named('a', 'Shop system'), opens: 'leaf' }]) },
    { id: 'leaf', name: 'Orders', model: model([named('a', first), named('b', 'Ledger')], [edge('a', 'b', {}, 'e')]) },
  ],
})
const labels = (places: Awaited<ReturnType<typeof askPlaces>>) => typeof places === 'string' ? places : places.map((place) => place.label)

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

beforeEach(async () => {
  const storage = fakeStorage()
  vi.stubGlobal('localStorage', storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(storage)
  const service = fakeTeamService()
  service.signUp('ana', 'acme.example')
  firebaseAuthIs({ ...ORIGINAL, available: true, current: () => ({ uid: 'ana', email: null, hd: null }), idToken: async () => 'ana' })
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  for (const [lastSeen, first] of [[null, 'Orders API'], [1, 'Reports']] as const) {
    expect((await sendTeamShare(LINK, { title: 'Shop', days: 30, note: '', summary: '', lastSeen, diagram: bundle(first) }, 'ana')).ok).toBe(true)
  }
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('offers what is selected in this diagram, by the name it has in the version asked about', async () => {
  expect(await askPlaces(LINK, 1, 'leaf', { nodes: ['a'], edges: [] })).toEqual([
    { label: 'Orders API', anchor: { kind: 'block', diagram: 'leaf', id: 'a' } },
    { label: 'The diagram Orders', anchor: { kind: 'diagram', diagram: 'leaf' } },
    { label: 'The whole link', anchor: { kind: 'link' } },
  ])
  expect(labels(await askPlaces(LINK, 2, 'leaf', { nodes: ['a'], edges: [] }))).toEqual(['Reports', 'The diagram Orders', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'top', { nodes: ['a'], edges: [] }))).toEqual(['Shop system', 'The diagram Shop', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'leaf', { nodes: [], edges: ['e'] }))).toEqual(['Orders API → Ledger', 'The diagram Orders', 'The whole link'])
})

it('knows the published diagram of a copy, whose own id is another', async () => {
  await openThreadPlace(LINK, { id: 't', version: 1, anchor: { kind: 'diagram', diagram: 'leaf' }, words: 'Orders', messages: [], resolved: false, canResolve: false, current: false, inHistory: true })
  const { id } = useDiagrams.getState()
  expect(id).not.toBe('leaf')
  expect(await askPlaces(LINK, 1, id, { nodes: ['b'], edges: [] })).toMatchObject([{ anchor: { kind: 'block', diagram: 'leaf', id: 'b' } }, {}, {}])
})

it('leaves out a block the version does not have, several at once, and a diagram added since', async () => {
  expect(labels(await askPlaces(LINK, 1, 'leaf', { nodes: ['new'], edges: [] }))).toEqual(['The diagram Orders', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'leaf', { nodes: ['a', 'b'], edges: [] }))).toEqual(['The diagram Orders', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'added', { nodes: ['a'], edges: [] }))).toEqual(['The whole link'])
})

it('offers what is selected in a version that is one diagram without an id', async () => {
  expect((await sendTeamShare(LINK, { title: 'Shop', days: 30, note: '', summary: '', lastSeen: 2, diagram: bundle('Orders API').diagrams[1]!.model }, 'ana')).ok).toBe(true)
  const places = await askPlaces(LINK, 3, 'copy', { nodes: ['b'], edges: [] })
  expect(places).toEqual([{ label: 'Ledger', anchor: { kind: 'block', diagram: null, id: 'b' } }, { label: 'The whole link', anchor: { kind: 'link' } }])
})

it('says why a version cannot be asked about', async () => {
  expect(await askPlaces(LINK, 9, 'leaf', NOTHING)).toBe('Version 9 is no longer kept. Open the latest version to ask about it.')
  shareFetchIs(async () => Response.json({ publishedAt: '2026-12-01T00:00:00.000Z', publishedBy: 'ana', diagram: { version: 99 } }))
  expect(await askPlaces(LINK, 1, 'leaf', NOTHING)).toContain('Version 1 could not be read here')
  vi.mocked(importDiagram).mockRejectedValueOnce(new Error('a part of the app did not load'))
  expect(await askPlaces(LINK, 1, 'leaf', NOTHING)).toContain('Version 1 could not be read here')
  shareFetchIs(() => Promise.reject(new TypeError('offline')))
  expect(await askPlaces(LINK, 1, 'leaf', NOTHING)).toContain('did not answer')
})
