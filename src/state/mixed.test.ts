import { beforeEach, expect, it } from 'vitest'
import { loadSaved, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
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

it('undo settles a pending nudge before choosing between it and a new inner diagram', async () => {
  const child = await zoomedInParent()
  const before = useDiagram.getState().model
  useDiagram.getState().nudgeBlocks([{ id: 'api', x: 440, y: 0 }])
  await stepBackAny()
  expect(useDiagram.getState().model).toEqual(before)
  expect(savedNow().diagrams.map(d => d.id)).toContain(child)
  await stepBackAny()
  expect(savedNow().diagrams.map(d => d.id)).not.toContain(child)
})

for (const concurrent of [false,true]) {
  it('undo then redo a zoom, concurrent='+concurrent,async()=>{
    const child=await zoomedInParent()
    if(concurrent) await Promise.all([stepBackAny(),stepForwardAny()])
    else {await stepBackAny();await stepForwardAny()}
    expect(savedNow().diagrams.map(d=>d.id)).toContain(child)
  })
  it('undo deletion then content edit, concurrent='+concurrent,async()=>{
    const child=await zoomedInParent()
    const added=useDiagram.getState().addBlock('service',{x:500,y:0})
    now().updateStoredModel('top',useDiagram.getState().model)
    await now().removeBlocksCascade(['api'],[])
    if(concurrent) await Promise.all([stepBackAny(),stepBackAny()])
    else {await stepBackAny();await stepBackAny()}
    expect.soft(savedNow().diagrams.map(d=>d.id)).toContain(child)
    expect(useDiagram.getState().model.nodes.map(n=>n.id)).not.toContain(added)
  })
}
