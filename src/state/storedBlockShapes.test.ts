import { beforeEach, expect, it } from 'vitest'
import { summariesOf } from '../io/diagrams.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import type { BlockShapes } from '../model/blockShapes.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { keepUndo, keptUndo, useUndoStorage } from './undoKeeper.ts'

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

const LEDGER = { type: '0', label: 'Ledger', colour: '#0e9f8a', category: 'Data', extends: 'database' }

beforeEach(() => {
  useUndoStorage(memoryStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ toasts: [] })
})

it.each([
  { shapes: ['pill'], kept: undefined, told: true },
  { shapes: { 0: { future: true } }, kept: { 0: { future: true } }, told: false },
])('opens a diagram this browser kept with the shapes $shapes', async ({ shapes, kept, told }) => {
  const storage = memoryStorage()
  useDiagramStorage(storage)
  const main = stored('main', 'Orders', [node('svc1', 'service')], { systemId: 'sys' })
  const inside = stored('inside', 'Inside', [], {
    systemId: 'sys',
    parent: { diagramId: 'main', blockId: 'svc1' },
    model: { ...model([node('ledger', '0')]), blocks: [LEDGER], blockShapes: shapes as unknown as BlockShapes },
  })
  const saved = savedWith([main, inside], { systems: { sys: systemRecord('sys', 'Orders', 'main') } })
  saveSaved(saved, storage)
  await useDiagrams.getState().adopt({ id: 'main', name: 'Orders', viewport: null, listing: summariesOf(saved) })
  await useDiagram.getState().open(main.model)

  await useDiagrams.getState().open('inside')

  expect(useDiagrams.getState().id).toBe('inside')
  expect(useDiagram.getState().model.blockShapes).toEqual(kept)
  expect(useUi.getState().toasts.some((toast) => JSON.stringify(toast).includes('blockShapes'))).toBe(told)
})

it('leaves shapes that are not a map out of the undo steps a tab kept, and keeps the steps', () => {
  const drawn = { ...model([node('ledger', '0')]), blocks: [LEDGER] }
  const unreadable = { ...drawn, blockShapes: ['pill'] as unknown as BlockShapes }
  const readable = { ...drawn, blockShapes: { 0: { future: true } } }
  keepUndo('main', { past: [unreadable, readable], future: [] }, drawn)

  expect(keptUndo('main', drawn).past).toEqual([drawn, readable])
})
