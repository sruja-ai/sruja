import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The dialog is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { saveSaved } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { Saved, StorageLike, StoredDiagram, SystemRecord } from '../io/storage.ts'
import { MoveDialog } from './MoveDialog.tsx'

/*
 * The choosing of a new place for a diagram (the systems change, phase 5B): a system, then a block
 * of that system that can take it — a block with nothing inside it, and none of the moving tree's
 * own blocks. What cannot be moved is said; what is refused can be tried again.
 */

/** A Payments system: an overview with a free block, and a Ledger hanging from another. */
const payments = (): StoredDiagram[] => [
  stored('pay-root', 'Payments overview', [node('block-api', 'service'), node('block-taken', 'service')], { systemId: 'sys-pay' }),
  stored('pay-ledger', 'Ledger, inside', [node('ledger-db', 'database')], { systemId: 'sys-pay', parent: { diagramId: 'pay-root', blockId: 'block-taken' } }),
]

/** A standalone tree that wants moving. */
const mover = (): StoredDiagram[] => [stored('chat-root', 'Chat overview', [node('chat-db', 'database')], { systemId: 'sys-chat' })]

let storage: StorageLike

/** The stores set to the fixture, with the named diagram on screen and the choosing open. */
const openChoosing = async (diagrams: StoredDiagram[], childId: string, systems: Record<string, SystemRecord>): Promise<void> => {
  const entries = new Map<string, string>()
  storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  useDiagrams.setState(createDiagramsState(), true)
  const saved: Saved = savedWith(diagrams, { open: childId, systems })
  saveSaved(saved, storage)
  useDiagrams.setState({ listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })), id: childId, name: diagrams.find((diagram) => diagram.id === childId)?.name ?? '' })
  await useDiagram.getState().open(diagrams.find((diagram) => diagram.id === childId)!.model)
  useUi.setState({ toasts: [], movingInto: { childId } })
}

describe('the choosing of a new place', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
  })

  it('is not on the page when nothing is being moved', () => {
    useUi.setState({ movingInto: null })
    expect(renderToStaticMarkup(<MoveDialog />)).toBe('')
  })

  it('is a real dialog over the page', async () => {
    await openChoosing([...payments(), ...mover()], 'chat-root', {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    useDiagramStorage(storage)

    expect(renderToStaticMarkup(<MoveDialog />)).toContain('class="dialog"')
  })

  it('names the systems to move into', async () => {
    await openChoosing([...payments(), ...mover()], 'chat-root', {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    useDiagramStorage(storage)

      const said = words(renderToStaticMarkup(<MoveDialog />))
    expect(said).toContain('Payments')
    expect(said).toContain('Chat')
  })

  it('names each free block with the diagram it stands in, and skips the taken and the blocks of the moving tree', async () => {
    await openChoosing([...payments(), ...mover()], 'chat-root', {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    useDiagramStorage(storage)

    const said = words(renderToStaticMarkup(<MoveDialog chosenSystemId="sys-pay" />))
    // The free block of the overview is offered, said with the diagram it stands in.
    expect(said).toContain('block-api')
    expect(said).toContain('Payments overview')
    // A block with an inside takes nobody new, and the moving tree's blocks are not offered.
    expect(said).not.toContain('block-taken')
    expect(said).not.toContain('chat-db')
  })

  it('offers a free block of the destination though the moving tree holds a block of the same id in another diagram', async () => {
    // A block is told apart by the diagram it stands in: two diagrams of different systems may hold
    // blocks of one id, and the one of the system asked for is offered all the same.
    const twin = stored('pay-twin', 'Twin overview', [node('chat-db', 'database')], { systemId: 'sys-pay', parent: { diagramId: 'pay-ledger', blockId: 'ledger-db' } })
    await openChoosing([...payments(), ...mover(), twin], 'chat-root', {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    useDiagramStorage(storage)

    const said = words(renderToStaticMarkup(<MoveDialog chosenSystemId="sys-pay" />))
    expect(said).toContain('chat-db')
  })

  it('begins each choosing with no system chosen, whatever the choosing before it had picked', async () => {
    const notes = [stored('notes-root', 'Notes overview', [node('note-db', 'database')], { systemId: 'sys-notes' })]
    await openChoosing([...payments(), ...mover(), ...notes], 'chat-root', {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
      'sys-notes': systemRecord('sys-notes', 'Notes', 'notes-root'),
    })
    useDiagramStorage(storage)
    // The choosing before had the Payments system picked: its blocks were being asked for.
    useUi.setState({ movingIntoPicked: 'sys-pay' })
    expect(words(renderToStaticMarkup(<MoveDialog />))).toContain('block-api')

    // A new choosing begins, for another tree: no system is chosen for it yet.
    useUi.getState().setMovingInto({ childId: 'notes-root' })
    const said = words(renderToStaticMarkup(<MoveDialog />))
    expect(said).toContain('Notes')
    expect(said).toContain('Payments')
    expect(said).not.toContain('block-api')
  })

  it('says plainly when a system has nothing free', async () => {
    await openChoosing([mover()[0]!], 'chat-root', { 'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root') })
    useDiagramStorage(storage)

    const said = words(renderToStaticMarkup(<MoveDialog chosenSystemId="sys-chat" />))
    expect(said).toContain('No free block in this system')
  })

  it('says plainly when there is no other system at all', async () => {
    await openChoosing([mover()[0]!], 'chat-root', { 'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root') })
    useDiagramStorage(storage)

    const said = words(renderToStaticMarkup(<MoveDialog />))
    expect(said).toContain('No other system is kept in this browser')
  })

  it('says what cannot be moved while what is on screen cannot be changed', async () => {
    await openChoosing([...payments(), ...mover()], 'chat-root', {
      'sys-pay': systemRecord('sys-pay', 'Payments', 'pay-root'),
      'sys-chat': systemRecord('sys-chat', 'Chat', 'chat-root'),
    })
    useDiagramStorage(storage)
    useUi.setState({ viewOnly: true })

    expect(words(renderToStaticMarkup(<MoveDialog />))).toContain('Nothing can be moved')
  })
})

/** What the page says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
