import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MapPanel } from './MapPanel.tsx'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { systemSummaries } from './systemSummaries.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram, SystemRecord } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

let storage: StorageLike

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ paletteTab: 'map', mapFolded: {} })
})

/** Puts a save in the browser's storage, the way the page would have read it. */
const seed = (saved: Saved) => saveSaved(saved, storage)

/** The markup of one row of the menu: its whole button, so its counts and check are read with it. */
const rowHtml = (html: string, id: string): string => {
  const at = html.indexOf(`data-id="${id}"`)
  if (at === -1) return ''
  const start = html.lastIndexOf('<button', at)
  const next = html.indexOf('data-id="', at + 1)
  const end = next === -1 ? html.length : html.lastIndexOf('<button', next)
  return html.slice(start, end === -1 ? html.length : end)
}

describe('systemSummaries', () => {
  it('counts the diagrams and the open questions of each system, sorted by name, with the system\'s updatedAt as lastOpened', () => {
    const systems: Record<string, SystemRecord> = {
      's-gamma': systemRecord('s-gamma', 'gamma', 'g-top', { updatedAt: '2026-12-03T00:00:00.000Z' }),
      's-alpha': systemRecord('s-alpha', 'alpha', 'a-top', { updatedAt: '2026-12-01T00:00:00.000Z' }),
      's-beta': systemRecord('s-beta', 'Beta', 'b-top', { updatedAt: '2026-12-02T00:00:00.000Z' }),
    }
    const diagrams: StoredDiagram[] = [
      stored('a-1', 'A one', [], { systemId: 's-alpha' }),
      stored('a-2', 'A two', [], { systemId: 's-alpha' }),
      stored('b-1', 'B one', [], { systemId: 's-beta' }),
    ]
    const questions: Record<string, number> = { 'a-1': 3, 'a-2': 1, 'b-1': 2 }

    const summaries = systemSummaries(systems, diagrams, (diagram) => questions[diagram.id] ?? 0)

    expect(summaries.map((one) => one.name)).toEqual(['alpha', 'Beta', 'gamma'])
    expect(summaries[0]).toEqual({ id: 's-alpha', name: 'alpha', diagrams: 2, questions: 4, lastOpened: '2026-12-01T00:00:00.000Z' })
    expect(summaries[1]).toEqual({ id: 's-beta', name: 'Beta', diagrams: 1, questions: 2, lastOpened: '2026-12-02T00:00:00.000Z' })
    // A system of no diagrams is still listed, with nothing counted.
    expect(summaries[2]).toEqual({ id: 's-gamma', name: 'gamma', diagrams: 0, questions: 0, lastOpened: '2026-12-03T00:00:00.000Z' })
  })
})

