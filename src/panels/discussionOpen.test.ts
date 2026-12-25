import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { FeedbackAnchor } from '../io/linkFeedback.ts'
import { fetchTeamVersion } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { emptyModel } from '../model/defaults.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { originOf } from '../state/teamLinks.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { openThreadPlace } from './discussionOpen.ts'

vi.mock('../io/share.ts', async (original) => ({ ...(await original<typeof import('../io/share.ts')>()), fetchTeamVersion: vi.fn() }))

const LINK = 'abcdefghijklmnop'
const ORIGINAL = firebaseAuth()

const named = (id: string, name: string) => ({ ...node(id, 'service'), name })
const ORDERS = model([named('a', 'Orders'), named('b', 'Billing')], [edge('a', 'b', {}, 'e')])
const BUNDLE = {
  diagrams: [
    { id: 'top', name: 'Top', model: model([{ ...named('api', 'API'), opens: 'leaf' }]) },
    { id: 'leaf', name: 'Leaf', model: ORDERS },
  ],
}

let token: () => Promise<string | null>

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}
/** Publishes these as versions 1, 2 and so on. */
const publish = (...versions: unknown[]) =>
  vi.mocked(fetchTeamVersion).mockImplementation(async (_share, n) => ({
    ok: true, value: { n, diagram: versions[n - 1], landing: { diagram: 'top', block: 'api' } } as unknown as Extract<Awaited<ReturnType<typeof fetchTeamVersion>>, { ok: true }>['value'],
  }))
const openAt = (anchor: FeedbackAnchor, version = 1) =>
  openThreadPlace(LINK, { id: 't', version, anchor, words: 'Orders', messages: [], resolved: false, canResolve: false, current: true, inHistory: true })
const selected = () => useUi.getState().selected
const nameOfSelected = () => useDiagram.getState().model.nodes.find((one) => one.id === selected().nodes[0])?.name
const toasts = () => useUi.getState().toasts.map((toast) => toast.message)

beforeEach(() => {
  token = async () => 'token'
  firebaseAuthIs({ ...ORIGINAL, available: true, current: () => ({ uid: 'ana', email: null, hd: null }), idToken: () => token() })
  useDiagram.setState({ model: emptyModel(), findings: [], history: { past: [], future: [] } })
  useDiagrams.setState(createDiagramsState(), true)
  const storage = fakeStorage()
  vi.stubGlobal('localStorage', storage)
  useDiagramStorage(storage)
  useUi.setState({ toasts: [], discussion: true, library: true, tab: 'review', selected: { nodes: [], edges: [] } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
})

describe('opening what a thread is about', () => {
  it.each<[string, FeedbackAnchor, { nodes: string[]; edges: string[] }, string]>([
    ['a block', { kind: 'block', diagram: 'leaf', id: 'b' }, { nodes: ['b'], edges: [] }, 'properties'],
    ['a connection', { kind: 'connection', diagram: 'leaf', id: 'e' }, { nodes: [], edges: ['e'] }, 'properties'],
    ['a review question', { kind: 'question', diagram: 'leaf', question: 'q', about: { kind: 'block', id: 'a' } }, { nodes: ['a'], edges: [] }, 'review'],
    ['a whole diagram', { kind: 'diagram', diagram: 'leaf' }, { nodes: [], edges: [] }, 'review'],
  ])('shows %s in its own diagram of the version', async (_what, anchor, selection, tab) => {
    publish(BUNDLE)
    await openAt(anchor)
    expect(useDiagrams.getState().name).toContain('Leaf')
    expect(selected()).toEqual(selection)
    expect(useUi.getState()).toMatchObject({ tab, discussion: false, library: false, toasts: [] })
  })

  it('still knows the team link in a diagram beneath the one the link was opened at', async () => {
    publish(BUNDLE)
    await openAt({ kind: 'diagram', diagram: 'leaf' })
    const { id } = useDiagrams.getState()
    expect(originOf(id)).toBeNull()
    expect(teamOriginOf(id)).toEqual({ share: LINK, version: 1 })
    await useDiagrams.getState().create()
    expect(teamOriginOf(useDiagrams.getState().id)).toBeNull()
  })

  it('opens the whole link at its first diagram, not at what that version changed', async () => {
    publish(BUNDLE)
    await openAt({ kind: 'link' })
    expect(useDiagrams.getState().name).toContain('Top')
    expect(selected().nodes).toEqual([])
    expect(useUi.getState().discussion).toBe(false)
  })

  it('shows the block of the version asked on, where a later version gave its id to another block', async () => {
    publish(ORDERS, model([named('a', 'Reports')]))
    const about: FeedbackAnchor = { kind: 'block', diagram: null, id: 'a' }
    await openAt(about, 2)
    expect(nameOfSelected()).toBe('Reports')
    await openAt(about, 1)
    expect(nameOfSelected()).toBe('Orders')
    await openAt({ kind: 'block', diagram: null, id: 'b' }, 1)
    expect(nameOfSelected()).toBe('Billing')
  })

  it('stays open until the version is on show', async () => {
    publish(ORDERS)
    const gate = promiseGate()
    token = async () => {
      await gate.promise
      return 'token'
    }
    const before = useDiagrams.getState().id
    const opening = openAt({ kind: 'block', diagram: null, id: 'b' })
    await Promise.resolve()
    expect(useUi.getState().discussion).toBe(true)
    gate.resolve()
    await opening
    expect(useUi.getState().discussion).toBe(false)
    expect(useDiagrams.getState().id).not.toBe(before)
    expect(nameOfSelected()).toBe('Billing')
  })

  it('opens nothing once the person has closed the discussion, and leaves one opened since', async () => {
    publish(ORDERS)
    const gate = promiseGate()
    token = async () => {
      await gate.promise
      return 'token'
    }
    const before = useDiagrams.getState().id
    const opening = openAt({ kind: 'link' })
    useUi.getState().setDiscussion(false)
    useUi.getState().setDiscussion(true)
    gate.resolve()
    await opening
    expect(useDiagrams.getState().id).toBe(before)
    expect(useUi.getState().discussion).toBe(true)
    expect(toasts()).toEqual([])
  })

  it('leaves the open diagram where the version is refused', async () => {
    vi.mocked(fetchTeamVersion).mockResolvedValue({ ok: false, reason: 'none' })
    const before = useDiagrams.getState().id
    await openAt({ kind: 'link' })
    expect(useDiagrams.getState().id).toBe(before)
    expect(toasts()).toHaveLength(1)
    expect(useUi.getState().discussion).toBe(false)
  })

  it('says so when the sign-in cannot be renewed', async () => {
    token = async () => { throw new Error('offline') }
    await openAt({ kind: 'link' })
    expect(toasts()).toEqual(['Could not open that published version. Try again later.'])
  })
})
