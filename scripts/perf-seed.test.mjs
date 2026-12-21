import { describe, expect, it } from 'vitest'
import { parseSaved } from '../src/io/storage.ts'
import { treeProblems } from '../src/io/systems.ts'
import { CHILD_BLOCKS, CHILD_ID, HUB_ID, PARENT_BLOCKS, PARENT_ID, perfSaved } from './perf-seed.mjs'

describe('the 300-block system the perf run seeds', () => {
  it('is a current save parsed directly, with the parent and child linked and no migration written', () => {
    const writes = []
    const store = {
      getItem: () => null,
      setItem: (key) => void writes.push(key),
      removeItem: () => {},
    }
    const raw = JSON.stringify(perfSaved())
    const { saved, unreadable, error } = parseSaved(raw, store)

    expect(unreadable).toBeUndefined()
    expect(error).toBeUndefined()
    expect(saved?.version).toBe(3)
    expect(saved?.open).toBe(PARENT_ID)
    expect(saved?.prefs).toEqual({})
    expect(saved?.diagrams.map((diagram) => diagram.model.nodes.length)).toEqual([PARENT_BLOCKS, CHILD_BLOCKS])
    expect(saved?.diagrams.map((diagram) => diagram.viewport)).toEqual([{ x: -10, y: -10, zoom: 1 }, { x: -10, y: -10, zoom: 1 }])
    expect(saved?.diagrams.map((diagram) => Object.keys(diagram.model.layout).sort())).toEqual(
      saved?.diagrams.map((diagram) => diagram.model.nodes.map((node) => node.id).sort()),
    )
    expect(saved?.diagrams[0]).toMatchObject({ id: PARENT_ID, systemId: PARENT_ID, parent: null })
    expect(saved?.diagrams[1]).toMatchObject({ id: CHILD_ID, systemId: PARENT_ID, parent: { diagramId: PARENT_ID, blockId: HUB_ID } })
    expect(saved?.diagrams[0].model.nodes.find((node) => node.id === HUB_ID)?.opens).toBe(CHILD_ID)
    expect(saved?.systems).toEqual({ [PARENT_ID]: expect.objectContaining({ id: PARENT_ID, rootDiagramId: PARENT_ID }) })
    expect(saved?.lastOpenedSystemId).toBe(PARENT_ID)
    expect(treeProblems(saved)).toEqual([])
    expect(writes).toEqual([])
  })
})
