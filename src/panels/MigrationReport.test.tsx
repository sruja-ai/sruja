import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react/jsx-dev-runtime', { spy: true })
// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { node, stored } from '../testing/fixtures.ts'
import type { MigrationReport } from '../io/migrate.ts'
import type { StorageLike } from '../io/storage.ts'
import { pressBesideDialog } from '../testing/pressBesideDialog.ts'
import { MigrationReportSheet } from './MigrationReport.tsx'

/*
 * The report a migration shows once (the systems change, phase 5B): what was gathered into systems
 * and what it cost — the links that could not stand, told in the words of the reasons. The names are
 * read from the tree as it stands now, for the report may be old; a link's ends may have been moved,
 * renamed or removed since.
 */

const theReport: MigrationReport = {
  systems: [
    { id: 'pay', name: 'Payments', diagramCount: 2 },
    { id: 'lone', name: 'Lonely', diagramCount: 1 },
  ],
  standalone: [{ id: 'lone', name: 'Lonely' }],
  dropped: [
    { from: 'pay-root', fromName: 'Payments overview', block: 'block-x', to: 'pay-ledger', toName: 'Ledger, inside', reason: 'duplicate-parent' },
    { from: 'gone', fromName: 'Gone', block: 'b', to: 'y', toName: 'Y', reason: 'missing-target' },
  ],
}

/** The browser's storage the diagrams are kept in, filled anew for each test. */
let storage: StorageLike

/** The kept save the names are read from: a Payments system of two diagrams, and the lone one. */
const seedKept = async (): Promise<void> => {
  const entries = new Map<string, string>()
  storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  useDiagrams.setState(createDiagramsState(), true)
  const root = stored('pay-root', 'Payments overview', [node('block-x', 'service'), node('block-free', 'service')], { systemId: 'pay' })
  const ledger = stored('pay-ledger', 'Ledger, inside', [node('l', 'database')], { systemId: 'pay', parent: { diagramId: 'pay-root', blockId: 'block-x' } })
  const lone = stored('lone', 'Lonely', [node('lone-node', 'service')], { systemId: 'lone' })
  const { saveSaved } = await import('../io/storage.ts')
  saveSaved(
    {
      version: 3,
      open: 'pay-root',
      prefs: {},
      diagrams: [root, ledger, lone],
      systems: {
        pay: { id: 'pay', name: 'Payments', rootDiagramId: 'pay-root', createdAt: '', updatedAt: '' },
        lone: { id: 'lone', name: 'Lonely', rootDiagramId: 'lone', createdAt: '', updatedAt: '' },
      },
    },
    storage,
  )
  useDiagrams.setState({
    listing: [
      { id: 'pay-root', name: 'Payments overview', savedAt: 1 },
      { id: 'pay-ledger', name: 'Ledger, inside', savedAt: 1 },
      { id: 'lone', name: 'Lonely', savedAt: 1 },
    ],
    id: 'pay-root',
    name: 'Payments overview',
  })
  await useDiagram.getState().open(root.model)
}

describe('the report of the migration', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
  })

  it('is not on the page when there is nothing to report', () => {
    useUi.setState({ migrationReport: null })
    expect(renderToStaticMarkup(<MigrationReportSheet />)).toBe('')
  })

  it('says what was gathered into systems, and asks once more for the standalone ones', async () => {
    await seedKept()
    useDiagramStorage(storage)
    useUi.setState({ migrationReport: { at: 1234, report: theReport } })

    const said = words(renderToStaticMarkup(<MigrationReportSheet />))
    expect(said).toContain('Your diagrams are now grouped into systems.')
    expect(said).toContain('Payments')
    expect(said).toContain('2 diagrams')
    // The standalone ones are gathered, and each is offered the way in.
    expect(said).toContain('Standalone diagrams')
    expect(said).toContain('Move “Lonely” into a system…')
  })

  it('tells the links that could not stand, in the words of their reasons', async () => {
    await seedKept()
    useDiagramStorage(storage)
    useUi.setState({ migrationReport: { at: 1234, report: theReport } })

    const said = words(renderToStaticMarkup(<MigrationReportSheet />))
    expect(said).toContain('another block opened the same diagram first')
    expect(said).toContain('the diagram it opened is not kept')
  })

  it('is a real dialog over the page, and says the ends of an old link by their names', async () => {
    await seedKept()
    const named: MigrationReport = {
      systems: [{ id: 'pay', name: 'Payments', diagramCount: 2 }],
      standalone: [{ id: 'lone', name: 'Lonely' }],
      dropped: [{ from: 'vanished-id', fromName: 'Vanished diagram', block: 'b', to: 'pay-ledger', toName: 'Ledger, inside', reason: 'missing-target' }],
    }
    useUi.setState({ migrationReport: { at: 9, report: named } })

    const html = renderToStaticMarkup(<MigrationReportSheet />)
    // The house dialog card, not a card of its own invention: Escape, the dimmed page, the focus.
    expect(html).toContain('class="dialog"')
    const said = words(html)
    // The end that is gone is said by the name the migration knew it by, not by its id.
    expect(said).toContain('Vanished diagram')
    expect(said).not.toContain('vanished-id')
  })

  it('stays through a press beside it, since it is shown only once', async () => {
    await seedKept()
    useUi.setState({ migrationReport: { at: 1234, report: theReport } })
    renderToStaticMarkup(<MigrationReportSheet />)
    pressBesideDialog()
    expect(useUi.getState().migrationReport).not.toBeNull()
  })

  it('offers the way in only to the ones that still stand alone, by the tree as it stands now', async () => {
    await seedKept()
    useDiagramStorage(storage)
    useUi.setState({ migrationReport: { at: 1234, report: theReport } })
    // The lone one has been moved into the Payments system since the migration: it is not asked again.
    const { loadSaved, saveSaved } = await import('../io/storage.ts')
    const kept = loadSaved(storage).saved!
    const moved = { ...kept.diagrams.find((one) => one.id === 'lone')!, systemId: 'pay', parent: { diagramId: 'pay-root', blockId: 'block-free' } }
    saveSaved(
      { ...kept, diagrams: kept.diagrams.map((one) => (one.id === 'lone' ? moved : one)), systems: { pay: kept.systems['pay']! } },
      storage,
    )
    useDiagrams.setState({ listing: [{ id: 'pay-root', name: 'Payments overview', savedAt: 1 }, { id: 'pay-ledger', name: 'Ledger, inside', savedAt: 1 }, { id: 'lone', name: 'Lonely', savedAt: 1 }] })

    const said = words(renderToStaticMarkup(<MigrationReportSheet />))
    expect(said).not.toContain('Move “Lonely” into a system…')
  })

  it('waits for the other blocking dialogs before it is read', () => {
    const [app] = Object.values(import.meta.glob<string>('../App.tsx', { eager: true, query: '?raw', import: 'default' }))
    // The plan defers the report during a presentation or another blocking dialog: the naming or
    // the deleting asks, as well as a talk on show.
    expect(app).toMatch(/describing|deleting/)
    expect(app).toMatch(/presenting/)
  })

  it('reads the names of the ends of a link from the tree as it stands now', async () => {
    await seedKept()
    useDiagramStorage(storage)
    useUi.setState({ migrationReport: { at: 1234, report: theReport } })

    const said = words(renderToStaticMarkup(<MigrationReportSheet />))
    // The end that is kept is named; the one that is gone is named by what the report called it.
    expect(said).toContain('Payments overview')
    expect(said).toContain('Gone')
    expect(said).not.toContain('gone')
  })
})

/** What the page says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
