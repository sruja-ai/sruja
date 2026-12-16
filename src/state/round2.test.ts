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

function full(){
  const set = storage.setItem
  storage.setItem = () => {throw new Error('full')}
  return () => {storage.setItem = set}
}
it('failed New system stays on the persisted diagram',async()=>{
  await zoomedInParent()
  full()
  await now().create('Chat')
  expect(now().id).toBe(savedNow().open)
})
it('failed block deletion cannot be replayed as redo',async()=>{
  const {top}=seedWorld()
  useDiagram.getState().assume(top.model)
  const resume=full()
  await now().removeBlocksCascade(['api'],[])
  expect(savedNow().diagrams.length).toBe(2)
  resume()
  await stepBackAny()
  await stepForwardAny()
  expect(savedNow().diagrams.length).toBe(2)
})
it('failed restore is retryable',async()=>{
  const {top}=seedWorld()
  useDiagram.getState().assume(top.model)
  await now().removeBlocksCascade(['api'],[])
  expect(savedNow().diagrams.length).toBe(1)
  const resume=full()
  await stepBackAny()
  expect.soft(now().listing.map(d=>d.id)).toEqual(savedNow().diagrams.map(d=>d.id))
  resume()

  await stepBackAny()
  expect(savedNow().diagrams.length).toBe(2)
})
it('failed redo is retryable',async()=>{
  const child = await zoomedInParent()
  await stepBackAny()
  const resume=full()
  await stepForwardAny()
  resume()
  await stepForwardAny()
  expect(savedNow().diagrams.map(d=>d.id)).toContain(child)
})
it('failed delete system leaves listing',async()=>{
  await zoomedInParent()
  full()
  await now().deleteSystem('s1')
  expect(now().listing.map(d=>d.id)).toEqual(savedNow().diagrams.map(d=>d.id))
})
