import { beforeEach, describe, expect, it } from 'vitest'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { stored, systemRecord, savedWith } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { requestRemoval, requestRemoveBlockType, requestUngroup } from './remove.ts'
import { loadSaved } from '../io/storage.ts'
import { treeProblems } from '../io/systems.ts'
import { stepBackAny } from '../state/structural.ts'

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

/** A lone block for the inside of a kept diagram. */
const node0 = () => ({ id: 'x', type: 'service', name: 'x', props: {} })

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

  it('asks, with the count, when a block with an inside is named', () => {
    requestRemoval(['svc1'], [])

    expect(useUi.getState().deleting).toEqual({ kind: 'blocks', blocks: [{ id: 'svc1', name: 'Service 1' }], edges: [], diagrams: 1 })
    expect(useDiagram.getState().model.nodes).toHaveLength(3)
  })

  it('the ask counts the named views a block carries beside its inside, what the removal really takes', () => {
    // The view hangs from the same block, named in the block's views (roadmap #199).
    const entries = new Map<string, string>()
    const storage: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(storage)
    const system = systemRecord('s1', 'Payments', 'r')
    const r = stored('r', 'Payments overview', [{ ...useDiagram.getState().model.nodes.find((block) => block.id === 'svc1')!, opens: 'c1', views: [{ label: 'Deployment', diagram: 'v1' }] }, ...useDiagram.getState().model.nodes.filter((block) => block.id !== 'svc1')], { systemId: 's1' })
    const c1 = stored('c1', 'svc1, inside', [node0()], { systemId: 's1', parent: { diagramId: 'r', blockId: 'svc1' } })
    const v1 = stored('v1', 'svc1, deployed', [node0()], { systemId: 's1', parent: { diagramId: 'r', blockId: 'svc1' } })
    saveSaved(savedWith([r, c1, v1], { systems: { s1: system }, open: 'r' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'r', name: 'Payments overview', viewport: null, listing: [{ id: 'r', name: 'Payments overview', savedAt: 1 }] })
    useUi.setState({ deleting: null })

    requestRemoval(['svc1'], [])

    expect(useUi.getState().deleting).toEqual({ kind: 'blocks', blocks: [{ id: 'svc1', name: 'Service 1' }], edges: [], diagrams: 2 })
  })

  it('asks for a block whose only hangs are named views, though nothing calls it the inside', () => {
    // The database of this drawing keeps a named view and no inside: still diagrams that go with it.
    const entries = new Map<string, string>()
    const storage: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(storage)
    const system = systemRecord('s1', 'Payments', 'r')
    const r = stored(
      'r',
      'Payments overview',
      useDiagram.getState().model.nodes.map((block) => (block.id === 'db1' ? { ...block, views: [{ label: 'Deployment', diagram: 'v1' }] } : block)),
      { systemId: 's1' },
    )
    const v1 = stored('v1', 'db1, deployed', [node0()], { systemId: 's1', parent: { diagramId: 'r', blockId: 'db1' } })
    saveSaved(savedWith([r, v1], { systems: { s1: system }, open: 'r' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'r', name: 'Payments overview', viewport: null, listing: [{ id: 'r', name: 'Payments overview', savedAt: 1 }] })
    useUi.setState({ deleting: null })

    requestRemoval(['db1'], [])

    expect(useUi.getState().deleting).toEqual({ kind: 'blocks', blocks: [{ id: 'db1', name: 'Database 1' }], edges: [], diagrams: 1 })
  })

  it('one ask covers a whole selection, whatever rides with the inside', () => {
    requestRemoval(['svc1', 'db1'], ['e1'])

    expect(useUi.getState().deleting).toEqual({
      kind: 'blocks',
      blocks: [
        { id: 'db1', name: 'Database 1' },
        { id: 'svc1', name: 'Service 1' },
      ],
      edges: ['e1'],
      diagrams: 1,
    })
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

describe('the answer to the ask takes everything that was named', () => {
  /** The same kept world as the ask above: the service holds an inside, and is joined to the database. */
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
    useDiagram.setState({ model: { ...r.model, edges: [{ id: 'e1', from: 'svc1', to: 'db1', props: {} }] } })
    useDiagrams.getState().adopt({ id: 'r', name: 'Payments overview', viewport: null, listing: [{ id: 'r', name: 'Payments overview', savedAt: 1 }, { id: 'c1', name: 'svc1, inside', savedAt: 2 }] })
    useUi.setState({ viewOnly: false, presenting: null, deleting: null })
  })

  it('the plain block and the edges go with the inside', async () => {
    const { removeBlocksCascade } = useDiagrams.getState()
    await removeBlocksCascade(['svc1', 'db1'], ['e1'])

    expect(useDiagram.getState().model.nodes.map((block) => block.id)).toEqual(['grp1'])
    expect(useDiagram.getState().model.edges).toHaveLength(0)
    // One step covers it all: the plain block comes back with the inside.
    await stepBackAny()
    expect(useDiagram.getState().model.nodes.map((block) => block.id)).toEqual(['grp1', 'db1', 'svc1'])
    expect(useDiagram.getState().model.edges).toHaveLength(1)
  })

  it('a group whose contents go takes its contents and the inside inside them', async () => {
    const diagram = useDiagram.getState()
    // The database and the block with the inside go into a group, the way a drawn group round them would.
    diagram.group(['db1', 'svc1'])
    const grpId = useDiagram.getState().model.nodes.find((block) => block.type === 'group' && block.id !== 'grp1')?.id ?? 'grp1'
    // The group is asked with its contents, the way RemoveDialog's answer arrives.
    requestRemoval([grpId], [], { withContents: true })

    const ask = useUi.getState().deleting
    if (ask?.kind !== 'blocks') throw new Error('the ask did not stand')
    expect(ask.withContents).toBe(true)
    // The ask says everything that goes: the group and what is inside it.
    expect(ask.blocks.map((block) => block.id)).toEqual([grpId, 'db1', 'svc1'])

    const { removeBlocksCascade } = useDiagrams.getState()
    await removeBlocksCascade([grpId], [])
    const ids = useDiagram.getState().model.nodes.map((block) => block.id)
    expect(ids.includes(grpId)).toBe(false)
    expect(ids.includes('db1')).toBe(false)
    expect(ids.includes('svc1')).toBe(false)
  })
})

describe('ungroup and custom block type removals with inner diagrams (#952)', () => {
  let storage: StorageLike
  const savedNow = () => loadSaved(storage).saved!

  beforeEach(() => {
    const entries = new Map<string, string>()
    storage = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(storage)
    const custom = { type: 'custom-svc', label: 'Worker', category: 'Services', extends: 'service', colour: '#336699', icon: 'box', fields: [] }
    const grp = { id: 'grp1', type: 'group', name: 'Platform', props: { kind: 'generic' } }
    const svc = { id: 'svc1', type: 'custom-svc', name: 'Worker 1', props: {}, parent: 'grp1' }
    const base = {
      version: 1 as const,
      nodes: [grp, svc],
      edges: [],
      layout: { grp1: { x: 0, y: 0, w: 300, h: 200 }, svc1: { x: 20, y: 40, w: 160, h: 60 } },
      dismissed: [],
      packs: [{ id: 'core' }],
      blocks: [custom],
    }
    const r = { id: 'r', name: 'Overview', model: base, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: 's1', parent: null }
    const cGrp = stored('c-grp', 'Platform inside', [node0()], { systemId: 's1', parent: { diagramId: 'r', blockId: 'grp1' } })
    const cSvc = stored('c-svc', 'Worker inside', [node0()], { systemId: 's1', parent: { diagramId: 'r', blockId: 'svc1' } })
    saveSaved(savedWith([r, cGrp, cSvc], { systems: { s1: systemRecord('s1', 'System', 'r') }, open: 'r' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.getState().openReady(base)
    useDiagrams.getState().adopt({
      id: 'r',
      name: 'Overview',
      viewport: null,
      listing: [
        { id: 'r', name: 'Overview', savedAt: 1 },
        { id: 'c-grp', name: 'Platform inside', savedAt: 2 },
        { id: 'c-svc', name: 'Worker inside', savedAt: 3 },
      ],
    })
    useUi.setState({ viewOnly: false, presenting: null, deleting: null, toasts: [] })
  })

  it('refuses to ungroup a group that has its own inner diagram', () => {
    requestUngroup(['grp1'])

    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'grp1')).toBe(true)
    expect(useUi.getState().toasts.some((toast) => toast.message.includes('cannot be ungrouped'))).toBe(true)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'c-grp')).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('refuses deleting a custom block type with its blocks when one has an inner diagram, while keeping plain conversion allowed', () => {
    const refusal = requestRemoveBlockType('custom-svc', 'blocks')

    expect(refusal).toContain('has a diagram inside')
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'svc1')).toBe(true)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'c-svc')).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])

    expect(requestRemoveBlockType('custom-svc', 'plain')).toBeNull()
    expect(useDiagram.getState().model.nodes.find((block) => block.id === 'svc1')?.type).toBe('service')
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'c-svc')).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('refuses under a preview in the words of the preview, and under the looking mode in its own, changing nothing either way', () => {
    useUi.setState({ viewOnly: false, previewLock: true })
    expect(requestRemoveBlockType('custom-svc', 'blocks')).toBe('This change is being previewed. Apply or discard it first.')
    expect(useDiagram.getState().model.nodes.find((block) => block.id === 'svc1')?.type).toBe('custom-svc')

    useUi.setState({ viewOnly: true, previewLock: false })
    expect(requestRemoveBlockType('custom-svc', 'blocks')).toBe('This diagram is read-only right now.')
    expect(useDiagram.getState().model.nodes.find((block) => block.id === 'svc1')?.type).toBe('custom-svc')

    // A talk holds the drawing whatever a preview says under it: the talk is the reason, and it is the one named.
    useUi.setState({ viewOnly: false, previewLock: true, presenting: { flowId: 'f1', index: 0, away: null } })
    expect(requestRemoveBlockType('custom-svc', 'blocks')).toBe('This diagram is read-only right now.')
    expect(useDiagram.getState().model.nodes.find((block) => block.id === 'svc1')?.type).toBe('custom-svc')
    useUi.setState({ viewOnly: false, presenting: null })
  })
})
