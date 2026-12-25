import { beforeEach, expect, it, vi } from 'vitest'
import { packRegistry } from '../packs/appRegistry.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { restore } from './startup.ts'
import { SaveChangedError } from './startupStorage.ts'
import { BACKUP_PREFIX, MIGRATED_FLAG, PREVIOUS_KEY, STORAGE_KEY, UNREADABLE_KEY, dismissMigrationReport, loadSaved, parseSaved, serializeSaved } from './storage.ts'
import type { Saved, StorageLike } from './storage.ts'

const alpha = stored('alpha', 'Alpha', [node('a', 'service')])
const beta = stored('beta', 'Beta', [node('b', 'service')])
const gamma = stored('gamma', 'Gamma', [node('c', 'service')])

function kept(saved: Saved, quota = Infinity) {
  const raw = serializeSaved(saved)
  const bytes = new Map([[STORAGE_KEY, raw], [PREVIOUS_KEY, raw]])
  const storage: StorageLike = {
    getItem: (key) => bytes.get(key) ?? null,
    setItem: (key, value) => {
      const size = [...bytes].reduce((sum, [name, text]) => name === key ? sum : sum + text.length, value.length)
      if (size > quota) throw new Error('Quota exceeded')
      bytes.set(key, value)
    },
    removeItem: (key) => void bytes.delete(key),
  }
  return { raw, bytes, storage }
}

beforeEach(() => {
  vi.restoreAllMocks()
  useUi.setState({ toasts: [] })
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
})

it('does not set aside a failed diagram when there is no space to keep its copy', async () => {
  const saved = savedWith([alpha, beta, gamma].map((diagram) => ({
    ...diagram, model: { ...diagram.model, nodes: diagram.model.nodes.map((block) => ({ ...block, notes: 'x'.repeat(600_000) })) },
  })))
  const { bytes, storage } = kept(saved, 5_200_000)
  const before = new Map(bytes)
  vi.spyOn(useDiagram.getState(), 'open').mockRejectedValueOnce(new Error('out of memory'))

  const result = await restore(storage)

  expect(result).toMatchObject({ id: 'beta' })
  expect(result.listing.map(({ id }) => id)).toEqual(['alpha', 'beta', 'gamma'])
  expect(useUi.getState().toasts[0]?.message).toContain('left in storage')
  expect([...bytes.keys()]).toEqual([...before.keys()])
  expect(bytes.get(STORAGE_KEY) === before.get(STORAGE_KEY)).toBe(true)
  expect(bytes.get(PREVIOUS_KEY) === before.get(PREVIOUS_KEY)).toBe(true)
})

it('keeps a legacy list intact if neither the recovery stash nor the migration backup fits', async () => {
  const saved = savedWith([alpha, beta])
  const legacy = JSON.stringify({ ...saved, version: 2 })
  const { bytes, storage } = kept(saved, legacy.length * 2)
  bytes.set(STORAGE_KEY, legacy)
  bytes.set(PREVIOUS_KEY, legacy)
  const before = new Map(bytes)
  vi.spyOn(useDiagram.getState(), 'open').mockRejectedValueOnce(new Error('out of memory'))

  await expect(restore(storage)).rejects.toThrow('could not be gathered into systems')

  expect(bytes).toEqual(before)
})

it('restores all three keys when the recovery stash fits but the previous save exceeds quota', async () => {
  const { raw, bytes, storage } = kept(savedWith([alpha, beta]), 5_200_000)
  bytes.set(STORAGE_KEY, raw.padEnd(1_800_000))
  bytes.set(PREVIOUS_KEY, serializeSaved(savedWith([alpha])).padEnd(200_000))
  bytes.set(UNREADABLE_KEY, serializeSaved(savedWith([gamma])).padEnd(1_500_000))
  const before = new Map(bytes)
  const write = vi.spyOn(storage, 'setItem')
  vi.spyOn(useDiagram.getState(), 'open').mockRejectedValueOnce(new Error('out of memory'))

  await expect(restore(storage)).rejects.toThrow()

  expect(write.mock.calls.slice(0, 2).map(([key]) => key)).toEqual([UNREADABLE_KEY, PREVIOUS_KEY])
  expect(write.mock.results.slice(0, 2).map(({ type }) => type)).toEqual(['return', 'throw'])
  expect([...bytes.keys()]).toEqual([...before.keys()])
  for (const [key, value] of before) {
    expect(bytes.get(key) === value, key).toBe(true)
  }
})

