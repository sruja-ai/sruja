import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bundleText, importDiagram } from '../io/importExport.ts'
import { loadSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { externalLinksOf } from '../model/externalLinks.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUndoStorage } from './undoKeeper.ts'

const PRIVATE = 'https://tracker.internal/t/42?from=pay#notes'
const BLOCK = { kind: 'block', id: 'svc1' } as const
const CONNECTION = { kind: 'connection', id: 'e1' } as const
const DIAGRAM = { kind: 'diagram' } as const
const FLOW = { kind: 'flow', id: 'flow1' } as const

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

let storage: StorageLike
const network = vi.fn()

beforeEach(async () => {
  storage = memoryStorage()
  useDiagramStorage(storage)
  useUndoStorage(memoryStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  network.mockClear()
  vi.stubGlobal('fetch', network)
  await useDiagrams.getState().importModel(model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')]), 'Orders')
  useDiagram.getState().addFlow('Pay')
})

afterEach(() => vi.unstubAllGlobals())

function linkEverything() {
  for (const target of [BLOCK, CONNECTION, DIAGRAM, FLOW]) useDiagram.getState().addExternalLink(target, { url: PRIVATE, label: 'Secret plan' })
}

it('adds and removes a link in one undo step each, and keeps it through a rename', () => {
  const { addExternalLink, removeExternalLink, updateBlock } = useDiagram.getState()
  const links = () => externalLinksOf(useDiagram.getState().model, BLOCK)
  addExternalLink(BLOCK, { url: PRIVATE })
  updateBlock('svc1', { name: 'Payments' })
  expect(links()).toEqual([{ url: PRIVATE }])
  removeExternalLink(BLOCK, PRIVATE)
  expect(links()).toEqual([])
  useDiagram.getState().undo()
  expect(links()).toEqual([{ url: PRIVATE }])
})

it('adds a link to a flow in one undo step, and keeps it when the flow is renamed and copied', () => {
  const { addExternalLink, renameFlow, duplicateFlow } = useDiagram.getState()
  addExternalLink(FLOW, { url: PRIVATE })
  useDiagram.getState().undo()
  expect(externalLinksOf(useDiagram.getState().model, FLOW)).toEqual([])
  useDiagram.getState().redo()
  renameFlow('flow1', 'Pay by card')
  duplicateFlow('flow1')
  expect(useDiagram.getState().model.flows?.map((flow) => [flow.name, flow.externalLinks])).toEqual([
    ['Pay by card', [{ url: PRIVATE }]],
    ['Pay by card (copy)', [{ url: PRIVATE }]],
  ])
})

it('keeps links in this browser and in a downloaded file, without asking the network for anything', async () => {
  linkEverything()
  saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
  const saved = Object.values(loadSaved(storage).saved!.diagrams).find((one) => one.name === 'Orders')!
  const read = await importDiagram(bundleText([saved]))
  if (!read.ok) throw new Error(read.errors.join('; '))
  for (const target of [BLOCK, CONNECTION, DIAGRAM, FLOW]) {
    expect(externalLinksOf(saved.model, target)).toEqual([{ url: PRIVATE, label: 'Secret plan' }])
  }
  expect(JSON.stringify(read)).toContain(PRIVATE)
  expect(network).not.toHaveBeenCalled()
})

it('leaves links out of every shared copy, with or without evidence, and says there are some', () => {
  expect(useDiagrams.getState().omittedExternalUrls()).toEqual([])
  const before = useDiagrams.getState().toShare()
  linkEverything()
  expect(useDiagrams.getState().omittedExternalUrls()).toEqual([PRIVATE])
  for (const includeEvidence of [false, true]) {
    const sent = useDiagrams.getState().toTeamJson(includeEvidence)
    expect(sent).not.toMatch(/tracker\.internal|Secret plan|externalLinks/)
  }
  // The copy is the same as before, so an existing share is not said to be out of date.
  expect(useDiagrams.getState().toShare()).toEqual(before)
})

it('keeps concern updates undoable and discloses the omitted source and shared owner', () => {
  const entry = { category: 'Cost', status: 'Hypothesis', owner: 'Storage', impact: 'Excess retention', source: PRIVATE } as const
  const { setConcerns, undo } = useDiagram.getState()
  setConcerns('svc1', [entry])
  expect(useDiagrams.getState().omittedExternalUrls()).toEqual([PRIVATE])
  expect(useDiagrams.getState().shareNamesOwners()).toBe(true)
  expect(useDiagrams.getState().toTeamJson(true)).not.toContain('tracker.internal')
  setConcerns('svc1', [])
  expect(useDiagram.getState().model.nodes[0]?.concerns).toBeUndefined()
  undo()
  expect(useDiagram.getState().model.nodes[0]?.concerns).toEqual([entry])
  setConcerns(null, [entry])
  expect(useDiagram.getState().model.concerns).toEqual([entry])
  expect(network).not.toHaveBeenCalled()
})