describe('the system switcher', () => {
  it('lists the systems with their counts when open, the current one checked, with new and rename beneath', () => {
    // Beta, the system the visitor is in, holds two diagrams asking two questions between them
    // (a service and a database ask one each, as the map's own rows count them); alpha holds one
    // asking nothing.
    const betaTop = stored('beta-top', 'Beta top', [node('bx', 'service'), node('by', 'database')], { systemId: 'sys-beta' })
    const betaIn = stored('beta-in', 'Beta inside', [], { systemId: 'sys-beta', parent: { diagramId: 'beta-top', blockId: 'bx' } })
    const alphaTop = stored('alpha-top', 'Alpha top', [], { systemId: 'sys-alpha' })
    const saved = savedWith([alphaTop, betaTop, betaIn], {
      systems: { 'sys-alpha': systemRecord('sys-alpha', 'alpha system', 'alpha-top'), 'sys-beta': systemRecord('sys-beta', 'Beta system', 'beta-top') },
      open: 'beta-top',
    })
    seed(saved)

    const html = renderToStaticMarkup(<SystemSwitcher initiallyOpen />)

    expect(html).toContain('role="menu"')
    expect(html).toContain('aria-haspopup="menu"')
    expect(html).toContain('aria-expanded="true"')
    const betaRow = rowHtml(html, 'sys-beta')
    const alphaRow = rowHtml(html, 'sys-alpha')
    expect(betaRow).toContain('Beta system')
    expect(betaRow).toContain('2 diagrams')
    expect(betaRow).toContain('2 open questions')
    expect(betaRow).toContain('role="menuitemradio"')
    expect(betaRow).toContain('aria-checked="true"')
    expect(alphaRow).toContain('alpha system')
    expect(alphaRow).toContain('1 diagram')
    expect(alphaRow).not.toContain('open question')
    expect(alphaRow).toContain('aria-checked="false"')
    // The systems come first, and the two naming items after them.
    expect(html).toContain('New system')
    expect(html).toContain('Rename system')
    expect(html.indexOf('Beta system')).toBeLessThan(html.indexOf('New system'))
    // Each row says when the system was last visited, the way dates are said here.
    expect(betaRow).toContain('opened 15 Dec')
    expect(alphaRow).toContain('opened 15 Dec')
  })

  it('with no system to name, still offers the systems kept and a new one, with none of them checked', () => {
    // The diagram on show belongs to no system, so the switcher has no row to check: it says what
    // it is for, plainly, and its menu lists the systems kept as plain items, with a new one to
    // make — and no rename, for there is nothing here to name anew.
    const stray = stored('stray-top', 'Stray', [node('x', 'service')], { systemId: '' })
    const kept = stored('kept-top', 'Kept top', [node('x', 'service')], { systemId: 'kept-s' })
    const saved = savedWith([stray, kept], { systems: { 'kept-s': systemRecord('kept-s', 'Kept system', 'kept-top') }, open: 'stray-top' })
    seed(saved)

    const html = renderToStaticMarkup(<SystemSwitcher initiallyOpen />)

    expect(html).toContain('aria-label="Systems"')
    expect(html).toContain('role="menu"')
    expect(html).toContain('Kept system')
    expect(html).not.toContain('menuitemradio')
    expect(html).not.toContain('aria-checked')
    expect(html).toContain('New system')
    expect(html).not.toContain('Rename system')
  })

  it('stands shut without a menu until it is asked to open, saying the system the visitor is in', () => {
    const top = stored('beta-top', 'Beta top', [node('bx', 'service')], { systemId: 'sys-beta' })
    const saved = savedWith([top], { systems: { 'sys-beta': systemRecord('sys-beta', 'Beta system', 'beta-top') }, open: 'beta-top' })
    seed(saved)

    const html = renderToStaticMarkup(<SystemSwitcher />)

    expect(html).toContain('aria-label="System: Beta system"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('role="menu"')
  })

  it('draws the trigger as the initials when compact, with the whole name and initials in its label', () => {
    const top = stored('a-top', 'A top', [node('x', 'service')], { systemId: 'sys-a' })
    const saved = savedWith([top], { systems: { 'sys-a': systemRecord('sys-a', 'Payments platform', 'a-top') }, open: 'a-top' })
    seed(saved)

    const html = renderToStaticMarkup(<SystemSwitcher compact />)

    expect(html).toContain('>PP</button>')
    expect(html).toContain('title="Payments platform"')
    expect(html).toContain('aria-label="System: Payments platform (PP)"')
  })

  it('stands at the top of the map panel, above the filter box', () => {
    const top = stored('a-top', 'A top', [node('x', 'service')], { systemId: 'sys-a' })
    const saved = savedWith([top], { systems: { 'sys-a': systemRecord('sys-a', 'Payments platform', 'a-top') }, open: 'a-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="a-top" />)

    const trigger = html.indexOf('aria-haspopup="menu"')
    expect(trigger).toBeGreaterThan(-1)
    expect(html.indexOf('Filter diagrams')).toBeGreaterThan(trigger)
  })
})

describe("the keys of the switcher's menu", () => {
  /*
   * What a key does in the open menu is decided in handlers that need a page to be pressed in, and
   * the static markup here cannot press one. The source is read instead, the way the row menu's
   * keys are (MapPanel.test.tsx): the menu keeps every key that lands in it so nothing behind it
   * reads them, the arrows walk its items, and Esc hands the focus back to the trigger.
   */
  const [source] = Object.values(import.meta.glob<string>('./SystemSwitcher.tsx', { eager: true, query: '?raw', import: 'default' }))

  // SystemSwitcher.shareActions.test.tsx checks that Escape gives the focus back.
  it('keeps its keys to themselves and walks its items', () => {
    // The menu stops every key at its edge before it reads any of them.
    const menu = source!.slice(source!.indexOf('const onMenuKeyDown'))
    expect(menu.indexOf('event.stopPropagation()')).toBeGreaterThan(-1)
    expect(menu.indexOf('event.stopPropagation()')).toBeLessThan(menu.indexOf("event.key === 'Escape'"))
    // The arrows walk the items round, and Home and End jump to the two ends, as the canvas's menu does.
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) expect(menu).toContain(`'${key}'`)
    expect(menu).toContain('% items.length')
    // The walk reaches the checked rows too, not only the plain items.
    expect(source).toContain(`'[role="menuitem"], [role="menuitemradio"]'`)
    // The naming box keeps its keys to itself as well: Enter confirms, and nothing typed walks the menu.
    const box = source!.slice(source!.indexOf('const onNameKeyDown'))
    expect(box.indexOf('event.stopPropagation()')).toBeGreaterThan(-1)
    expect(box.indexOf('event.stopPropagation()')).toBeLessThan(box.indexOf("event.key === 'Enter'"))
  })
})


describe('the keys come back after the key that closed the menu is let go', () => {
  it('the trigger takes its focus back only on the keyup of the Enter that confirmed a name', () => {
    const [source] = Object.values(import.meta.glob<string>('./SystemSwitcher.tsx', { eager: true, query: '?raw', import: 'default' }))

    // The focus-back waits for the keyup: a focus given on the keydown would let the browser press
    // the button with the keyup, and the menu would stand open again.
    expect(source).toMatch(/const letGo = \(event: globalThis\.KeyboardEvent\) => \{[\s\S]*?event\.key !== 'Enter'[\s\S]*?giveBack\(\)/)
    expect(source).toMatch(/window\.addEventListener\('keyup', letGo\)/)
    // The pointer's way puts the keys back only when the page is not holding any of them.
    expect(source).toMatch(/document\.activeElement === document\.body\) giveBack\(\)/)
  })
})

describe('the way of taking a system away', () => {
  it('offers Delete system beside Rename, and the ask carries the name and the count', () => {
    const [source] = Object.values(import.meta.glob<string>('./SystemSwitcher.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(source).toMatch(/Delete system\s*<\/button>/)
    expect(source).toMatch(/setDeleting\(\{ kind: 'system', systemId: current\.id, name: current\.name, diagrams/)
  })
})

/*
 * A system that holds one diagram can join another (the systems change, phase 5B): the menu offers
 * the move, the same choosing the migration report offers. A system with more in it is not asked —
 * its diagrams are not strays.
 */
describe('the move into a system, offered in the menu', () => {
  it('offers the move for a system of one diagram, and not for one that holds more', async () => {
    const pay = systemRecord('sys-pay', 'Payments', 'pay-root')
    const chat = systemRecord('sys-chat', 'Chat', 'chat-root')
    const diagrams: StoredDiagram[] = [
      stored('pay-root', 'Payments overview', [node('block-api', 'service')], { systemId: 'sys-pay' }),
      stored('pay-ledger', 'Ledger, inside', [], { systemId: 'sys-pay', parent: { diagramId: 'pay-root', blockId: 'block-api' } }),
      stored('chat-root', 'Chat overview', [node('chat-db', 'database')], { systemId: 'sys-chat' }),
    ]
    seed(savedWith(diagrams, { open: 'chat-root', systems: { 'sys-pay': pay, 'sys-chat': chat } }))
    useDiagrams.setState({ listing: diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })), id: 'chat-root', name: 'Chat overview' })

    const withOne = renderToStaticMarkup(<SystemSwitcher initiallyOpen />)
    expect(words(withOne)).toContain('Move into a system…')
    expect(withOne).toContain('lucide-chevron-down')
    const positions = ['New system', 'Rename system', 'Move into a system…', 'role="separator"', 'Delete system'].map(label => withOne.indexOf(label))
    expect(Math.min(...positions)).toBeGreaterThan(0)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))

    // The same menu, from the Payments system with two diagrams of its own: no offer to move.
    seed(savedWith(diagrams, { open: 'pay-root', systems: { 'sys-pay': pay, 'sys-chat': chat } }))
    useDiagrams.setState({ listing: diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })), id: 'pay-root', name: 'Payments overview' })
    await useDiagram.getState().open(diagrams.find((diagram) => diagram.id === 'pay-root')!.model)
    const withMore = renderToStaticMarkup(<SystemSwitcher initiallyOpen />)
    expect(words(withMore)).not.toContain('Move into a system…')
  })
})

/** What the page says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