it('restores the previous save and removes a new stash when the primary write is refused', async () => {
  const { bytes, storage } = kept(savedWith([alpha, beta]))
  bytes.set(PREVIOUS_KEY, serializeSaved(savedWith([gamma])))
  const before = new Map(bytes)
  const setItem = storage.setItem
  vi.spyOn(storage, 'setItem')
    .mockImplementationOnce(setItem)
    .mockImplementationOnce(setItem)
    .mockImplementationOnce(() => { throw new Error('Primary write refused') })
  vi.spyOn(useDiagram.getState(), 'open').mockRejectedValueOnce(new Error('out of memory'))

  await expect(restore(storage)).rejects.toThrow()

  expect(bytes).toEqual(before)
})

it('opens a blank workspace when unreadable primary text cannot replace an older stash with blocks', async () => {
  const { bytes, storage } = kept(savedWith([gamma]))
  const stash = serializeSaved(savedWith([alpha, beta]))
  const previous = bytes.get(PREVIOUS_KEY)
  bytes.set(STORAGE_KEY, '{not json')
  bytes.set(UNREADABLE_KEY, stash)

  await expect(restore(storage)).resolves.toMatchObject({ name: 'Untitled system overview' })

  expect(parseSaved(bytes.get(STORAGE_KEY) ?? null).saved?.diagrams[0]?.model.nodes).toEqual([])
  expect(bytes.get(UNREADABLE_KEY)).toBe(stash)
  expect(bytes.get(PREVIOUS_KEY)).toBe(previous)
  expect(useUi.getState().toasts[0]?.message).toContain('earlier unreadable copy is still kept')
})

it('keeps a newer primary written while checking the previous save before unreadable recovery', async () => {
  const { bytes, storage } = kept(savedWith([gamma]))
  bytes.set(STORAGE_KEY, '{not json')
  bytes.set(UNREADABLE_KEY, serializeSaved(savedWith([alpha])))
  const before = new Map(bytes)
  const newer = serializeSaved(savedWith([beta]))
  const activeFor = packRegistry.activeFor.bind(packRegistry)
  vi.spyOn(packRegistry, 'activeFor').mockImplementationOnce((listed) => {
    bytes.set(STORAGE_KEY, newer)
    return activeFor(listed)
  })

  await expect(restore(storage)).resolves.toMatchObject({ id: 'beta' })

  expect(bytes).toEqual(before.set(STORAGE_KEY, newer))
  expect(useUi.getState().toasts).toEqual([])
})

it('opens a blank workspace without replacing a stash with blocks when an empty diagram is invalid', async () => {
  const empty = stored('empty', 'Empty', [])
  const { raw, bytes, storage } = kept(savedWith([empty], { prefs: { theme: 'dark' } }))
  bytes.set(STORAGE_KEY, raw.replace('"model":{"version":1', '"model":{"version":99'))
  const stash = serializeSaved(savedWith([alpha, beta]))
  bytes.set(UNREADABLE_KEY, stash)

  await expect(restore(storage)).resolves.toMatchObject({ name: 'Untitled system overview', prefs: { theme: 'dark' } })

  expect(parseSaved(bytes.get(STORAGE_KEY) ?? null).saved?.diagrams[0]?.model.nodes).toEqual([])
  expect(bytes.get(UNREADABLE_KEY)).toBe(stash)
  expect(bytes.get(PREVIOUS_KEY)).toBe(raw)
  expect(useUi.getState().toasts[0]?.message).toContain('empty diagram')
})

