import { describe, expect, it } from 'vitest'
import { treeProblems } from '../io/systems.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { stepBack, stepForward } from './structural.ts'
import { moveIntoSystem } from './diagrams.ts'
import { useUi } from './ui.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram } from '../io/storage.ts'

/*
 * Moving a diagram, with everything beneath it, into a block of another system (the systems change,
 * phase 5B). The move is decided before anything is written: a move that would tear the tree, land
 * on an occupied block or lose a name is refused with a word and nothing at all is written — and
 * what is written is published, and only then.
 */

/** A Payments system: an overview with two free blocks, and a Ledger hanging from one of them. */
const payments = (): StoredDiagram[] => [
  stored('pay-root', 'Payments overview', [node('block-api', 'service'), node('block-free', 'service')], { systemId: 'sys-pay' }),
  stored('pay-ledger', 'Ledger, inside', [node('ledger-db', 'database')], { systemId: 'sys-pay', parent: { diagramId: 'pay-root', blockId: 'block-free' } }),
]

/** A standalone diagram at the top of a system of its own, with a child beneath it. */
const standalone = (): StoredDiagram[] => [
  stored('chat-root', 'Chat overview', [node('chat-db', 'database')], { systemId: 'sys-chat' }),
  stored('chat-in', 'Chat, inside', [node('chat-x', 'service')], { systemId: 'sys-chat', parent: { diagramId: 'chat-root', blockId: 'chat-db' } }),
]

const savedOf = (diagrams: StoredDiagram[], systems: Record<string, ReturnType<typeof systemRecord>>): Saved =>
  savedWith(diagrams, { open: diagrams[0]!.id, systems })

