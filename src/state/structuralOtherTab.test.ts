import { beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, loadSaved, saveSaved, serializeSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram } from '../io/storage.ts'
import { childOfBlock } from '../io/systems.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { forgetContentSeqs } from './editClock.ts'
import { resetForTests } from './staleTab.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetSteps, stepBackAny, stepForwardAny } from './structural.ts'
import { useUi } from './ui.ts'

/*
 * Undo and Redo of a step that holds whole diagrams, when another tab saved one of them after the step. The other tab
 * is a write straight to the storage: nothing in this page is told of it.
 */

let storage: StorageLike
const now = () => useDiagrams.getState()
const kept = () => loadSaved(storage).saved as Saved
const keptText = () => storage.getItem(STORAGE_KEY)
const keptDiagram = (id: string) => kept().diagrams.find((diagram) => diagram.id === id)
const messages = () => useUi.getState().toasts.map((toast) => toast.message)

const otherTabSaves = (change: (saved: Saved) => Saved) => storage.setItem(STORAGE_KEY, serializeSaved(change(kept())))
const withDiagram = (id: string, change: (diagram: StoredDiagram) => StoredDiagram) => (saved: Saved): Saved => ({ ...saved, diagrams: saved.diagrams.map((one) => (one.id === id ? change(one) : one)) })
const withBlock = (id: string) => withDiagram(id, (diagram) => ({ ...diagram, model: { ...diagram.model, nodes: [...diagram.model.nodes, node('theirs', 'cache')] } }))

/** What this tab does on its own after the step: it saves the open diagram, which carries the other tab's work along. */
const thisTabSavesAgain = () => now().updateStoredModel(now().id, useDiagram.getState().model)

beforeEach(async () => {
  resetForTests()
  const entries = new Map<string, string>()
  storage = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
  useDiagram.setState(createInitialState(), true)
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ toasts: [], staleTab: null, viewOnly: false, presenting: null })
  forgetSteps()
  forgetContentSeqs()
  saveSaved(
    savedWith(
      [
        stored('top', 'Orders', [node('api', 'service'), { ...node('db', 'database'), opens: 'stock' }], { systemId: 's1' }),
        stored('stock', 'Stock', [node('shelf', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'db' } }),
        stored('other', 'Billing', [node('bill', 'service')], { systemId: 's2' }),
      ],
      { systems: { s1: systemRecord('s1', 'Orders', 'top'), s2: systemRecord('s2', 'Billing', 'other') }, open: 'top' },
    ),
    storage,
  )
  await now().open('top')
})

describe('undo of a step after another tab changed a diagram it touches', () => {
  it.each([['at once', () => {}], ['after this tab saved again', thisTabSavesAgain]])('leaves a zoom in as it is, asked %s', async (_when, meanwhile) => {
    await now().zoomIn('api')
    const inside = now().id
    otherTabSaves(withBlock('top'))
    meanwhile()
    const before = keptText()

    await stepBackAny()

    expect(keptText()).toBe(before)
    expect(now().id).toBe(inside)
    expect(messages()).toEqual(['This step cannot be undone, because "Orders" was changed in another tab since.'])
    // Asked again, it gives the same answer.
    useUi.setState({ toasts: [] })
    await stepBackAny()
    expect(keptText()).toBe(before)
    expect(messages()).toHaveLength(1)
  })

  it('leaves a deleted diagram deleted when the diagram above it was changed', async () => {
    await now().remove('stock')
    useUi.setState({ toasts: [] })
    otherTabSaves(withBlock('top'))
    const before = keptText()

    await stepBackAny()

    expect(keptText()).toBe(before)
    expect(messages()).toEqual(['This step cannot be undone, because "Orders" was changed in another tab since.'])
  })

  const copyChanges: [string, string, (copy: string, system: string) => (saved: Saved) => Saved][] = [
    ['drawn in', 'changed', (copy) => withBlock(copy)],
    ['renamed', 'changed', (_copy, system) => (saved) => ({ ...saved, systems: { ...saved.systems, [system]: { ...saved.systems[system]!, name: 'Theirs' } } })],
    ['deleted', 'deleted', (_copy, system) => (saved) => ({ ...saved, open: 'top', systems: Object.fromEntries(Object.entries(saved.systems).filter(([id]) => id !== system)), diagrams: saved.diagrams.filter((one) => one.systemId !== system) })],
  ]
  it.each(copyChanges)('writes nothing over a copied system that was %s', async (_how, said, change) => {
    await now().duplicateSystem('top')
    otherTabSaves(change(now().id, keptDiagram(now().id)!.systemId))
    const before = keptText()

    await stepBackAny()

    expect(keptText()).toBe(before)
    expect(messages()).toEqual([expect.stringMatching(new RegExp(`^This step cannot be undone, because ".+" was ${said} in another tab since\\.$`))])
  })

  it('keeps the inside of a block whose making is undone', async () => {
    const block = useDiagram.getState().addBlock('service', { x: 0, y: 0 })!
    thisTabSavesAgain()
    otherTabSaves((saved) => ({ ...saved, diagrams: [...saved.diagrams, stored('theirs', 'Their inside', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: block } })] }))
    const before = keptText()

    await stepBackAny()

    expect(keptText()).toBe(before)
    expect(useDiagram.getState().model.nodes.some((one) => one.id === block)).toBe(true)
    expect(messages()).toEqual(['This step cannot be undone, because "Their inside" was changed in another tab since.'])
  })
})