it.each([false, true])('backs up an invalid empty legacy save before replacing it (backup refused: %s)', async (refuseBackup) => {
  const empty = stored('empty', 'Named legacy diagram', [])
  const saved = savedWith([empty], { prefs: { theme: 'dark' } })
  const legacy = JSON.stringify({ ...saved, version: 2, diagrams: [{ ...empty, model: { ...empty.model, version: 99 } }] })
  const { bytes, storage } = kept(savedWith([alpha]))
  bytes.set(STORAGE_KEY, legacy)
  bytes.set(UNREADABLE_KEY, serializeSaved(savedWith([beta])))
  const before = new Map(bytes)
  const setItem = storage.setItem
  const write = vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
    if (refuseBackup && key.startsWith(BACKUP_PREFIX)) throw new Error('Quota exceeded')
    setItem(key, value)
  })

  if (refuseBackup) {
    await expect(restore(storage)).rejects.toThrow('could not be gathered into systems')
    expect(bytes).toEqual(before)
  } else {
    await expect(restore(storage)).resolves.toMatchObject({ name: 'Untitled system overview', prefs: { theme: 'dark' } })
    const [firstKey, firstValue] = write.mock.calls[0] ?? []
    expect(firstKey?.startsWith(BACKUP_PREFIX)).toBe(true)
    expect(firstValue).toBe(legacy)
    expect(bytes.has(MIGRATED_FLAG)).toBe(false)
    expect(parseSaved(bytes.get(STORAGE_KEY) ?? null).saved?.diagrams[0]?.model.nodes).toEqual([])
  }
})

it('keeps the original empty legacy save after dismissing a migration report prepared by an earlier read', async () => {
  const empty = stored('empty', 'Named legacy diagram', [])
  const legacy = JSON.stringify({ ...savedWith([empty]), version: 2, diagrams: [{ ...empty, model: { ...empty.model, version: 99 } }] })
  const { bytes, storage } = kept(savedWith([alpha]))
  bytes.set(STORAGE_KEY, legacy)
  vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
  loadSaved(storage)
  expect(bytes.has(MIGRATED_FLAG)).toBe(true)

  await expect(restore(storage)).resolves.toMatchObject({ name: 'Untitled system overview' })
  dismissMigrationReport(storage)

  expect([...bytes].filter(([key]) => key.startsWith(BACKUP_PREFIX)).map(([, value]) => value)).toEqual([legacy])
})

