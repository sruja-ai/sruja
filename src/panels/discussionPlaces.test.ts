import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { fetchLinkFeedback, sendLinkFeedback } from '../io/teamFeedback.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { useUi } from '../state/ui.ts'
import { openThreadPlace } from './discussionOpen.ts'
import { askPlaces, questionAnchor } from './discussionPlaces.ts'
import { placeOf } from './discussionWords.ts'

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
/** The labels of the places, the review questions aside. */
const labels = (places: Awaited<ReturnType<typeof askPlaces>>) => typeof places === 'string' ? places : places.map((place) => place.label).filter((label) => !label.startsWith('Review question'))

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
  const places = await askPlaces(LINK, 1, 'leaf', { nodes: ['a'], edges: [] })
  if (typeof places === 'string') throw new Error(places)
  expect(places.filter((place) => place.anchor.kind !== 'question')).toEqual([
    { label: 'Orders API', anchor: { kind: 'block', diagram: 'leaf', id: 'a' } },
    { label: 'The diagram Orders', anchor: { kind: 'diagram', diagram: 'leaf' } },
    { label: 'The whole link', anchor: { kind: 'link' } },
  ])
  expect(labels(await askPlaces(LINK, 2, 'leaf', { nodes: ['a'], edges: [] }))).toEqual(['Reports', 'The diagram Orders', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'top', { nodes: ['a'], edges: [] }))).toEqual(['Shop system', 'The diagram Shop', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'leaf', { nodes: [], edges: ['e'] }))).toEqual(['Orders API → Ledger', 'The diagram Orders', 'The whole link'])
})

it('offers the review questions about what is selected, which the service takes and the thread then names', async () => {
  const places = await askPlaces(LINK, 1, 'leaf', { nodes: ['b'], edges: [] })
  const place = typeof places === 'string' ? undefined : places.find(({ label }) => label === 'Review question: What happens when this instance dies?')
  expect(place?.anchor).toMatchObject({ kind: 'question', diagram: 'leaf', about: { kind: 'block', id: 'b' } })

  const before = await fetchLinkFeedback(LINK, 'ana')
  if (!before.ok) throw new Error(before.reason)
  expect((await sendLinkFeedback(LINK, { action: 'start', linkMadeAt: before.value.linkMadeAt, version: 1, anchor: place!.anchor, text: 'Is one enough?' }, 'ana')).ok).toBe(true)
  const after = await fetchLinkFeedback(LINK, 'ana')
  if (!after.ok) throw new Error(after.reason)
  const [thread] = after.value.threads
  expect(thread!.words).toBe('Ledger')
  expect(placeOf(thread!, useDiagram.getState().packs)).toBe('Review question: What happens when this instance dies? · Version 1, an earlier one')
  expect(placeOf(thread!, [])).toBe('Review question · Version 1, an earlier one')
})

it('knows the published diagram of a copy, whose own id is another', async () => {
  useUi.getState().setDiscussion(true)
  await openThreadPlace(LINK, { id: 't', version: 1, anchor: { kind: 'diagram', diagram: 'leaf' }, words: 'Orders', messages: [], resolved: false, canResolve: false, current: false, inHistory: true })
  const { id } = useDiagrams.getState()
  expect(id).not.toBe('leaf')
  expect(await askPlaces(LINK, 1, id, { nodes: ['b'], edges: [] })).toContainEqual({ label: 'Ledger', anchor: { kind: 'block', diagram: 'leaf', id: 'b' } })
})

it('leaves out a block the version does not have, several at once, and a diagram added since', async () => {
  expect(labels(await askPlaces(LINK, 1, 'leaf', { nodes: ['new'], edges: [] }))).toEqual(['The diagram Orders', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'leaf', { nodes: ['a', 'b'], edges: [] }))).toEqual(['The diagram Orders', 'The whole link'])
  expect(labels(await askPlaces(LINK, 1, 'added', { nodes: ['a'], edges: [] }))).toEqual(['The whole link'])
})

it('offers what is selected in a version that is one diagram without an id', async () => {
  expect((await sendTeamShare(LINK, { title: 'Shop', days: 30, note: '', summary: '', lastSeen: 2, diagram: bundle('Orders API').diagrams[1]!.model }, 'ana')).ok).toBe(true)
  const places = await askPlaces(LINK, 3, 'copy', { nodes: ['b'], edges: [] })
  expect(labels(places)).toEqual(['Ledger', 'The whole link'])
  expect(places).toContainEqual({ label: 'Ledger', anchor: { kind: 'block', diagram: null, id: 'b' } })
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

it('opens the inherited step of a scenario in the version a reader tested', async () => {
  const diagram = { ...bundle('Orders').diagrams[1]!.model, flows: [
    { id: 'base', name: 'Buy', steps: [{ id: 'pay', type: 'note', caption: 'Pay once' }] },
    { id: 'retry', name: 'Retry', base: 'base', steps: [{ id: 'again', type: 'note', caption: 'Retry once' }] },
  ] }
  const publish = { title: 'Shop', days: 30 as const, note: '', summary: '' }
  expect((await sendTeamShare(LINK, { ...publish, lastSeen: 2, diagram }, 'ana')).ok).toBe(true)
  const places = await askPlaces(LINK, 3, 'copy', NOTHING)
  if (typeof places === 'string') throw new Error(places)
  const place = places.find((one) => one.scenarios)!
  expect(questionAnchor(place, '', '')).toBeNull()
  expect(questionAnchor(place, 'base', 'again')).toBeNull()
  expect(questionAnchor(place, 'base', '')).toEqual({ kind: 'link', scenario: { flow: 'base' } })
  const anchor = questionAnchor(place, 'retry', 'pay')!
  const before = await fetchLinkFeedback(LINK, 'ana')
  if (!before.ok) throw new Error(before.reason)
  expect((await sendLinkFeedback(LINK, { action: 'start', version: 3, anchor, linkMadeAt: before.value.linkMadeAt, text: 'Is it safe to retry?' }, 'ana')).ok).toBe(true)
  expect((await sendTeamShare(LINK, { ...publish, lastSeen: 3, diagram: bundle('Different') }, 'ana')).ok).toBe(true)
  const after = await fetchLinkFeedback(LINK, 'ana')
  if (!after.ok) throw new Error(after.reason)
  const thread = after.value.threads[0]!
  expect(thread.words).toBe('Step 1 · Retry')
  expect(placeOf(thread, [])).toBe('Scenario step · Version 3, an earlier one')
  useUi.getState().setDiscussion(true)
  await openThreadPlace(LINK, thread)
  expect(useUi.getState()).toMatchObject({ tab: 'flows', panelOpen: true, flowId: 'retry', stepId: 'pay', discussion: false })
})
