import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileOf } from '../io/files/links.ts'
import { localFileProvider } from '../io/files/localFile.ts'
import type { FileHandle } from '../io/files/localFile.ts'
import { useProviders } from '../io/files/providers.ts'
import { importDiagram } from '../io/importExport.ts'
import { STORAGE_KEY } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { UNDO_KEY, useUndoStorage } from './undoKeeper.ts'

/* The two ways a file comes in: Open, which links the diagram to the file and saves back to it, and Import, which reads a copy. */

/** A diagram with `count` block types, one block using the first and one the last. */
const defining = (count: number) => ({
  ...model([node('one', 'own1'), node('last', `own${count}`)]),
  blocks: Array.from({ length: count }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' })),
})

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

/** A file on this computer: what it holds, and the handle the browser gives for it. */
function fileOnDisk(name: string, value: object) {
  const file = { text: JSON.stringify(value), writes: 0 }
  const handle: FileHandle = {
    name,
    getFile: async () => ({ name, lastModified: file.writes, text: async () => file.text }) as unknown as File,
    createWritable: async () => ({
      write: async (text) => {
        file.text = text
        file.writes += 1
      },
      close: async () => undefined,
    }),
  }
  return { file, handle }
}

const now = () => useDiagrams.getState()
const picked = vi.fn<() => Promise<FileHandle[]>>()
let storage: StorageLike
let tab: StorageLike

const autosave = () => saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} as Parameters<typeof saveOpen>[0]['prefs'] }, storage)

const ways = {
  Open: (handle: FileHandle) => {
    picked.mockResolvedValueOnce([handle])
    return now().openRemote('local')
  },
  Import: async (handle: FileHandle) => now().importFile(await handle.getFile()),
}

beforeEach(() => {
  picked.mockReset()
  useUi.getState().clearToasts()
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  tab = fakeStorage()
  useDiagramStorage(storage)
  useUndoStorage(tab)
  useDiagrams.setState(createDiagramsState(), true)
  useProviders([localFileProvider({ showOpenFilePicker: picked, showSaveFilePicker: async () => Promise.reject(new Error('not asked for')) })])
})

afterEach(() => useProviders(null))

describe.each(['Open', 'Import'] as const)('%s of a file that defines block types', (way) => {
  it.each([21, 27])('refuses %i types, keeps everything as it was, and never saves over the refused file', async (count) => {
    const work = fileOnDisk('work.json', model([node('svc1', 'service')]))
    await ways.Open(work.handle)
    useDiagram.getState().addBlock('database', { x: 300, y: 0 })
    autosave()
    const state = () => [now().id, now().file, now().listing, fileOf(now().id, storage), useDiagram.getState().model, useDiagram.getState().history, storage.getItem(STORAGE_KEY), tab.getItem(UNDO_KEY)]
    const before = state()
    const refused = fileOnDisk('archive.json', defining(count))
    const source = refused.file.text
    useUi.getState().clearToasts()

    expect(await ways[way](refused.handle)).toBe(false)

    expect(state()).toEqual(before)
    const [toast] = useUi.getState().toasts
    expect(toast?.detail).toContain(`${count} custom block types`)
    for (let at = 21; at <= count; at += 1) expect(toast?.detail).toContain(`Own ${at} (own${at}), ${at === count ? 'used by 1 block' : 'not used'}`)
    expect(toast?.returnFocusTo).toEqual(expect.any(String))

    // The next save goes to the file that was open, and nothing is written to the refused one.
    useDiagram.getState().addBlock('cache', { x: 600, y: 0 })
    autosave()
    expect(await now().save()).toBe(true)
    expect(work.file.writes).toBe(1)
    expect(refused.file).toEqual({ text: source, writes: 0 })
  })

  it('opens twenty types, and every type and use is there after saving and opening again', async () => {
    const corrected = fileOnDisk('archive.json', defining(20))
    expect(await ways[way](corrected.handle)).toBe(true)
    expect(now().file?.name).toBe(way === 'Open' ? 'archive.json' : undefined)

    autosave()
    const kept = JSON.parse(storage.getItem(STORAGE_KEY)!) as { diagrams: { model: object }[] }
    const texts = [JSON.stringify(kept.diagrams[0]!.model)]
    if (way === 'Open') {
      useDiagram.getState().updateBlock('one', { name: 'Renamed' })
      expect(await now().save()).toBe(true)
      expect(corrected.file.writes).toBe(1)
      texts.push(corrected.file.text)
    }
    for (const text of texts) {
      const again = await importDiagram(text)
      expect(again.ok && again.model.blocks).toEqual(defining(20).blocks)
      expect(again.ok && again.model.nodes.map((one) => one.type)).toEqual(['own1', 'own20'])
    }
  })
})
