import { afterEach, beforeEach, expect, it } from 'vitest'
import { loadSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useUndoStorage } from '../state/undoKeeper.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { openDirectorySystem } from './openDirectorySystem.ts'

const ID = 'link000000000001'
const directory = () => useDirectorySearch.getState()
const toasts = () => useUi.getState().toasts

function pageStorage(): StorageLike {
  const items = new Map<string, string>()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key) }
}

let team: ReturnType<typeof listedSystems>
let storage: StorageLike
const find = async (words: string): Promise<DirectorySystem> => {
  await directory().search({ words, team: '' })
  return directory().found!.systems[0]!
}

beforeEach(async () => {
  storage = pageStorage()
  useDiagramStorage(storage)
  useUndoStorage(null)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  team = listedSystems()
  directory().keepFor(null)
  directory().keepFor(BEN)
  await team.list({ id: ID, title: 'Checkout', owner: 'Payments' })
  await useDiagrams.getState().create('My draft')
  useUi.setState({ library: true, toasts: [] })
})
afterEach(() => team.dispose())

it('opens at the block that matched, beside the diagrams already here', async () => {
  const before = loadSaved(storage).saved!.diagrams
  const system = await find('ledger')
  await openDirectorySystem(system, system.matches[0])

  expect(useDiagrams.getState().name).toBe('API, inside')
  expect(useUi.getState()).toMatchObject({ library: false, selected: { nodes: ['b0'] } })
  expect(toasts().at(-1)?.message).toContain('This is a copy of the published “Checkout”')
  const after = loadSaved(storage).saved!.diagrams
  for (const mine of before) expect(after.find((one) => one.id === mine.id)?.model).toEqual(mine.model)
})

it('opens at the Overview, and goes back to the result it came from', async () => {
  await openDirectorySystem(await find('checkout'))
  expect(useUi.getState()).toMatchObject({ library: false, overview: true })

  toasts().at(-1)?.action?.run()
  expect(useUi.getState().library).toBe(true)
  expect(directory().returnToId).toBe(ID)
})

it('says why a link that was stopped after the search does not open, and reads the results again', async () => {
  const system = await find('checkout')
  await team.stop(ID)
  const open = useDiagrams.getState().id
  await openDirectorySystem(system)

  expect(useDiagrams.getState().id).toBe(open)
  expect(useUi.getState().library).toBe(true)
  expect(toasts().at(-1)?.tone).toBe('error')
  expect(directory().found?.systems).toEqual([])
})
