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
  // Where the link of a copy is recorded and read.
  vi.stubGlobal('localStorage', storage)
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
afterEach(() => {
  team.dispose()
  vi.unstubAllGlobals()
})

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
    if (String(input).endsWith(`/s/${ID}?view=portfolio`)) await new Promise<void>((resolve) => (answer = resolve))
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

it('says a block’s diagram is no longer published when there is no copy to go to', async () => {
  const system = await find('ledger')
  await team.publish({ id: ID, title: 'Checkout', isNested: false })
  await openDirectorySystem(system, system.matches[0])

  expect(useDiagrams.getState().name).toBe('Checkout')
  expect(toasts().map((toast) => toast.message).join()).toContain('That diagram is no longer in the published system.')
})

const kept = () => loadSaved(storage).saved!.diagrams

it('goes to the copy already here, as it was left, and names its version', async () => {
  const system = await find('checkout')
  await openDirectorySystem(system)
  const copy = useDiagrams.getState().id
  useDiagram.getState().addBlock('service', { x: 400, y: 0 })
  await useDiagrams.getState().create('Another draft')
  await team.publish({ id: ID, title: 'Checkout', inside: 'Accounts' })
  const before = kept()
  useUi.setState({ library: true, toasts: [] })
  await openDirectorySystem(await find('checkout'))

  expect(useDiagrams.getState().id).toBe(copy)
  expect(useDiagram.getState().model.nodes).toHaveLength(2)
  expect(kept().map((one) => one.id)).toEqual(before.map((one) => one.id))
  expect(useUi.getState()).toMatchObject({ library: false, overview: true })
  expect(toasts().at(-1)?.message).toBe('This is the copy of “Checkout” you already have, from version 1.')
  toasts().at(-1)?.action?.run()
  expect(useUi.getState().library).toBe(true)
  expect(directory().returnToId).toBe(ID)
})

it('goes to a block in a nested diagram of the copy, though a newer copy of another link has the same file ids', async () => {
  await team.list({ id: 'link000000000002', title: 'Billing', inside: 'Invoices' })
  const system = await find('ledger')
  await openDirectorySystem(system, system.matches[0])
  const nested = useDiagrams.getState().id
  await openDirectorySystem(await find('invoices'), directory().found!.systems[0]!.matches[0])
  await openDirectorySystem(await find('ledger'), system.matches[0])

  expect(useDiagrams.getState().id).toBe(nested)
  expect(useUi.getState()).toMatchObject({ library: false, overview: false, selected: { nodes: ['b0'] } })
})

it('goes to the Overview of the copy when the block is not in it', async () => {
  await openDirectorySystem(await find('checkout'))
  const copy = useDiagrams.getState().id
  await team.publish({ id: ID, title: 'Checkout', inside: 'Accounts' })
  const system = await find('checkout')
  await openDirectorySystem(system, { diagram: 'in', block: 'b9', name: 'Accounts' })

  expect(useDiagrams.getState().id).toBe(copy)
  expect(useUi.getState()).toMatchObject({ overview: true, selected: { nodes: [] } })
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
