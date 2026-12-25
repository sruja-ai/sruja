import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { fetchTeamVersion } from '../io/share.ts'
import { emptyModel } from '../model/defaults.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { openVersionAt } from './linkOpen.ts'

vi.mock('../io/share.ts', async (original) => ({ ...(await original<typeof import('../io/share.ts')>()), fetchTeamVersion: vi.fn() }))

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