describe('the move of a diagram into a system', () => {
  it('hangs the tree from the block it is asked for, in the system of that block, ids and descendants kept', () => {
    const diagrams = [...payments(), ...standalone()]
    const made = moveIntoSystem(savedOf(diagrams, {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    }), 'chat-root', 'pay-root', 'block-api')

    if ('refuse' in made) throw new Error(`the move was refused: ${made.refuse}`)
    const moved = made.saved.diagrams.find((diagram) => diagram.id === 'chat-root')!
    expect(moved.systemId).toBe('sys-pay')
    expect(moved.parent).toEqual({ diagramId: 'pay-root', blockId: 'block-api' })
    // Everything beneath it comes along, into the same system, still hanging from its own parent.
    const beneath = made.saved.diagrams.find((diagram) => diagram.id === 'chat-in')!
    expect(beneath.systemId).toBe('sys-pay')
    expect(beneath.parent).toEqual({ diagramId: 'chat-root', blockId: 'chat-db' })
    // The ids, the models and the views are the diagram's own.
    expect(moved.model.nodes.map((one) => one.id)).toEqual(['chat-db'])
    // The tree stands.
    expect(treeProblems(made.saved)).toEqual([])
  })

  it('gives a moved tree a name that stands alone in the system it joins', () => {
    const clash = stored('chat-root', 'Payments overview', [node('x', 'service')], { systemId: 'sys-chat' })
    const made = moveIntoSystem(savedOf([stored('pay-root', 'Payments overview', [node('block-api', 'service')], { systemId: 'sys-pay' }), clash, ...standalone().slice(1)], {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    }), 'chat-root', 'pay-root', 'block-api')
    if ('refuse' in made) throw new Error(`the move was refused: ${made.refuse}`)
    expect(made.saved.diagrams.find((diagram) => diagram.id === 'chat-root')!.name).toBe('Payments overview (2)')
  })

  it('leaves a system that held only the moved tree no system any more', () => {
    const alone = stored('lonely', 'Lonely', [node('x', 'service')], { systemId: 'sys-lone' })
    const made = moveIntoSystem(savedOf([alone, ...payments()], {
      'sys-lone': systemRecord('sys-lone', 'Lonely', 'lonely'),
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
    }), 'lonely', 'pay-root', 'block-api')
    if ('refuse' in made) throw new Error(`the move was refused: ${made.refuse}`)
    expect(made.saved.systems['sys-lone']).toBeUndefined()
    expect(made.removedSystemId).toBe('sys-lone')
    expect(made.saved.systems['sys-pay']).toBeDefined()
  })

  it('refuses a move onto an occupied block, into the moving tree itself, or at a block that is not there', () => {
    const diagrams = [...payments(), ...standalone()]
    const saved = savedOf(diagrams, {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    // The free block already has the Ledger hanging from it.
    expect(moveIntoSystem(saved, 'chat-root', 'pay-root', 'block-free')).toEqual({ refuse: 'occupied' })
    // A diagram never goes beneath its own descendant.
    expect(moveIntoSystem(saved, 'chat-root', 'chat-in', 'chat-x')).toEqual({ refuse: 'descendant' })
    // A block the parent does not carry cannot hold anything.
    expect(moveIntoSystem(saved, 'chat-root', 'pay-root', 'no-such-block')).toEqual({ refuse: 'missing-block' })
    // Nor can a move name a diagram that is not kept.
    expect(moveIntoSystem(saved, 'ghost', 'pay-root', 'block-api')).toEqual({ refuse: 'missing-diagram' })
  })

  it('publishes the listing only once the keeper has taken the move, and leaves everything as it was when it refused', async () => {
    const diagrams = [...payments(), ...standalone()]
    const entries = new Map<string, string>()
    let keep = true
    const backing: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => {
        if (!keep) throw new Error('full')
        entries.set(key, value)
      },
      removeItem: (key) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(backing)
    useUi.setState({ toasts: [] })
    const saved = savedOf(diagrams, {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    saveSaved(saved, backing)
    await useDiagrams.getState().adopt({ id: 'pay-root', name: 'Payments overview', viewport: null, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
    await useDiagram.getState().open(diagrams[0]!.model)

    // A keeper that cannot keep: the move is refused, and the kept save says nothing of it.
    keep = false
    useDiagrams.getState().setChildBlock('chat-root', 'pay-root', 'block-api')
    const refusedListing = useDiagrams.getState().listing
    const keptRefused = JSON.parse(entries.get('sruja') ?? '{}')
    expect(keptRefused.diagrams?.length).toBe(diagrams.length)
    expect(keptRefused.diagrams.find((one: { id: string }) => one.id === 'chat-root').systemId).toBe('sys-chat')

    // The keeper takes it: the list is published with the move in it.
    keep = true
    useDiagramStorage(backing)
    useDiagrams.getState().setChildBlock('chat-root', 'pay-root', 'block-api')
    const published = useDiagrams.getState().listing
    expect(published.length).toBe(diagrams.length)
    expect(published.find((one) => one.id === 'chat-root')?.name).toBe('Chat overview')
    expect(JSON.parse(entries.get('sruja') ?? '{}').diagrams.find((one: { id: string }) => one.id === 'chat-root').systemId).toBe('sys-pay')
    expect(refusedListing).toBeDefined()
  })
})

/*
 * One move, one step that can be taken back (the systems change, phase 5B): what the tree was and
 * what it is, both systems, and where the visitor stood — so undo and redo carry a move across
 * systems whole, and the way back to it is the tree's own, read from the parents that now stand.
 */
describe('the step a move leaves behind', () => {
  it('repairs a last-opened pointer that named the system the move emptied', () => {
    const alone = stored('lonely', 'Lonely', [node('x', 'service')], { systemId: 'sys-lone' })
    const saved = { ...savedOf([alone, ...payments()], {
      'sys-lone': systemRecord('sys-lone', 'Lonely', 'lonely'),
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
    }), lastOpenedSystemId: 'sys-lone' }
    const made = moveIntoSystem(saved, 'lonely', 'pay-root', 'block-api')
    if ('refuse' in made) throw new Error(`the move was refused: ${made.refuse}`)
    expect(made.saved.lastOpenedSystemId).toBeUndefined()
  })

  it('says the way to a diagram of the moved tree from its new parents', async () => {
    const diagrams = [...payments(), ...standalone()]
    const entries = new Map<string, string>()
    const backing: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(backing)
    const saved = savedOf(diagrams, {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    saveSaved(saved, backing)
    const listing = saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt }))
    useDiagrams.setState({ listing, id: 'chat-in', name: 'Chat, inside' })
    await useDiagram.getState().open(diagrams.find((diagram) => diagram.id === 'chat-in')!.model)

    await useDiagrams.getState().setChildBlock('chat-root', 'pay-root', 'block-api')

    // The way to the diagram on screen is the tree's: Payments overview, then the Chat that hangs
    // from it, by the blocks that lead there.
    expect(useDiagrams.getState().trail).toEqual([
      { diagram: 'pay-root', name: 'Payments overview', block: 'block-api' },
      { diagram: 'chat-root', name: 'Chat overview', block: 'chat-db' },
    ])
  })

  it('leaves one step that undo and redo carry across the systems whole', async () => {
    const diagrams = [...payments(), ...standalone()]
    const entries = new Map<string, string>()
    const backing: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(backing)
    const saved = savedOf(diagrams, {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    saveSaved(saved, backing)
    const listing = saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt }))
    useDiagrams.setState({ listing, id: 'chat-root', name: 'Chat overview' })
    await useDiagram.getState().open(diagrams.find((diagram) => diagram.id === 'chat-root')!.model)

    await useDiagrams.getState().setChildBlock('chat-root', 'pay-root', 'block-api')
    expect(JSON.parse(entries.get('sruja') ?? '{}').systems['sys-chat']).toBeUndefined()

    // Taken back: the tree stands where it stood, in the system it stood in, and the way to the
    // diagram on screen is the way it was.
    expect(await stepBack()).toBe(true)
    const taken = JSON.parse(entries.get('sruja') ?? '{}')
    expect(taken.systems['sys-chat']).toBeDefined()
    expect(taken.diagrams.find((one: { id: string }) => one.id === 'chat-root').systemId).toBe('sys-chat')
    expect(useDiagrams.getState().trail).toEqual([])

    // Done again: the move stands once more.
    expect(await stepForward()).toBe(true)
    const done = JSON.parse(entries.get('sruja') ?? '{}')
    expect(done.systems['sys-chat']).toBeUndefined()
    expect(done.diagrams.find((one: { id: string }) => one.id === 'chat-root').systemId).toBe('sys-pay')
    expect(useDiagrams.getState().trail).toEqual([
      { diagram: 'pay-root', name: 'Payments overview', block: 'block-api' },
    ])
  })
})

it('says whether the keeper took the move', async () => {
  const diagrams = [...payments(), ...standalone()]
  const entries = new Map<string, string>()
  const backing: StorageLike = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(backing)
  const saved = savedOf(diagrams, {
    'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
    'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
  })
  saveSaved(saved, backing)
  const listing = saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt }))
  useDiagrams.setState({ listing, id: 'chat-root', name: 'Chat overview' })
  await useDiagram.getState().open(diagrams.find((diagram) => diagram.id === 'chat-root')!.model)

  // An occupied block: refused, and said so.
  expect(await useDiagrams.getState().setChildBlock('chat-root', 'pay-root', 'block-free')).toBe(false)
  // A free block: kept, and said so.
  expect(await useDiagrams.getState().setChildBlock('chat-root', 'pay-root', 'block-api')).toBe(true)
})
