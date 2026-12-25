import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useProviders } from '../io/files/providers.ts'
import type { FileProvider } from '../io/files/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { openDescribed, openDescribedDeployed, openDescribedMermaid } from './examples.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

/* A file or a described system takes a moment to open, and the diagram stays usable meanwhile. */

const ONE = JSON.stringify(model([node('queue', 'queue')]))
const SEVERAL = JSON.stringify({ diagrams: [{ id: 'a', name: 'A', model: model([node('queue', 'queue')]) }, { id: 'b', name: 'B', model: model([node('db', 'database')]) }] })
const COMPOSE = 'services:\n  web:\n    image: nginx\n'
const now = () => useDiagrams.getState()
const toasts = () => useUi.getState().toasts.map((toast) => toast.message)
const notOpened = (name: string) => `"${name}" was not opened, because you made a change while it was loading. Open it again when you are done.`

let page: EventTarget
let reading: ReturnType<typeof promiseGate>

const fileOf = (text: string) => {
  const file = new File([text], 'orders.json')
  file.text = async () => {
    await reading.promise
    return text
  }
  return file
}
const drive = (text: string): FileProvider => ({
  id: 'drive',
  label: 'Google Drive',
  available: () => true,
  open: async () => {
    await reading.promise
    return { ok: true, ref: { provider: 'drive', id: 'f1', name: 'orders.json', version: '1' }, text }
  },
  save: async () => ({ ok: false, problem: 'unknown' }),
  saveAs: async () => ({ ok: false, problem: 'unknown' }),
})

beforeEach(async () => {
  const entries = new Map<string, string>()
  useDiagramStorage({ getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) })
  useUndoStorage(null)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  await now().importModel(model([node('api', 'service')]), 'Mine')
  useUi.setState({ toasts: [], reviewDrafts: {} })
  page = new EventTarget()
  vi.stubGlobal('document', page)
  reading = promiseGate()
})
afterEach(() => {
  useProviders(null)
  vi.unstubAllGlobals()
})

const WAYS: [string, string, () => Promise<unknown>][] = [
  ['a file from Google Drive', 'orders.json', () => { useProviders([drive(ONE)]); return now().openRemote('drive') }],
  ['a local file', 'orders.json', () => now().importFile(fileOf(ONE))],
  ['a file of several diagrams', 'orders.json', () => now().importFile(fileOf(SEVERAL))],
  ['an outline', 'Described system', () => openDescribed('Client\n  API')],
  ['a pasted flowchart', 'Described system', () => openDescribedMermaid('flowchart LR\n A[Clinic] --> B[Lab]')],
  ['a deployed file', 'web', () => openDescribedDeployed(COMPOSE, 'web.yml')],
]

it.each(WAYS)('is not opened over what was typed meanwhile: %s', async (_, name, open) => {
  const before = now().id
  const opening = open()
  useUi.getState().setReviewDraft('a question', { words: 'Half an answer', who: '', answering: true })
  page.dispatchEvent(new Event('input'))
  reading.resolve()
  await opening
  expect(now().id).toBe(before)
  expect(now().listing).toHaveLength(1)
  expect(now().file).toBeNull()
  expect(useUi.getState().reviewDrafts['a question']?.words).toBe('Half an answer')
  expect(toasts()).toEqual([notOpened(name)])
})

it.each(WAYS)('is opened where nothing was typed: %s', async (_, name, open) => {
  const before = now().id
  const opening = open()
  reading.resolve()
  await opening
  expect(now().id).not.toBe(before)
  expect(toasts()).not.toContain(notOpened(name))
})

it('says only that a file cannot be read, where something was typed meanwhile', async () => {
  const opening = now().importFile(fileOf('{ not json'))
  page.dispatchEvent(new Event('input'))
  reading.resolve()
  expect(await opening).toBe(false)
  expect(toasts()).toEqual(['"orders.json" is not a diagram this app can open. Nothing was changed.'])
})
