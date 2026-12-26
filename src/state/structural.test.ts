import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSaved, NOT_KEPT, saveSaved, TREE_NOT_KEPT } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram } from '../io/storage.ts'
import type { Stop } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetContentSeqs } from './editClock.ts'
import { useUi } from './ui.ts'
import { childOfBlock, treeProblems } from '../io/systems.ts'
import { saveOpen } from './saving.ts'
import { forgetSteps, pushStep, stepBack, stepBackAny, stepForward, stepForwardAny, structuralIsNewest } from './structural.ts'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const now = () => useDiagrams.getState()

/** The stand-in for the browser's storage, which the tests look into directly. */
let storage: StorageLike
const savedNow = () => loadSaved(storage).saved as Saved

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  forgetSteps()
  forgetContentSeqs()
})

/** A system with a root and a child hanging from one of its blocks, the root open. */
function seedWorld(childModel = model([node('auth', 'service')])): { top: StoredDiagram; child: StoredDiagram; trail: Stop[] } {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
  const child = stored('child', 'Payment API, inside', childModel.nodes, { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, child], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }, { id: 'child', name: 'Payment API, inside', savedAt: 2 }] })
  return { top, child, trail: [{ diagram: 'top', name: 'Payments overview', block: 'api' }] }
}

describe('structural steps', () => {
  it('keep an inner diagram when the undone step did not add its block', async () => {
    const { top } = seedWorld()
    const withStore = model([...top.model.nodes, node('db', 'database')])
    useDiagram.getState().openReady(withStore)
    // The block leaves without its diagram, as an import or a comparison can do.
    await useDiagram.getState().replace(model([node('db', 'database')]))
    useDiagram.getState().updateBlock('db', { name: 'Orders' })

    await stepBackAny()
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toContain('child')
    await stepBackAny()
    expect(useDiagram.getState().model.nodes.map((block) => block.id)).toEqual(['api', 'db'])
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toContain('child')
  })

  /** The world as the step's action left it: the child already gone from what is kept. */
  function seedWorldAfterRemoval(childModel = model([node('auth', 'service')])): { top: StoredDiagram; child: StoredDiagram } {
    const { top, child } = seedWorld(childModel)
    const after = savedNow()
    saveSaved({ ...after, diagrams: after.diagrams.filter((diagram) => diagram.id !== child.id) }, storage)
    return { top, child }
  }

  it('give the moved tree back its own name, not the one the move had to give it', async () => {
    // The move makes the name stand alone in the system it joins; the step back restores what the
    // name was. The page must not write the made-up name over the restored one when it settles.
    const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
    const clash = stored('clash-root', 'Payments overview', [node('free', 'service')], { systemId: 's2' })
    saveSaved(
      savedWith([top, clash], { systems: { s1: systemRecord('s1', 'Payments', 'top'), s2: systemRecord('s2', 'Other', 'clash-root') }, open: 'top' }),
      storage,
    )
    now().adopt({
      id: 'top',
      name: 'Payments overview',
      viewport: null,
      listing: [
        { id: 'top', name: 'Payments overview', savedAt: 1 },
        { id: 'clash-root', name: 'Payments overview', savedAt: 2 },
      ],
    })

    expect(await now().setChildBlock('top', 'clash-root', 'free')).toBe(true)
    expect(savedNow().diagrams.find((one) => one.id === 'top')?.name).toBe('Payments overview (2)')

    expect(await stepBack()).toBe(true)
    expect(savedNow().diagrams.find((one) => one.id === 'top')?.name).toBe('Payments overview')
    expect(now().name).toBe('Payments overview')
  })

  it('go back and forward again, whole', async () => {
    const { child } = seedWorldAfterRemoval()
    pushStep({
      label: 'test: the child goes',
      diagrams: [{ id: child.id, before: child, after: null }],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: null,
      openAfter: null,
    })

    expect(await stepBack()).toBe(true)
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toEqual(['top', 'child'])
    expect(now().id).toBe('top')

    expect(await stepForward()).toBe(true)
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'child')).toBeUndefined()
  })

  it('bring back ids, contents, review data and views exactly as they were', async () => {
    const { child } = seedWorld()
    const marked: StoredDiagram = {
      ...child,
      viewport: { x: 30, y: -12, zoom: 1.5 },
      model: { ...child.model, dismissed: ['ask:x'], comments: [{ id: 'c1', target: 'auth', author: 'Someone', text: 'Why here?', at: '2026-12-16T09:00:00.000Z' }] },
    }
    saveSaved({ ...savedNow(), diagrams: [savedNow().diagrams[0]!, marked] }, storage)
    pushStep({
      label: 'test: the marked child goes',
      diagrams: [{ id: marked.id, before: marked, after: null }],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: null,
      openAfter: null,
    })
    saveSaved({ ...savedNow(), diagrams: savedNow().diagrams.filter((diagram) => diagram.id !== 'child') }, storage)

    await stepBack()
    const back = savedNow().diagrams.find((diagram) => diagram.id === 'child')
    expect(back).not.toBeUndefined()
    expect(back).toEqual(marked)
    expect(back!.viewport).toEqual({ x: 30, y: -12, zoom: 1.5 })
    expect(back!.model.dismissed).toEqual(['ask:x'])
    expect(back!.model.comments?.[0]?.text).toBe('Why here?')

    await stepForward()
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
  })

  it('move the visitor back to where the step found them, and forward again', async () => {
    const { trail } = seedWorld()
    // The visitor stands in the child; the step knows both places.
    saveSaved({ ...savedNow(), open: 'child' }, storage)
    now().adopt({ id: 'child', name: 'Payment API, inside', viewport: { x: 5, y: 6, zoom: 2 }, listing: [{ id: 'child', name: 'Payment API, inside', savedAt: 2 }] })
    pushStep({
      label: 'test: a move between two places',
      diagrams: [],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: { id: 'top', trail: [], viewport: null },
      openAfter: { id: 'child', trail, viewport: { x: 5, y: 6, zoom: 2 } },
    })

    await stepBack()
    expect(now().id).toBe('top')
    expect(now().trail).toEqual([])
    expect(now().viewport).toBeNull()

    await stepForward()
    expect(now().id).toBe('child')
    expect(now().viewport).toEqual({ x: 5, y: 6, zoom: 2 })
  })

  it('a zoom-in step back takes an empty child, and keeps one with work in it', async () => {
    const frameOnly = model([node('frame', 'group')])
    const { top, child } = seedWorld(frameOnly)
    const markedTop: StoredDiagram = { ...top, model: { ...top.model, nodes: [node('api', 'service'), { ...node('api2', 'group'), opens: 'child' }] } }
    // What is kept stands after the zoom-in: the block marked, the child made.
    saveSaved({ ...savedNow(), diagrams: [markedTop, { ...child, model: frameOnly }] }, storage)
    now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }] })
    useDiagram.getState().assume(markedTop.model)
    pushStep({
      label: 'test: zoom in',
      diagrams: [
        { id: top.id, before: top, after: markedTop },
        { id: child.id, before: null, after: { ...child, model: frameOnly } },
      ],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: { id: 'top', trail: [], viewport: null },
      openAfter: { id: 'child', trail: [{ diagram: 'top', name: 'Payments overview', block: 'api' }], viewport: null },
      blankChild: child.id,
    })

    // Still empty: the step back takes the child away, unmarks the block, and lands on the parent.
    expect(await stepBack()).toBe(true)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
    const back = savedNow().diagrams.find((diagram) => diagram.id === 'top')
    expect(back!.model.nodes.some((one) => one.opens === 'child')).toBe(false)
    expect(now().id).toBe('top')
  })

  it('a zoom-in step back leaves a child that has been drawn in, and only goes up', async () => {
    const drawn = model([node('frame', 'group'), node('auth', 'service')])
    const { top, child } = seedWorld(drawn)
    const markedTop: StoredDiagram = { ...top, model: { ...top.model, nodes: [node('api', 'service'), { ...node('api2', 'group'), opens: 'child' }] } }
    saveSaved({ ...savedNow(), diagrams: [markedTop, { ...child, model: drawn }] }, storage)
    now().adopt({ id: 'child', name: 'Payment API, inside', viewport: null, listing: [{ id: 'child', name: 'Payment API, inside', savedAt: 2 }] })
    pushStep({
      label: 'test: zoom in, then drawn in',
      diagrams: [
        { id: top.id, before: top, after: markedTop },
        { id: child.id, before: null, after: { ...child, model: drawn } },
      ],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: { id: 'top', trail: [], viewport: null },
      openAfter: { id: 'child', trail: [{ diagram: 'top', name: 'Payments overview', block: 'api' }], viewport: null },
      blankChild: child.id,
    })

    expect(await stepBack()).toBe(true)
    // The child and its marker stay; only the visitor goes up.
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'top')!.model.nodes.some((one) => one.opens === 'child')).toBe(true)
    expect(now().id).toBe('top')

    // Forward again into the child.
    expect(await stepForward()).toBe(true)
    expect(now().id).toBe('child')
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
  })

  it('the newer history answers: content before a step, the step once the content is spent', async () => {
    const { child } = seedWorldAfterRemoval()
    pushStep({
      label: 'test: the child goes',
      diagrams: [{ id: child.id, before: child, after: null }],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: null,
      openAfter: null,
    })
    // A change to the diagram after the step: it is the newer thing, so back means its own step.
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    expect(structuralIsNewest()).toBe(false)
    const pastBefore = useDiagram.getState().history.past.length

    await stepBackAny()
    expect(useDiagram.getState().history.past.length).toBe(pastBefore - 1)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)

    // The content spent, the step itself answers.
    await stepBackAny()
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
  })

  it('a content change forgets the steps that could be done again', async () => {
    const { child } = seedWorldAfterRemoval()
    pushStep({
      label: 'test: the child goes',
      diagrams: [{ id: child.id, before: child, after: null }],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: null,
      openAfter: null,
    })
    await stepBack()
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)

    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    expect(await stepForward()).toBe(false)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
  })

  it('undoing the making of a block that has an inside takes the inside too, and redo restores both', async () => {
    const { top, child, trail } = seedWorld()
    // The history holds the state before the block was drawn; the model on screen has it, and the
    // child hangs from it. A plain content undo would orphan the child, so it must go as one step.
    const before = model([])
    useDiagram.getState().assume(top.model)
    useDiagram.setState({ history: { past: [before], future: [] } })
    void child
    void trail

    await stepBackAny()
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
    expect(useDiagram.getState().model.nodes.some((one) => one.id === 'api')).toBe(false)
    // The content entry the undo spent sits on the step, not in the history.
    expect(useDiagram.getState().history.past.length).toBe(0)

    await stepForwardAny()
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    expect(useDiagram.getState().model.nodes.some((one) => one.id === 'api')).toBe(true)
    expect(useDiagram.getState().history.past.length).toBe(1)

    // The compound answers again — not some older content state.
    await stepBackAny()
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
  })

  it('forget their steps when the page is gone, and leave what is kept alone', async () => {
    const { child } = seedWorldAfterRemoval()
    pushStep({
      label: 'test: the child goes',
      diagrams: [{ id: child.id, before: child, after: null }],
      systemsBefore: savedNow().systems,
      systemsAfter: savedNow().systems,
      openBefore: null,
      openAfter: null,
    })
    forgetSteps()

    expect(await stepBack()).toBe(false)
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toEqual(['top'])
  })
})