it('writes the surviving list once and keeps every original diagram in the earlier save', async () => {
  const { raw, bytes, storage } = kept(savedWith([alpha, beta, gamma]))
  const write = vi.spyOn(storage, 'setItem')
  vi.spyOn(useDiagram.getState(), 'open')
    .mockRejectedValueOnce(new Error('could not open Alpha'))
    .mockRejectedValueOnce(new Error('could not open Beta'))

  await expect(restore(storage)).resolves.toMatchObject({ id: 'gamma' })

  expect(write.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(1)
  expect(bytes.get(PREVIOUS_KEY)).toBe(raw)
  expect(bytes.get(UNREADABLE_KEY)).toBe(raw)
  expect(parseSaved(bytes.get(STORAGE_KEY) ?? null).saved?.diagrams.map(({ id }) => id)).toEqual(['gamma'])
})

it('keeps a system tree readable on a second restore after its root fails to open', async () => {
  const root = { ...alpha, systemId: 'first' }
  const child = { ...beta, systemId: 'first', parent: { diagramId: root.id, blockId: 'a' } }
  const other = { ...gamma, systemId: 'second' }
  const { storage } = kept(savedWith([root, child, other], {
    systems: { first: systemRecord('first', 'First', root.id), second: systemRecord('second', 'Second', other.id) },
  }))
  vi.spyOn(useDiagram.getState(), 'open').mockRejectedValueOnce(new Error('out of memory'))

  await restore(storage).catch(() => null)
  const persisted = storage.getItem(STORAGE_KEY)
  const reloaded = kept(savedWith([])).storage
  if (persisted !== null) reloaded.setItem(STORAGE_KEY, persisted)
  const result = await restore(reloaded)

  expect(result.listing.map(({ id }) => id)).toEqual(['alpha', 'beta', 'gamma'])
  expect(reloaded.getItem(STORAGE_KEY)).toBe(persisted)
})

/** Has another tab write each of `saves` in turn, one every time startup checks a diagram. */
function saveDuringCheck(bytes: Map<string, string>, saves: string[]) {
  const activeFor = packRegistry.activeFor.bind(packRegistry)
  return vi.spyOn(packRegistry, 'activeFor').mockImplementation((listed) => {
    const next = saves.shift()
    if (next !== undefined) bytes.set(STORAGE_KEY, next)
    return activeFor(listed)
  })
}

it('opens the newer save another tab wrote while startup was checking a diagram', async () => {
  const { bytes, storage } = kept(savedWith([alpha]))
  const newer = serializeSaved(savedWith([{ ...alpha, name: 'Renamed in another tab' }]))
  saveDuringCheck(bytes, [newer])

  await expect(restore(storage)).resolves.toMatchObject({ id: 'alpha', name: 'Renamed in another tab' })

  expect(bytes.get(STORAGE_KEY)).toBe(newer)
})

it('shows no warning of an older save that another tab replaced while it opened', async () => {
  const unreadable = { ...alpha, model: { ...alpha.model, blockShapes: 'not a map' } } as unknown as typeof alpha
  const warned = kept(savedWith([unreadable]))
  await restore(warned.storage)
  expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual(['"Alpha" opened with 1 warning.'])
  useUi.setState({ toasts: [] })
  const { bytes, storage } = kept(savedWith([unreadable]))
  saveDuringCheck(bytes, [serializeSaved(savedWith([alpha]))])

  await expect(restore(storage)).resolves.toMatchObject({ id: 'alpha' })

  expect(useUi.getState().toasts).toEqual([])
})

it('opens the newer save without setting aside a diagram that failed to open from the older one', async () => {
  const { bytes, storage } = kept(savedWith([alpha, beta]))
  const newer = serializeSaved(savedWith([alpha, beta, gamma], { open: 'gamma' }))
  vi.spyOn(useDiagram.getState(), 'open').mockImplementationOnce(async () => {
    bytes.set(STORAGE_KEY, newer)
    throw new Error('out of memory')
  })

  await expect(restore(storage)).resolves.toMatchObject({ id: 'gamma' })

  expect(bytes.get(STORAGE_KEY)).toBe(newer)
  expect(bytes.has(UNREADABLE_KEY)).toBe(false)
  expect(useUi.getState().toasts).toEqual([])
})

it('gives up after three new tries when the save keeps changing, and writes nothing over it', async () => {
  const { bytes, storage } = kept(savedWith([alpha]))
  saveDuringCheck(bytes, Array.from({ length: 20 }, (_, index) => serializeSaved(savedWith([{ ...alpha, name: `Save ${index}` }]))))
  const read = vi.spyOn(storage, 'getItem')
  const write = vi.spyOn(storage, 'setItem')

  await expect(restore(storage)).rejects.toBeInstanceOf(SaveChangedError)

  // Each of the four tries reads the save once to open it and once to confirm it.
  expect(read.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(8)
  expect(write).not.toHaveBeenCalled()
})

it('leaves no diagram of the older save on screen when the newer save cannot be read', async () => {
  const { bytes, storage } = kept(savedWith([alpha]))
  saveDuringCheck(bytes, ['{not json'])

  await expect(restore(storage)).resolves.toMatchObject({ name: 'Untitled system overview' })

  expect(useDiagram.getState().model.nodes).toEqual([])
  expect(bytes.get(UNREADABLE_KEY)).toBe('{not json')
})
