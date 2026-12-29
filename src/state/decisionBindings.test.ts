import { beforeEach, expect, it } from 'vitest'
import type { StorageLike } from '../io/storage.ts'
import { bindingFor, paymentsDrawing } from '../testing/decisionBindingsFixture.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUndoStorage } from './undoKeeper.ts'

/*
 * Binding a decision in the store (#1124): one undo step each way, the record exactly as it was
 * on the way back, kept through a rename, and the ids it names never handed to a new block.
 */

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

beforeEach(async () => {
  useDiagramStorage(memoryStorage())
  useUndoStorage(memoryStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  await useDiagrams.getState().importModel(paymentsDrawing(), 'Payments')
})

const bindings = () => useDiagram.getState().model.decisionBindings

it('bind is one undo step, and undo after unbind brings back the exact record', () => {
  const { bindDecision, unbindDecision, undo, redo } = useDiagram.getState()
  bindDecision(bindingFor())
  expect(bindings()).toEqual([bindingFor()])
  undo()
  expect(bindings()).toBeUndefined()
  redo()
  expect(bindings()).toEqual([bindingFor()])
  unbindDecision('d1')
  expect(bindings()).toBeUndefined()
  undo()
  expect(bindings()).toEqual([bindingFor()])
})

it('binding the replacement of a superseded decision is one step that removes the old record', () => {
  useDiagram.getState().bindDecision(bindingFor())
  useDiagram.getState().bindDecision(bindingFor({ decisionId: 'd2' }), 'd1')
  expect(bindings()).toEqual([bindingFor({ decisionId: 'd2' })])
  useDiagram.getState().undo()
  expect(bindings()).toEqual([bindingFor()])
})

it('keeps the binding through a rename of the service and the database', () => {
  useDiagram.getState().bindDecision(bindingFor())
  useDiagram.getState().updateBlock('svc-payments', { name: 'Payments service' })
  useDiagram.getState().updateBlock('db-payments', { name: 'Payments store' })
  expect(bindings()).toEqual([bindingFor()])
})

it('never gives a new block the id of a database a binding still names', () => {
  useDiagram.getState().bindDecision(bindingFor({ databaseId: 'db1' }))
  const added = useDiagram.getState().addBlock('database', { x: 0, y: 0 })
  expect(added).not.toBe('db1')
})