describe('assume', () => {
  it('puts a model on screen with no step of its own', () => {
    const { top } = seedWorld()
    useDiagram.getState().assume(top.model)
    const pastBefore = useDiagram.getState().history.past.length

    const changed = { ...top.model, nodes: [...top.model.nodes, node('db', 'database')] }
    useDiagram.getState().assume(changed)

    expect(useDiagram.getState().model.nodes.map((one) => one.id)).toEqual(['api', 'db'])
    expect(useDiagram.getState().history.past.length).toBe(pastBefore)
    expect(useDiagram.getState().gesture).toBeNull()
  })
})

describe('the visitor comes back to a diagram that kept its steps', () => {
  it('a newer edit is undone by its own step first, and the older step answers after', async () => {
    const { keepUndo, useUndoStorage } = await import('./undoKeeper.ts')
    const keeper = fakeStorage()
    useUndoStorage(keeper)
    // A root with a block that has no inside yet: the zoom-in makes its only child.
    const system = systemRecord('s1', 'Payments', 'top')
    const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
    saveSaved(savedWith([top], { systems: { s1: system }, open: 'top' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    await now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }] })
    await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'top')!.model)
    await now().zoomIn('api')
    const childId = childOfBlock('top', 'api', savedNow().diagrams)!.id
    // Back on the parent, a block is drawn on after the zoom-in, and the tab keeps the step, as the app keeps it.
    await now().back()
    const added = useDiagram.getState().addBlock('service', { x: 500, y: 0 })
    // The tab saves the drawing beside the diagram, the way the app's own save does.
    now().updateStoredModel('top', useDiagram.getState().model)
    keepUndo('top', useDiagram.getState().history, useDiagram.getState().model)
    // Away, and back: the drawing is on screen again.
    await now().open(childId)
    await now().open('top')
    expect(useDiagram.getState().model.nodes.some((one) => one.id === added)).toBe(true)

    // The drawing is the newer thing: back means its own step first.
    await stepBackAny()
    expect(useDiagram.getState().model.nodes.some((one) => one.id === added)).toBe(false)
    // The child is still there, waiting for the zoom-in's own step back.
    expect(savedNow().diagrams.some((diagram) => diagram.id === childId)).toBe(true)

    // The content spent, the zoom-in answers: the child goes, and the block is unmarked.
    await stepBackAny()
    expect(savedNow().diagrams.some((diagram) => diagram.id === childId)).toBe(false)
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'top')?.model.nodes.find((one) => one.id === 'api')?.opens).toBeUndefined()
  })
})

