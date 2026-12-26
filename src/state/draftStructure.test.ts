import { expect, it } from 'vitest'
import { loadSaved, saveSaved, type StorageLike } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage, write } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetSteps, stepBackAny } from './structural.ts'
import { useUi } from './ui.ts'
import { draftStructureProblem } from './draftStructure.ts'

it('keeps a saved child through a refused removal, a later edit, undo and reload', async () => {
  const entries = new Map<string, string>()
  const storage: StorageLike = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: key => void entries.delete(key),
  }
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  forgetSteps()
  const top = stored('top', 'Payments', [node('api', 'service')], { systemId: 's' })
  const child = stored('inside', 'API internals', [node('worker', 'service')], {
    systemId: 's', parent: { diagramId: 'top', blockId: 'api' },
  })
  const saved = savedWith([top, child], { systems: { s: systemRecord('s', 'Payments', 'top') }, open: 'top' })
  saveSaved(saved, storage)
  useDiagrams.getState().adopt({ id: 'top', name: top.name, viewport: null, listing: [top, child] })
  useDiagram.getState().openReady(top.model)
  const state = useDiagram.getState()
  expect(state.commitDraft(top.model, model([]))).toBe(false)
  expect(useUi.getState().toasts.at(-1)?.message).toContain('API internals')
  expect(useDiagram.getState().history.past).toHaveLength(0)
  expect(useDiagram.getState().model).toBe(top.model)
  const edit = { ...top.model, nodes: [{ ...top.model.nodes[0]!, name: 'Orders' }] }
  expect(state.commitDraft(top.model, edit)).toBe(true)
  const save = () => write({ ...saved, diagrams: loadSaved(storage).saved!.diagrams.map(d =>
    d.id === 'top' ? { ...d, model: useDiagram.getState().model } : d) })
  expect(save()).toBe(true)
  await stepBackAny()
  expect(save()).toBe(true)
  const reloaded = loadSaved(storage).saved!
  expect(reloaded.diagrams.find(d => d.id === 'inside')?.model.nodes[0]?.id).toBe('worker')
  expect(reloaded.diagrams.find(d => d.id === 'top')?.model.nodes[0]?.name).toBe('api')
})

it('refuses a changed inside, new diagram links and lost named views', () => {
  const api = { ...node('api', 'service'), opens: 'old', views: [{ label: 'Ops', diagram: 'ops' }] }
  for (const next of [{ ...api, opens: 'other' }, { ...api, opens: undefined }, { ...api, views: [] }]) {
    expect(draftStructureProblem(model([api]), model([next]))).toContain('canvas')
  }
  expect(draftStructureProblem(model([]), model([api]))).toContain('canvas')
})
