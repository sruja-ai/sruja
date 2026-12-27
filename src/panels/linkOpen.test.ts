import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { fetchTeamShare, fetchTeamVersion } from '../io/share.ts'
import { emptyModel } from '../model/defaults.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { openVersionAt, openWatched } from './linkOpen.ts'

vi.mock('../io/share.ts', async (original) => ({ ...(await original<typeof import('../io/share.ts')>()), fetchTeamShare: vi.fn(), fetchTeamVersion: vi.fn() }))

const LINK = 'abcdefghijklmnop'
const ORIGINAL = firebaseAuth()
const toasts = () => useUi.getState().toasts.map((toast) => toast.message)
const NOT_OPENED = 'Version 2 was not opened, because you made a change while it was loading. Open it again when you are done.'

let page: EventTarget
let version: ReturnType<typeof promiseGate>

beforeEach(async () => {
  const entries = new Map<string, string>()
  const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
  vi.stubGlobal('localStorage', storage)
  useDiagram.setState({ model: emptyModel(), findings: [], history: { past: [], future: [] } })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(storage)
  await useDiagrams.getState().create()
  useDiagram.getState().addBlock('service', { x: 0, y: 0 })
  useUi.setState({ toasts: [], sharing: false, reviewDrafts: {} })
  firebaseAuthIs({ ...ORIGINAL, available: true, current: () => ({ uid: 'ana', email: null, hd: null }), idToken: async () => 'token' })
  page = new EventTarget()
  vi.stubGlobal('document', page)
  version = promiseGate()
  vi.mocked(fetchTeamVersion).mockImplementation(async (_share, n) => {
    await version.promise
    return { ok: true, value: { n, diagram: model([node('queue', 'queue')]) } } as unknown as Awaited<ReturnType<typeof fetchTeamVersion>>
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
})

describe('opening a version while the diagram stays usable', () => {
  it('leaves the diagram, and an answer being written in it, where something was typed meanwhile', async () => {
    const before = useDiagrams.getState().id
    const opening = openVersionAt(LINK, 2)
    useUi.getState().setReviewDraft('a question', { words: 'Half an answer', who: '', answering: true })
    page.dispatchEvent(new Event('input'))
    version.resolve()
    expect(await opening).toBeNull()
    expect(useDiagrams.getState().id).toBe(before)
    expect(useUi.getState().reviewDrafts['a question']?.words).toBe('Half an answer')
    expect(toasts()).toEqual([NOT_OPENED])
  })

  it('opens the version, and keeps a finished change, where nothing was typed', async () => {
    const before = useDiagrams.getState().id
    page.dispatchEvent(new Event('input'))
    const opening = openVersionAt(LINK, 2)
    const { model: drawn, updateBlock } = useDiagram.getState()
    updateBlock(drawn.nodes[0]!.id, { name: 'Renamed meanwhile' })
    useUi.setState({ sharing: true })
    version.resolve()
    const opened = await opening
    expect(opened).not.toBeNull()
    expect(useDiagrams.getState().id).toBe(opened)
    expect(useUi.getState().sharing).toBe(false)
    expect(toasts()).not.toContain(NOT_OPENED)
    await useDiagrams.getState().open(before)
    expect(useDiagram.getState().model.nodes[0]?.name).toBe('Renamed meanwhile')
  })

  it('leaves typing to the sheet that asked', async () => {
    const opening = openVersionAt(LINK, 2, undefined, { isWanted: () => true })
    page.dispatchEvent(new Event('input'))
    version.resolve()
    expect(await opening).toBe(useDiagrams.getState().id)
  })
})

describe('opening a link while the diagram stays usable', () => {
  const LINK_NOT_OPENED = 'The link was not opened, because you made a change while it was loading. Open it again when you are done.'
  const WATCHED = { id: LINK, title: 'Orders', latestVersion: 2, lastSeenVersion: 1, summary: '', publishedAt: '2026-12-20T10:00:00Z', landing: { diagram: 'top', block: 'queue' } }

  beforeEach(() => {
    vi.mocked(fetchTeamShare).mockImplementation(async () => {
      await version.promise
      return { ok: true, value: { diagram: model([node('queue', 'queue')]), expiresAt: '2099-01-01T00:00:00.000Z', title: 'Orders', version: 2 } }
    })
  })

  it('leaves the diagram, and an answer being written in it, where something was typed meanwhile', async () => {
    const before = useDiagrams.getState().id
    const opening = openWatched(WATCHED)
    useUi.getState().setReviewDraft('a question', { words: 'Half an answer', who: '', answering: true })
    page.dispatchEvent(new Event('input'))
    version.resolve()
    await opening
    expect(useDiagrams.getState().id).toBe(before)
    expect(useDiagrams.getState().listing).toHaveLength(1)
    expect(useUi.getState().reviewDrafts['a question']?.words).toBe('Half an answer')
    expect(toasts()).toEqual([LINK_NOT_OPENED])
  })

  it('opens the link where nothing was typed', async () => {
    const before = useDiagrams.getState().id
    const opening = openWatched(WATCHED)
    version.resolve()
    await opening
    expect(useDiagrams.getState().id).not.toBe(before)
    expect(toasts()).not.toContain(LINK_NOT_OPENED)
  })

  it('hears what is typed while the person signs in to open it', async () => {
    let isSignedIn = false
    const signIn = promiseGate()
    firebaseAuthIs({
      ...firebaseAuth(),
      idToken: async () => (isSignedIn ? 'token' : null),
      signInWithGithub: async () => null,
      signInWithGoogle: async () => {
        await signIn.promise
        isSignedIn = true
        return { uid: 'ana', email: null, hd: null }
      },
    })
    const before = useDiagrams.getState().id
    await openWatched(WATCHED)
    useUi.getState().toasts.find((toast) => toast.action?.label === 'Sign in')!.action!.run()
    page.dispatchEvent(new Event('input'))
    signIn.resolve()
    version.resolve()
    await vi.waitFor(() => expect(toasts()).toContain(LINK_NOT_OPENED))
    expect(useDiagrams.getState().id).toBe(before)
  })
})