describe('undo after blocks were moved to a diagram of their own', () => {
  const messages = () => useUi.getState().toasts.map((toast) => toast.message)
  const blocksKept = () => savedNow().diagrams.map((diagram) => diagram.model.nodes.map((block) => block.id))

  beforeEach(async () => {
    useUi.setState({ toasts: [] })
    await now().importModel(model([node('api', 'service'), node('db', 'database')]), 'Orders')
  })

  it('says why the move stays and how to bring the blocks back, and changes neither diagram', async () => {
    const home = now().id
    await now().move(['db'], 'Storage')
    const added = useDiagram.getState().addBlock('cache', { x: 400, y: 0 })
    await now().open(home)
    const before = blocksKept()

    await stepBackAny()

    expect(messages()).toEqual(['Moving blocks to "Storage" cannot be undone, because either diagram may have changed since.'])
    expect(useUi.getState().toasts[0]?.detail).toContain('open "Storage", cut the blocks and paste them into "Orders"')
    expect(blocksKept()).toEqual(before)
    expect(before.flat()).toContain(added)
    expect(before.flat().filter((id) => id === 'db')).toHaveLength(1)

    // Asked again, it answers the same rather than doing nothing.
    useUi.setState({ toasts: [] })
    await stepBackAny()
    expect(messages()).toHaveLength(1)
  })

  it('takes back what was drawn after the move first', async () => {
    const home = now().id
    await now().move(['db'], 'Storage')
    await now().open(home)
    const added = useDiagram.getState().addBlock('cache', { x: 400, y: 0 })

    await stepBackAny()
    expect(useDiagram.getState().model.nodes.some((block) => block.id === added)).toBe(false)
    expect(messages()).toEqual([])

    await stepBackAny()
    expect(messages()).toHaveLength(1)
  })

  it('still lets a diagram deleted before the move be brought back', async () => {
    const doomed = now().id
    await now().importModel(model([node('api', 'service'), node('db', 'database')]), 'Stock')
    await now().remove(doomed)
    await now().move(['db'], 'Storage')

    await stepBackAny()
    expect(messages()).toHaveLength(1)
    await stepBackAny()

    expect(savedNow().diagrams.some((diagram) => diagram.id === doomed)).toBe(true)
  })
})

