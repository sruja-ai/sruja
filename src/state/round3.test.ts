import { beforeEach, expect, it } from 'vitest'
import { loadSaved, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram, Stop } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetContentSeqs } from './editClock.ts'
import { childOfBlock } from '../io/systems.ts'
import { forgetSteps, stepBackAny } from './structural.ts'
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
import { fileOf, noteFile } from '../io/files/links.ts'
it('a refused compound undo keeps the block and retries cleanly', async () => {
  const { top } = seedWorld()
  useDiagram.getState().assume(top.model)
  useDiagram.setState({ history: { past: [model([])], future: [] } })
  const resume = full()
  await stepBackAny()
  expect.soft(useDiagram.getState().model.nodes.map(n => n.id)).toContain('api')
  expect.soft(useDiagram.getState().history.past).toHaveLength(1)
  resume()
  await stepBackAny()
  expect(savedNow().diagrams.map(d => d.id)).toEqual(['top'])
})
it('a refused system deletion preserves a child file link', async () => {
  const child = await zoomedInParent()
  const ref = {provider:'local' as const, id:'file1', name:'diagram.json', version:null}
  noteFile(child, ref, storage)
  expect(fileOf(child,storage)).toEqual(ref)
  const set = storage.setItem
  storage.setItem = (key, value) => {
    if (key === 'sruja') throw new Error('full')
    set(key,value)
  }
  await now().deleteSystem('s1')
  expect(savedNow().diagrams.map(d => d.id)).toContain(child)
  expect(fileOf(child,storage)).toEqual(ref)
})
it('two overlapping undo calls never lose the earlier step', async () => {
  const child = await zoomedInParent()
  await now().removeBlocksCascade(['api'],[])
  await Promise.all([stepBackAny(),stepBackAny()])
  await stepBackAny()
  expect(savedNow().diagrams.map(d=>d.id)).not.toContain(child)
})
