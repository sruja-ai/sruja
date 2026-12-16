import { beforeEach, expect, it } from 'vitest'
import { loadSaved, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram, Stop } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetContentSeqs } from './editClock.ts'
import { childOfBlock } from '../io/systems.ts'
import { forgetSteps, stepBackAny, stepForwardAny } from './structural.ts'
import { useUndoStorage as holdUndoIn } from './undoKeeper.ts'
import { useUi } from './ui.ts'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const now = () => useDiagrams.getState()

/** The stand-in for the browser's storage, which the tests look into directly. */
let storage: StorageLike
const savedNow = () => loadSaved(storage).saved as Saved

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  forgetSteps()
  forgetContentSeqs()
})

/** A system with a root and a child hanging from one of its blocks, the root open. */
function seedWorld(childModel = model([node('auth', 'service')])): { top: StoredDiagram; child: StoredDiagram; trail: Stop[] } {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
  const child = stored('child', 'Payment API, inside', childModel.nodes, { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, child], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }, { id: 'child', name: 'Payment API, inside', savedAt: 2 }] })
  return { top, child, trail: [{ diagram: 'top', name: 'Payments overview', block: 'api' }] }
}

/** The zoom-in's whole way in, as the app walks it: the parent on screen, the child made, the parent back. */
async function zoomedInParent(): Promise<string> {
  const keeper = fakeStorage()
  holdUndoIn(keeper)
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
  saveSaved(savedWith([top], { systems: { s1: system }, open: 'top' }), storage)
  useDiagrams.setState(createDiagramsState(), true)
  await now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }] })
  await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'top')!.model)
  await now().zoomIn('api')
  const childId = childOfBlock('top', 'api', savedNow().diagrams)!.id
  await now().back()
  return childId
}

it('redo keeps work', async () => {
  const child = await zoomedInParent()
  const added = useDiagram.getState().addBlock('service', { x: 500, y: 0 })
  now().updateStoredModel(child, useDiagram.getState().model)
  await now().back()
  await stepBackAny()
  expect(savedNow().diagrams.find((d) => d.id === child)?.model.nodes.map((n) => n.id)).toContain(added)
  await stepForwardAny()
  expect(savedNow().diagrams.find((d) => d.id === child)?.model.nodes.map((n) => n.id)).toContain(added)
})

it('undo after new system', async () => {
  const child = await zoomedInParent()
  await now().create('Chat')
  await stepBackAny()
  expect(savedNow().diagrams.map((d) => d.id)).not.toContain(child)
})

it('quota', async () => {
  await zoomedInParent()
  const id = now().id
  const added = useDiagram.getState().addBlock('service', { x: 500, y: 0 })
  now().updateStoredModel(id, useDiagram.getState().model)
  storage.setItem = () => {
    throw new Error('full')
  }
  await now().zoomIn(added)
  expect(now().id).toBe(id)
})

it('compound undo with grandchild', async () => {
  const { top } = seedWorld()
  const grand = stored('grand', 'Auth inside', [], { systemId: 's1', parent: { diagramId: 'child', blockId: 'auth' } })
  const saved = savedNow()
  saveSaved({ ...saved, diagrams: [...saved.diagrams, grand] }, storage)
  useDiagram.getState().assume(top.model)
  useDiagram.setState({ history: { past: [model([])], future: [] } })
  await stepBackAny()
  expect(savedNow().diagrams.map((d) => d.id)).toEqual(['top'])
})

it('view-only undo', async () => {
  const child = await zoomedInParent()
  useUi.setState({ viewOnly: true })
  await stepBackAny()
  expect(savedNow().diagrams.map((d) => d.id)).toContain(child)
})