describe('undo after blocks were moved out, when another tab changed the diagram they came from', () => {
  it('says that the move stays, then that the older step cannot be undone, and writes nothing', async () => {
    await now().zoomIn('api')
    await now().open('top')
    useDiagram.getState().addBlock('cache', { x: 0, y: 0 })
    await now().move(['cache1'], 'Cache')
    otherTabSaves(withBlock('top'))
    const before = keptText()
    useUi.setState({ toasts: [] })

    await stepBackAny()
    await stepBackAny()

    expect(messages()).toEqual([
      'Moving blocks to "Cache" cannot be undone, because either diagram may have changed since.',
      'This step cannot be undone, because "Orders" was changed in another tab since.',
    ])
    expect(keptText()).toBe(before)
  })
})

describe('redo of a step after another tab changed a diagram it touches', () => {
  it.each([
    ['zoom in', 'top', () => now().zoomIn('api')],
    ['deletion', 'stock', () => now().remove('stock')],
  ])('does not make a %s again over the newer work', async (_what, touched, step) => {
    await step()
    await stepBackAny()
    useUi.setState({ toasts: [] })
    otherTabSaves(withBlock(touched))
    const before = keptText()

    await stepForwardAny()

    expect(keptText()).toBe(before)
    expect(messages()).toEqual([expect.stringMatching(/^This step cannot be done again, because ".+" was changed in another tab since\.$/)])
  })
})

describe('undo of a step that no other tab got in the way of', () => {
  it('works, and keeps what another tab changed elsewhere', async () => {
    await now().zoomIn('api')
    otherTabSaves(withBlock('other'))
    thisTabSavesAgain()

    await stepBackAny()

    expect(childOfBlock('top', 'api', kept().diagrams)).toBeUndefined()
    expect(keptDiagram('other')?.model.nodes).toHaveLength(2)
    await stepForwardAny()
    expect(childOfBlock('top', 'api', kept().diagrams)).toBeDefined()
    expect(messages()).toEqual([])
  })

  it('works when another tab only looked at the diagram', async () => {
    await now().zoomIn('api')
    otherTabSaves((saved) => ({
      ...withDiagram('top', ({ model, ...rest }) => ({ ...rest, model: Object.fromEntries(Object.entries(model).toReversed()) as typeof model, viewport: { x: 9, y: 9, zoom: 2 }, savedAt: 5 }))(saved),
      systems: { ...saved.systems, s1: { ...saved.systems.s1!, lastOpenedDiagramId: 'top', updatedAt: '2030-01-01T00:00:00.000Z' } },
    }))

    await stepBackAny()

    expect(childOfBlock('top', 'api', kept().diagrams)).toBeUndefined()
    expect(messages()).toEqual([])
  })

  it('works when the other tab made its change before the step', async () => {
    otherTabSaves(withBlock('stock'))
    await now().remove('stock')
    useUi.setState({ toasts: [] })

    await stepBackAny()

    expect(keptDiagram('stock')?.model.nodes).toHaveLength(2)
    expect(messages()).toEqual([])
  })
})
