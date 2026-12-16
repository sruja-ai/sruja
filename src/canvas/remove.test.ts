import { beforeEach, describe, expect, it } from 'vitest'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { stored, systemRecord, savedWith } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { requestRemoval } from './remove.ts'

/* A group with a database inside it, and a service outside. */
beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ removing: null, deleting: null })
  const diagram = useDiagram.getState()
  diagram.addBlock('group', { x: 200, y: 100 })
  diagram.addBlock('database', { x: 300, y: 200 })
  diagram.addBlock('service', { x: 0, y: 0 })
})

const ids = () => useDiagram.getState().model.nodes.map((block) => block.id)

describe('requestRemoval', () => {
  it('removes at once when nothing named is a group with blocks inside it', () => {
    requestRemoval(['svc1'], [])

    expect(ids()).toEqual(['grp1', 'db1'])
    expect(useUi.getState().removing).toBeNull()
  })

  it('asks about a group with blocks inside it before anything is removed, and changes nothing until then', () => {
    requestRemoval(['grp1'], ['e1'])

    expect(useUi.getState().removing).toEqual({ nodes: ['grp1'], edges: ['e1'] })
    expect(ids()).toEqual(['grp1', 'db1', 'svc1'])
  })

  it('does not ask about a group that is empty', () => {
    useDiagram.getState().addBlock('group', { x: 1200, y: 1000 })

    requestRemoval(['grp2'], [])

    expect(ids()).toEqual(['grp1', 'db1', 'svc1'])
    expect(useUi.getState().removing).toBeNull()
  })

  it('asks when such a group is one of several things named', () => {
    requestRemoval(['svc1', 'grp1', 'db1'], [])

    expect(useUi.getState().removing).toEqual({ nodes: ['svc1', 'grp1', 'db1'], edges: [] })
  })
})

describe('requestRemoval and the insides of blocks', () => {
  /** The group, the database and the service kept, with the service holding an inside. */
  beforeEach(() => {
    const storage: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    const entries = new Map<string, string>()
    useDiagramStorage(storage)
    const system = systemRecord('s1', 'Payments', 'r')
    const r = stored('r', 'Payments overview', useDiagram.getState().model.nodes, { systemId: 's1' })
    const c1 = stored('c1', 'svc1, inside', [node0()], { systemId: 's1', parent: { diagramId: 'r', blockId: 'svc1' } })
    saveSaved(savedWith([r, c1], { systems: { s1: system }, open: 'r' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'r', name: 'Payments overview', viewport: null, listing: [{ id: 'r', name: 'Payments overview', savedAt: 1 }, { id: 'c1', name: 'svc1, inside', savedAt: 2 }] })
    useUi.setState({ viewOnly: false, presenting: null, deleting: null })
  })

  const node0 = () => ({ id: 'x', type: 'service', name: 'x', props: {} })

  it('asks, with the count, when a block with an inside is named', () => {
    requestRemoval(['svc1'], [])

    expect(useUi.getState().deleting).toEqual({ kind: 'blocks', blocks: [{ id: 'svc1', name: 'Service 1' }], diagrams: 1 })
    expect(useDiagram.getState().model.nodes).toHaveLength(3)
  })

  it('one ask covers a whole selection, however many insides ride with it', () => {
    requestRemoval(['svc1', 'db1'], [])

    expect(useUi.getState().deleting).toEqual({ kind: 'blocks', blocks: [{ id: 'svc1', name: 'Service 1' }], diagrams: 1 })
  })

  it('removes a plain block at once, as it always did', () => {
    requestRemoval(['db1'], [])

    expect(useDiagram.getState().model.nodes.map((block) => block.id)).toEqual(['grp1', 'svc1'])
    expect(useUi.getState().deleting).toBeNull()
  })

  it('a cut of a block with an inside copies instead, and the block stays', () => {
    requestRemoval(['svc1'], [], { cutting: true })

    // The block is still on the canvas, no ask stands, and the word is said.
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'svc1')).toBe(true)
    expect(useUi.getState().deleting).toBeNull()
    expect(useUi.getState().toasts.some((toast) => toast.message.includes('cannot be cut'))).toBe(true)
  })

  it('nothing at all while the diagram is only looked at', () => {
    useUi.setState({ viewOnly: true })

    requestRemoval(['svc1'], [])

    expect(useUi.getState().deleting).toBeNull()
    expect(useDiagram.getState().model.nodes).toHaveLength(3)
  })
})
