import { beforeEach, expect, it } from 'vitest'
import { summariesOf } from '../io/diagrams.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import type { ResourceMatch } from '../model/types.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUndoStorage } from './undoKeeper.ts'

const MATCH = { source: 'registry', environment: 'prod', resourceId: 'db-1', block: 'orders', name: 'Orders database', observedAt: '2026-12-24T08:00:00Z' }

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

let storage: StorageLike

beforeEach(() => {
  storage = memoryStorage()
  useDiagramStorage(storage)
  useUndoStorage(memoryStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
})

it('checks the matches of a detail diagram that was never opened before sharing it', async () => {
  const main = stored('main', 'Orders', [node('svc1', 'service')], { systemId: 'sys' })
  const inside = stored('inside', 'Inside', [], {
    systemId: 'sys',
    parent: { diagramId: 'main', blockId: 'svc1' },
    model: { ...model([node('orders', 'database')]), resourceMatches: [{ ...MATCH, attributes: { password: 'secret-value' } } as ResourceMatch] },
  })
  const saved = savedWith([main, inside], { systems: { sys: systemRecord('sys', 'Orders', 'main') } })
  saveSaved(saved, storage)
  await useDiagrams.getState().adopt({ id: 'main', name: 'Orders', viewport: null, listing: summariesOf(saved) })
  await useDiagram.getState().open(main.model)

  for (const includeEvidence of [false, true]) {
    const sent = useDiagrams.getState().toTeamJson(includeEvidence)
    expect(sent).toContain('db-1')
    expect(sent).not.toMatch(/secret-value|attributes/)
  }
})