describe('redo order and block-removal guards (#952)', () => {
  beforeEach(() => {
    useUi.setState({ viewOnly: false, presenting: null, deleting: null, toasts: [] })
  })

  it('replays delete-with-diagram and a later edit in order across undo and redo', async () => {
    const { top } = seedWorld()
    useDiagram.getState().openReady(top.model)

    await now().removeBlocksCascade(['api'], [])
    const added = useDiagram.getState().addBlock('database', { x: 200, y: 0 })
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(treeProblems(savedNow())).toEqual([])

    // Undo the edit, then undo the cascading delete.
    await stepBackAny()
    expect(useDiagram.getState().model.nodes.some((block) => block.id === added)).toBe(false)
    await stepBackAny()
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(true)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])

    // Redo once must replay the older step (the cascading delete), never the later edit alone.
    await stepForwardAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(false)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
    expect(treeProblems(savedNow())).toEqual([])

    // Redo twice restores the edit on top of the deleted block.
    await stepForwardAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === added)).toBe(true)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(false)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
    expect(treeProblems(savedNow())).toEqual([])

    // Undo once leaves both block and inner diagram deleted, cleanly savable.
    await stepBackAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(false)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)
    expect(treeProblems(savedNow())).toEqual([])

    // Undo again brings back both the block and its inner diagram.
    await stepBackAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(true)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('replays adding a block before moving a system into it', async () => {
    const top = stored('top', 'Payments overview', [], { systemId: 's1' })
    const other = stored('other', 'Auth', [node('auth', 'service')], { systemId: 's2' })
    saveSaved(
      savedWith([top, other], {
        systems: { s1: systemRecord('s1', 'Payments', 'top'), s2: systemRecord('s2', 'Auth', 'other') },
        open: 'top',
      }),
      storage,
    )
    now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }, { id: 'other', name: 'Auth', savedAt: 2 }] })
    useDiagram.getState().openReady(top.model)

    const blockId = useDiagram.getState().addBlock('service', { x: 100, y: 0 })
    expect(await now().setChildBlock('other', 'top', blockId)).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])

    await stepBackAny()
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'other')?.parent).toBeNull()
    expect(treeProblems(savedNow())).toEqual([])

    await stepBackAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === blockId)).toBe(false)
    expect(treeProblems(savedNow())).toEqual([])

    // Redo once restores the block first; redo twice moves the system back inside it.
    await stepForwardAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === blockId)).toBe(true)
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'other')?.parent).toBeNull()
    expect(treeProblems(savedNow())).toEqual([])

    await stepForwardAny()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'other')?.parent).toEqual({ diagramId: 'top', blockId })
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('keeps compound undo steps in chronological order when a later edit was already undone', async () => {
    const { top } = seedWorld()
    useDiagram.getState().assume(top.model)
    useDiagram.setState({ history: { past: [model([])], future: [] } })
    const { noteContentChange } = await import('./editClock.ts')
    // Pretend `api` was drawn at seq 1, then `db` was added at seq 2.
    noteContentChange('top')
    const added = useDiagram.getState().addBlock('database', { x: 240, y: 0 })
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)

    await stepBackAny() // Undo `db`
    await stepBackAny() // Compound undo of `api` + `child`
    expect(useDiagram.getState().model.nodes).toEqual([])
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(false)

    await stepForwardAny() // Redo compound (`api` + `child`) first
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(true)
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === added)).toBe(false)
    expect(treeProblems(savedNow())).toEqual([])

    await stepForwardAny() // Redo `db` second
    expect(useDiagram.getState().model.nodes.some((block) => block.id === added)).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('cannot redo a plain delete after undoing it and moving a diagram into the restored block', async () => {
    const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
    const other = stored('other', 'Auth', [node('auth', 'service')], { systemId: 's2' })
    saveSaved(
      savedWith([top, other], {
        systems: { s1: systemRecord('s1', 'Payments', 'top'), s2: systemRecord('s2', 'Auth', 'other') },
        open: 'top',
      }),
      storage,
    )
    now().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }, { id: 'other', name: 'Auth', savedAt: 2 }] })
    useDiagram.getState().openReady(top.model)

    useDiagram.getState().removeElements(['api'], [])
    await stepBackAny()
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(true)

    expect(await now().setChildBlock('other', 'top', 'api')).toBe(true)
    await stepForwardAny()

    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'api')).toBe(true)
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'other')?.parent).toEqual({ diagramId: 'top', blockId: 'api' })
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('refuses moving a block with an inner diagram to a new diagram without creating it', async () => {
    const { top } = seedWorld()
    useDiagram.getState().openReady(model([...top.model.nodes, node('db', 'database')]))
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    const beforeCount = savedNow().diagrams.length

    await now().move(['api', 'db'], 'Moved')

    expect(savedNow().diagrams).toHaveLength(beforeCount)
    expect(useDiagram.getState().model.nodes.map((block) => block.id)).toEqual(['api', 'db'])
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    expect(useUi.getState().toasts.some((toast) => toast.message.includes('has a diagram inside'))).toBe(true)
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('explains tree refusal and suggests Undo instead of blaming browser storage', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { top } = seedWorld()
    useDiagram.getState().openReady(top.model)
    // Simulate a broken state where the block is gone from live model while its inner diagram stays saved.
    useDiagram.getState().assume(model([]))

    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)

    const messages = useUi.getState().toasts.map((toast) => toast.message)
    expect(messages).toContain(TREE_NOT_KEPT)
    expect(messages).not.toContain(NOT_KEPT)
    expect(useUi.getState().toasts.find((toast) => toast.message === TREE_NOT_KEPT)?.detail).toContain('Undo')
    expect(savedNow().diagrams.some((diagram) => diagram.id === 'child')).toBe(true)
    errorSpy.mockRestore()
  })
})
