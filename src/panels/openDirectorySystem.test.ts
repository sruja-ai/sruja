import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shareFetchIs } from '../io/share.ts'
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

it('leaves a diagram alone that was opened while a stopped link was asked for', async () => {
  const system = await find('checkout')
  await team.stop(ID)
  const noAnswerYet = () => {}
  let answer: () => void = noAnswerYet
  shareFetchIs(async (input, init) => {
    if (String(input).endsWith(`/s/${ID}`)) await new Promise<void>((resolve) => (answer = resolve))
    return team.service.request(input, init)
  })
  const opening = openDirectorySystem(system, { diagram: 'top', block: 'b0', name: 'Orders API' })
  await vi.waitFor(() => expect(answer).not.toBe(noAnswerYet))
  await useDiagrams.getState().create('Another draft')
  const draft = useDiagrams.getState().id
  useUi.setState({ library: false, overview: false })
  answer()
  await opening

  expect(useDiagrams.getState().id).toBe(draft)
  expect(useUi.getState()).toMatchObject({ overview: false, selected: { nodes: [] } })
  expect(toasts().map((toast) => toast.message).join()).not.toContain('This is a copy')
})

it('does not open an earlier copy of a nested diagram that is no longer published', async () => {
  const system = await find('ledger')
  await openDirectorySystem(system, system.matches[0])
  const earlier = useDiagrams.getState().id
  await team.publish({ id: ID, title: 'Checkout', isNested: false })
  await openDirectorySystem(system, system.matches[0])

  expect(useDiagrams.getState().id).not.toBe(earlier)
  expect(useDiagrams.getState().name).toBe('Checkout (2)')
  expect(toasts().map((toast) => toast.message).join()).toContain('That diagram is no longer in the published system.')
})

it('does not open a nested diagram of another copy that came while this one was on its way', async () => {
  await team.list({ id: 'link000000000002', title: 'Billing' })
  const billing = await find('billing')
  const system = await find('checkout')
  await team.publish({ id: ID, title: 'Checkout', isNested: false })
  const nested = { diagram: 'in', block: 'b0', name: 'Ledger' }
  let isFirst = true
  shareFetchIs(async (input, init) => {
    if (isFirst && String(input).endsWith(`/s/${ID}`)) {
      isFirst = false
      await openDirectorySystem(billing, nested)
    }
    return team.service.request(input, init)
  })
  await openDirectorySystem(system, nested)
  expect(useDiagrams.getState().name).toBe('Checkout')
  expect(toasts().map((toast) => toast.message).join()).toContain('That diagram is no longer in the published system.')
})
