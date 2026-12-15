import { describe, expect, it } from 'vitest'
import { adoptFileIds, fileIdOf, localIdOf, useDiagrams, useDiagramStorage, createDiagramsState } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { saveOpen } from './saving.ts'
import { systemsOf } from '../io/systemMap.ts'
import { loadSaved, saveSaved, DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const diagram = (id: string, name: string, nodes: ReturnType<typeof model>['nodes']): StoredDiagram => ({
  id,
  name,
  model: model(nodes),
  viewport: DEFAULT_VIEWPORT,
  savedAt: 1,
})

describe('what the review of the system map found', () => {
  it('keeps the recent list when the diagram is saved', () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    const saved: Saved = {
      version: 2,
      open: 'd1',
      prefs: { recentDiagrams: ['d1', 'd2'], seenDiagrams: ['d1'] },
      diagrams: [diagram('d1', 'Lake', [node('a', 'service')])],
    }
    saveSaved(saved, storage)
    useDiagrams.setState({ id: 'd1', name: 'Lake', viewport: null, listing: [], trail: [] })

    saveOpen({ model: model([node('a', 'service'), node('b', 'database')]), viewport: null, prefs: { theme: 'dark' } }, storage)

    const after = loadSaved(storage).saved!
    expect(after.prefs.recentDiagrams).toEqual(['d1', 'd2'])
    expect(after.prefs.seenDiagrams).toEqual(['d1'])
    expect(after.prefs.theme).toBe('dark')
  })

  it('lists each diagram once when two open each other', () => {
    const diagrams = [
      diagram('a', 'A', [{ ...node('x', 'service'), opens: 'b' }]),
      diagram('b', 'B', [{ ...node('y', 'service'), opens: 'a' }]),
    ]

    const groups = systemsOf(diagrams)

    expect(groups).toHaveLength(1)
    expect(groups[0]!.members.map((one) => one.id).sort()).toEqual(['a', 'b'])
  })

  it('names a diagram in a link by the id it has in the file that was opened', async () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)

    await useDiagrams.getState().importFile(
      new File(
        [
          JSON.stringify({
            diagrams: [
              { id: 'file-top', name: 'Top', model: { version: 1, nodes: [{ id: 'api', type: 'service', name: 'Orders API', props: {} }], edges: [], layout: {} } },
              { id: 'file-leaf', name: 'Leaf', model: { version: 1, nodes: [{ id: 'db', type: 'database', name: 'Orders store', props: {} }], edges: [], layout: {} } },
            ],
          }),
        ],
        'system.json',
        { type: 'application/json' },
      ),
    )

    const local = useDiagrams.getState().id
    expect(local).not.toBe('file-top')
    // The link says the file's id; opening it finds the diagram this browser gave it.
    expect(fileIdOf(local)).toBe('file-top')
    expect(localIdOf('file-top')).toBe(local)
    expect(localIdOf('file-leaf')).not.toBe('file-leaf')
  })
})

describe('after a reload', () => {
  it('brings the file-id map back, so a link to here still names the id in the file', () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    saveSaved(
      {
        version: 2,
        open: 'local-1',
        prefs: { fileIds: { 'file-top': 'local-1', 'file-leaf': 'local-2' } },
        diagrams: [diagram('local-1', 'Top', [node('a', 'service')])],
      },
      storage,
    )

    adoptFileIds(loadSaved(storage).saved!)

    expect(fileIdOf('local-1')).toBe('file-top')
    expect(localIdOf('file-leaf')).toBe('local-2')
    expect(fileIdOf('unknown')).toBe('unknown')
  })
})

describe('a system opened from a share', () => {
  it('keeps the file-id map in the save that is written, so a reload still names the file ids', async () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)

    await useDiagrams.getState().importFile(
      new File(
        [
          JSON.stringify({
            diagrams: [
              { id: 'file-top', name: 'Top', model: { version: 1, nodes: [{ id: 'api', type: 'service', name: 'Orders API', props: {} }], edges: [], layout: {} } },
              { id: 'file-leaf', name: 'Leaf', model: { version: 1, nodes: [{ id: 'db', type: 'database', name: 'Orders store', props: {} }], edges: [], layout: {} } },
            ],
          }),
        ],
        'shared.json',
        { type: 'application/json' },
      ),
    )

    // What is kept now must already carry the map: `show` writes the whole save.
    const kept = loadSaved(storage).saved!
    expect(kept.prefs.fileIds).toMatchObject({ 'file-top': useDiagrams.getState().id })
    adoptFileIds(kept)
    expect(fileIdOf(useDiagrams.getState().id)).toBe('file-top')
  })
})
