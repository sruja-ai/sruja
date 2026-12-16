import { beforeEach, describe, expect, it, vi } from 'vitest'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
import { renderToStaticMarkup } from 'react-dom/server'
import { MapPanel } from './MapPanel.tsx'
import { focusMapFilter } from './mapFilter.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { ModelNode } from '../model/types.ts'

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

/** A block with the label it shows, since a node fixture is called by its id. */
const block = (id: string, label: string): ModelNode => ({ ...node(id, 'service'), name: label })

/** The markup of one row: its whole li, so the attributes before its data-id are read with it. */
const rowHtml = (html: string, id: string): string => {
  const at = html.indexOf(`data-id="${id}"`)
  if (at === -1) return ''
  const start = html.lastIndexOf('<li', at)
  const next = html.indexOf('data-id="', at + 1)
  const end = next === -1 ? html.length : html.lastIndexOf('<li', next)
  return html.slice(start, end === -1 ? html.length : end)
}

/** Puts a save in the browser's storage, the way the page would have read it. */
const seed = (saved: Saved) => saveSaved(saved, storage)

describe('the Map tab', () => {
  it('shows the current system only, and turns to another system when one of its diagrams is opened', async () => {
    const sysA = systemRecord('sys-a', 'Payments platform', 'a-top')
    const sysB = systemRecord('sys-b', 'Chat system', 'b-top')
    const aTop = stored('a-top', 'A top', [block('pa', 'Payment API')], { systemId: 'sys-a' })
    const aIn = stored('a-in', 'A inside', [node('pdb', 'database')], { systemId: 'sys-a', parent: { diagramId: 'a-top', blockId: 'pa' } })
    const bTop = stored('b-top', 'B top', [block('cb', 'Chat block')], { systemId: 'sys-b' })
    const bIn = stored('b-in', 'B inside', [node('cdb', 'database')], { systemId: 'sys-b', parent: { diagramId: 'b-top', blockId: 'cb' } })
    const saved = savedWith([bTop, aTop, aIn, bIn], { systems: { 'sys-a': sysA, 'sys-b': sysB }, open: 'a-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="a-top" />)

    expect(html).toContain('A top')
    expect(html).toContain('A inside')
    expect(html).not.toContain('B top')
    expect(html).not.toContain('B inside')
    // The tree carries the system's name, and it is the system the open diagram belongs to.
    expect(html).toContain('aria-label="Payments platform"')

    await useDiagrams.getState().open('b-top')
    const next = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} />)

    expect(next).toContain('B top')
    expect(next).toContain('B inside')
    expect(next).not.toContain('A top')
    expect(next).not.toContain('A inside')
    expect(next).toContain('aria-label="Chat system"')
  })

  it('draws each diagram of the system once', () => {
    const top = stored('once-top', 'Orders platform', [block('api', 'Payment API')], { systemId: 'once-s' })
    const inOne = stored('once-in', 'Payment, inside', [node('db', 'database')], { systemId: 'once-s', parent: { diagramId: 'once-top', blockId: 'api' } })
    const deep = stored('once-deep', 'Deep corner', [node('x', 'service')], { systemId: 'once-s', parent: { diagramId: 'once-in', blockId: 'db' } })
    const saved = savedWith([top, inOne, deep], { systems: { 'once-s': systemRecord('once-s', 'Orders platform', 'once-top') }, open: 'once-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="once-top" />)

    for (const id of ['once-top', 'once-in', 'once-deep']) {
      expect(html.match(new RegExp(`data-id="${id}"`, 'g'))).toHaveLength(1)
    }
  })

  it('leaves out the old sections: nothing recent, nothing unlinked, no wordy hint, no owner filter', () => {
    const top = stored('gone-top', 'Orders platform', [{ ...block('api', 'Payment API'), about: { owner: 'Payments team' } }], { systemId: 'gone-s' })
    const inOne = stored('gone-in', 'Payment, inside', [node('db', 'database')], { systemId: 'gone-s', parent: { diagramId: 'gone-top', blockId: 'api' } })
    // A diagram that belongs to no system would once have been listed under "Not linked".
    const loose = stored('gone-loose', 'Loose', [node('x', 'service')], { systemId: '' })
    const saved = savedWith([top, inOne, loose], { systems: { 'gone-s': systemRecord('gone-s', 'Orders platform', 'gone-top') }, open: 'gone-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="gone-top" />)

    expect(html).toContain('Payment, inside')
    expect(html).not.toContain('Recent')
    expect(html).not.toContain('Not linked')
    expect(html).not.toContain('The diagrams of this system')
    expect(html).not.toContain('Filter map by owner')
  })

  it('names the block a child expands, and shows the questions of the row and of everything beneath it', () => {
    // The root asks 2 of its own; the payment inside asks 5, the ledger inside 2, and the corner
    // inside the payment asks nothing. So the root carries 2 and 9, the ledger one 2, the corner none.
    const root = model([block('api', 'Payment API'), { ...node('db', 'database'), name: 'Ledger db' }])
    root.layout = { db: { x: 0, y: 0, w: 200, h: 64 }, api: { x: 0, y: 200, w: 200, h: 64 } }
    const payment = model([block('gate', 'Gate'), node('store', 'database')], [edge('gate', 'store')])
    const ledger = model([node('t1', 'service'), node('t2', 'database')])
    const saved = savedWith(
      [
        stored('badge-top', 'Orders platform', root.nodes, { systemId: 'badge-s', model: root }),
        stored('badge-api', 'Payment, inside', payment.nodes, { systemId: 'badge-s', model: payment, parent: { diagramId: 'badge-top', blockId: 'api' } }),
        stored('badge-db', 'Ledger, inside', ledger.nodes, { systemId: 'badge-s', model: ledger, parent: { diagramId: 'badge-top', blockId: 'db' } }),
        stored('badge-quiet', 'Quiet corner', [], { systemId: 'badge-s', model: model([]), parent: { diagramId: 'badge-api', blockId: 'gate' } }),
      ],
      { systems: { 'badge-s': systemRecord('badge-s', 'Orders platform', 'badge-top') }, open: 'badge-top' },
    )
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="badge-top" />)

    expect(html).toContain('· from Payment API')
    const rootRow = rowHtml(html, 'badge-top')
    expect(rootRow).toContain('map-tree__questions">2</span>')
    expect(rootRow).toContain('map-tree__total">· 9</span>')
    // Its own count is all the ledger's subtree asks, so one number stands for both.
    const dbRow = rowHtml(html, 'badge-db')
    expect(dbRow).toContain('map-tree__questions">2</span>')
    expect(dbRow).not.toContain('map-tree__total')
    // Nothing asked here or beneath: no badge at all.
    const quietRow = rowHtml(html, 'badge-quiet')
    expect(quietRow).not.toContain('map-tree__questions')
    expect(quietRow).not.toContain('map-tree__total')
  })

  it('levels the rows from the root down, and selects only the diagram on show', () => {
    const top = stored('pick-top', 'Orders platform', [block('api', 'Payment API')], { systemId: 'pick-s' })
    const inOne = stored('pick-in', 'Payment, inside', [node('db', 'database')], { systemId: 'pick-s', parent: { diagramId: 'pick-top', blockId: 'api' } })
    const deep = stored('pick-deep', 'Deep corner', [node('x', 'service')], { systemId: 'pick-s', parent: { diagramId: 'pick-in', blockId: 'db' } })
    const saved = savedWith([top, inOne, deep], { systems: { 'pick-s': systemRecord('pick-s', 'Orders platform', 'pick-top') }, open: 'pick-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="pick-in" />)

    expect(rowHtml(html, 'pick-top')).toContain('aria-level="1"')
    expect(rowHtml(html, 'pick-in')).toContain('aria-level="2"')
    expect(rowHtml(html, 'pick-deep')).toContain('aria-level="3"')
    expect(rowHtml(html, 'pick-top')).toContain('aria-selected="false"')
    expect(rowHtml(html, 'pick-in')).toContain('aria-selected="true"')
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
  })

  it('opens the way to the diagram on show, even where the map holds rows folded', () => {
    const top = stored('fold-top', 'Orders platform', [block('api', 'Payment API')], { systemId: 'fold-s' })
    const inOne = stored('fold-in', 'Payment, inside', [node('db', 'database')], { systemId: 'fold-s', parent: { diagramId: 'fold-top', blockId: 'api' } })
    const deep = stored('fold-deep', 'Deep corner', [node('x', 'service')], { systemId: 'fold-s', parent: { diagramId: 'fold-in', blockId: 'db' } })
    const saved = savedWith([top, inOne, deep], { systems: { 'fold-s': systemRecord('fold-s', 'Orders platform', 'fold-top') }, open: 'fold-top' })
    seed(saved)
    useUi.setState({ mapFolded: { 'fold-s': ['fold-top', 'fold-in'] } })

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="fold-deep" />)

    expect(html).toContain('data-id="fold-deep"')
    expect(rowHtml(html, 'fold-top')).toContain('aria-expanded="true"')
    expect(rowHtml(html, 'fold-in')).toContain('aria-expanded="true"')
  })

  it('holds the indent at its deepest level', () => {
    const chain = []
    for (let n = 0; n <= 9; n++) {
      chain.push(
        stored(`deep-${n}`, `Level ${n}`, [block(`step-${n}`, `Step ${n}`)], {
          systemId: 'deep-s',
          parent: n === 0 ? null : { diagramId: `deep-${n - 1}`, blockId: `step-${n - 1}` },
        }),
      )
    }
    const saved = savedWith(chain, { systems: { 'deep-s': systemRecord('deep-s', 'Chain', 'deep-0') }, open: 'deep-0' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="deep-0" />)

    // Level 8 still steps in one more level; level 9 and beyond hold at the cap.
    expect(rowHtml(html, 'deep-7')).toContain('84px')
    expect(rowHtml(html, 'deep-8')).toContain('96px')
    expect(rowHtml(html, 'deep-9')).toContain('96px')
    expect(html).not.toContain('108px')
  })

  it('shows the root of a system with nothing inside it, and the hint to zoom in', () => {
    const solo = stored('solo-top', 'Solo platform', [node('x', 'service')], { systemId: 'solo-s' })
    const saved = savedWith([solo], { systems: { 'solo-s': systemRecord('solo-s', 'Solo platform', 'solo-top') }, open: 'solo-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="solo-top" />)

    expect(html).toContain('data-id="solo-top"')
    expect(html).toContain('Zoom into a block to add detail.')
  })

  it('says nothing of other systems when the diagram on show belongs to none, and offers a way back in', () => {
    const stray = stored('stray-top', 'Stray', [node('x', 'service')], { systemId: '' })
    const kept = stored('kept-top', 'Kept platform', [node('x', 'service')], { systemId: 'kept-s' })
    const saved = savedWith([stray, kept], { systems: { 'kept-s': systemRecord('kept-s', 'Kept platform', 'kept-top') }, open: 'stray-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="stray-top" />)

    // The hint tells the truth about the stray: nothing of a system stands here, so the words are
    // the switcher's, not the one-diagram-system's. The switcher stands above it, ready to move.
    expect(html).toContain('Pick a system, or make a new one.')
    expect(html).toContain('aria-label="Systems"')
    expect(html).not.toContain('data-id=')
    expect(html).not.toContain('Kept platform')
  })

  it('disables the chevron of a row the way to the diagram on show holds open, saying why', () => {
    const top = stored('honest-top', 'Orders platform', [block('one', 'One'), block('two', 'Two')], { systemId: 'honest-s' })
    const inOne = stored('honest-one', 'One, inside', [node('x', 'service')], { systemId: 'honest-s', parent: { diagramId: 'honest-top', blockId: 'one' } })
    const deep = stored('honest-deep', 'Deep corner', [node('y', 'service')], { systemId: 'honest-s', parent: { diagramId: 'honest-one', blockId: 'x' } })
    const inTwo = stored('honest-two', 'Two, inside', [node('z', 'service')], { systemId: 'honest-s', parent: { diagramId: 'honest-top', blockId: 'two' } })
    const saved = savedWith([top, inOne, deep, inTwo], { systems: { 'honest-s': systemRecord('honest-s', 'Orders platform', 'honest-top') }, open: 'honest-deep' })
    seed(saved)
    useUi.setState({ mapFolded: { 'honest-s': ['honest-top', 'honest-one', 'honest-two'] } })

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="honest-deep" />)

    // The ancestors stand open because the way to the diagram on show runs through them: their
    // chevrons say so, and a press there would write a fold that changes nothing on the page.
    const root = rowHtml(html, 'honest-top')
    expect(root).toContain('aria-expanded="true"')
    expect(root).toContain('disabled')
    expect(root).toContain('aria-disabled="true"')
    expect(root).toContain('On the way to the open diagram')
    expect(rowHtml(html, 'honest-one')).toContain('On the way to the open diagram')
    // A fold of a row off the way is the person's own: its chevron works as it always did.
    const own = rowHtml(html, 'honest-two')
    expect(own).toContain('aria-expanded="false"')
    expect(own).not.toContain('disabled')
    expect(own).not.toContain('aria-disabled')
    expect(own).not.toContain('On the way to the open diagram')
  })

  it('keeps the buttons of a row out of the tab order: the line roves, its chevron and menu do not', () => {
    const top = stored('tab-top', 'Orders platform', [block('api', 'Payment API')], { systemId: 'tab-s' })
    const inOne = stored('tab-in', 'Payment, inside', [node('db', 'database')], { systemId: 'tab-s', parent: { diagramId: 'tab-top', blockId: 'api' } })
    const saved = savedWith([top, inOne], { systems: { 'tab-s': systemRecord('tab-s', 'Orders platform', 'tab-top') }, open: 'tab-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="tab-top" />)

    // Two row-internal buttons on the parent row — its chevron and its menu — and neither is a
    // stop for Tab; the row's own line carries the one stop a row has.
    const row = rowHtml(html, 'tab-top')
    expect(row.match(/tabindex="-1"/g)).toHaveLength(2)
    expect(row).toMatch(/map-tree__twisty[^>]*tabindex="-1"/)
    expect(row).toMatch(/map-tree__more[^>]*tabindex="-1"/)
  })
})

describe('the filter box', () => {
  it('narrows the tree to the rows the text says, keeps the way up to each even through a fold, and marks the words in the name', () => {
    const top = stored('hl-top', 'Orders platform', [block('hdb', 'Ledger db'), block('hap', 'Payment API')], { systemId: 'hl-s' })
    const inLedger = stored('hl-ledger', 'Ledger, inside', [node('hstore', 'database')], { systemId: 'hl-s', parent: { diagramId: 'hl-top', blockId: 'hdb' } })
    const inPay = stored('hl-pay', 'Payment, inside', [block('hgate', 'Gate')], { systemId: 'hl-s', parent: { diagramId: 'hl-top', blockId: 'hap' } })
    const deep = stored('hl-deep', 'Gateway inside', [node('hrule', 'service')], { systemId: 'hl-s', parent: { diagramId: 'hl-pay', blockId: 'hgate' } })
    const saved = savedWith([top, inLedger, inPay, deep], { systems: { 'hl-s': systemRecord('hl-s', 'Orders platform', 'hl-top') }, open: 'hl-top' })
    seed(saved)
    useUi.setState({ mapFolded: { 'hl-s': ['hl-top'] } })

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="hl-top" filter="ledger" />)

    // The payment branch says nothing of a ledger, so it and everything beneath it are out, while
    // the ledger's way up shows even where the map holds the root folded.
    expect(html).toContain('data-id="hl-top"')
    expect(html).toContain('data-id="hl-ledger"')
    expect(rowHtml(html, 'hl-top')).toContain('aria-expanded="true"')
    expect(html).not.toContain('data-id="hl-pay"')
    expect(html).not.toContain('data-id="hl-deep"')
    // The words are marked where the visible name says them; the root was picked by a block drawn
    // inside it, so its own name stands unmarked.
    expect(rowHtml(html, 'hl-ledger')).toContain('<mark class="map-tree__hit">Ledger</mark>')
    expect(rowHtml(html, 'hl-top')).not.toContain('<mark')
  })

  it('says when nothing says the text, with the way back to the whole tree', () => {
    const top = stored('none-top', 'Orders platform', [block('hap', 'Payment API')], { systemId: 'none-s' })
    const inPay = stored('none-pay', 'Payment, inside', [node('hdb', 'database')], { systemId: 'none-s', parent: { diagramId: 'none-top', blockId: 'hap' } })
    const saved = savedWith([top, inPay], { systems: { 'none-s': systemRecord('none-s', 'Orders platform', 'none-top') }, open: 'none-top' })
    seed(saved)

    const html = renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="none-top" filter="zzz" />)

    expect(html).toContain('No diagrams match zzz')
    expect(html).toContain('>Clear</button>')
    expect(html).not.toContain('role="tree"')
  })

  it('takes the focus for the box when it shows, and says no when the box is away or hidden', () => {
    const focus = vi.fn()
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'map-filter' ? { offsetParent: {}, focus } : null),
    })
    try {
      expect(focusMapFilter()).toBe(true)
      expect(focus).toHaveBeenCalledOnce()

      vi.stubGlobal('document', { getElementById: () => null })
      expect(focusMapFilter()).toBe(false)

      vi.stubGlobal('document', { getElementById: () => ({ offsetParent: null, focus }) })
      expect(focusMapFilter()).toBe(false)
      expect(focus).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("the keys of a row's own controls", () => {
  /*
   * What a key does for a row's menu, its twisty and its actions trigger is decided in handlers that
   * need a page to be pressed in, and the static markup here cannot press a key with the focus on a
   * menu item. The source is read instead, the way the canvas's keyboard is
   * (src/canvas/keyboard.test.ts): the walking keys of the tree must stand down on a control of the
   * row, and the menu must keep every key that lands in it, so Enter works the thing it sits on and
   * the arrows never walk the rows behind an open menu.
   */
  const [source] = Object.values(import.meta.glob<string>('./MapPanel.tsx', { eager: true, query: '?raw', import: 'default' }))

  it('stand down for the controls of a row, and the menu keeps its own', () => {
    // Esc stands a row's menu down before anything else reads the key.
    const standsDown = source!.indexOf("if (event.key === 'Escape' && menuRow !== null)")
    // The tree's walking keys stand down on a button (the twisty, the actions trigger, a menu item),
    // on the rename box, or anywhere inside the open menu.
    const standsOutOfControls = source!.indexOf(`event.target.closest('button, input, [role="menu"]')`)
    // The walk reads the folds the rows stand by as shown — a row the filter holds open behaves as
    // the open parent it shows as — and not the folds the system holds.
    const walk = source!.indexOf('const command = treeKey(rows, at, event.key, shownFolded)')
    expect(standsDown).toBeGreaterThan(-1)
    expect(standsOutOfControls).toBeGreaterThan(standsDown)
    expect(walk).toBeGreaterThan(standsOutOfControls)
    expect(source).toMatch(/event\.target\.closest\('button, input, \[role="menu"\]'\) : null\s*\n\s*if \(control !== null\) return/)
    // The menu keeps every key that bubbles into it, Escape among them.
    expect(source).toMatch(/event\.stopPropagation\(\)\s*\n\s*if \(event\.key === 'Escape'\) onMenu\('close'\)/)
  })

  it('takes the focus into the menu when it opens, and a press outside puts it away', () => {
    // The menu's first item takes the focus as soon as the menu opens, the way the switcher's and
    // the canvas's menus start: its own keys — Escape among them — are read there first.
    expect(source).toMatch(/menuRow === null\) return[\s\S]{0,300}?querySelector<HTMLElement>\('\[role="menuitem"\]'\)\?\.focus\(\)/)
    // A press anywhere else puts it away, the way those menus close — and the row takes the keys
    // back. The line the trigger stands on counts as inside, so a second press there still works
    // the toggle.
    expect(source).toMatch(
      /const onPointerDown = \(event: PointerEvent\) => \{\s*if \(event\.target instanceof Node && !openLine\(menuRow\)\?\.contains\(event\.target\)\) putMenuAway\(menuRow, listRef\.current, setMenuRow\)/,
    )
    expect(source).toMatch(/document\.addEventListener\('pointerdown', onPointerDown\)/)
  })

  it('hands the keys back to the row when its menu is put away, and lets an action run its own course', () => {
    // Escape and a press outside stand the menu down, and the row's line takes the focus again, the
    // way the switcher's trigger does — otherwise the focus falls to the page, and the canvas reads
    // the next key from nothing. An action the menu asked for — open, rename, show the block in the
    // parent — runs its own course, and pulls no focus back.
    expect(source).toMatch(/const putMenuAway = \(row: string, list: HTMLUListElement \| null, putDown: \(row: string \| null\) => void\): void => \{\s*putDown\(null\)\s*focusRowLine\(row, list\)/)
    expect(source).toMatch(/if \(command === 'close'\) \{\s*putMenuAway\(id, listRef\.current, setMenuRow\)\s*return/)
    expect(source).toMatch(/if \(event\.key === 'Escape' && menuRow !== null\) \{\s*putMenuAway\(menuRow, listRef\.current, setMenuRow\)/)
    // The action branch stands the menu down without a focus restore.
    expect(source).toMatch(/setMenuRow\(null\)\s*if \(command === 'open'\) openRow\(id\)/)
    // The put-away reads the one line-focus the rename's keys read too.
    expect(source).toMatch(/const putMenuAway = \(row: string, list: HTMLUListElement \| null, putDown: \(row: string \| null\) => void\): void => \{\s*putDown\(null\)\s*focusRowLine\(row, list\)/)
    expect(source).toMatch(/const focusRowLine = \(row: string, list: HTMLUListElement \| null\): void =>/)
  })

  it('hands the keys back to the row when its rename is done from the keys, and resolves it once', () => {
    // Enter and Escape finish the box where it stands: the row's line takes the focus while the box
    // is still mounted, so the focus never falls to the page for the canvas to read. The blur that
    // follows the box away reads none of it — the rename resolves once, on the key that resolved it.
    // A blur from a press elsewhere keeps its own course: it commits, and steals no focus.
    expect(source).toMatch(/if \(event\.key === 'Enter'\) \{\s*resolved\.current = true\s*onRename\(saidName\(event\.currentTarget\.value\)\)\s*onRenameDone\(row\.id\)/)
    expect(source).toMatch(/if \(event\.key === 'Escape'\) \{\s*resolved\.current = true\s*onRename\(null\)\s*onRenameDone\(row\.id\)/)
    expect(source).toMatch(/onBlur=\{\(event\) => \{[\s\S]{0,300}?onRename\(resolved\.current \? null : saidName\(event\.target\.value\)\)/)
    expect(source).toMatch(/onRenameDone=\{renameDone\}/)
  })

  it('reads the same fold lock the chevron stands behind when a key asks to fold', () => {
    // ArrowLeft on an ancestor on the way, or on a row the filter holds open over its fold, would
    // write a fold that nothing on the page shows — the hidden write that collapsed the tree later.
    // The chevron and the keys consult the one predicate, and a locked toggle writes nothing.
    expect(source).toMatch(
      /const foldLocked = \(one: VisibleRow\): boolean =>\s*one\.row\.children\.length > 0 && \(ancestors\.has\(one\.row\.id\) \|\| \(keptOut\.includes\(one\.row\.id\) && !one\.folded\)\)/,
    )
    expect(source).toMatch(/chevronLocked = foldLocked\(one\)/)
    expect(source).toMatch(/const target = rows\.find\(\(one\) => one.row.id === command.toggle\)\s*if \(target !== undefined && !foldLocked\(target\)\) toggle\(command\.toggle\)/)
  })

  it('never reads a space as one of the letters typed: the key opens the row instead', () => {
    // A space is not a letter of a name, so it stays out of the walk by name — it opens the row the
    // treeKey names, with the page's scroll held back.
    expect(source).toMatch(/event\.key\.length === 1 && event\.key !== ' ' && !event\.ctrlKey && !event\.metaKey && !event\.altKey/)
  })
})

describe('the words of a row follow the live drawing', () => {
  it('says a renamed block in the from label at once, and never renames the child', () => {
    const system = systemRecord('s1', 'Payments', 'top')
    const top = stored('top', 'Payments overview', [{ ...node('svc1', 'service'), name: 'Payment API' }], { systemId: 's1' })
    const child = stored('child', 'Payment API, inside', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'svc1' } })
    const seeded = savedWith([top, child], { systems: { s1: system }, open: 'top' })
    saveSaved(seeded, storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [{ id: 'top', name: 'Payments overview', savedAt: 1 }, { id: 'child', name: 'Payment API, inside', savedAt: 2 }] })
    useDiagram.setState({ model: seeded.diagrams.find((diagram) => diagram.id === 'top')!.model })
    useDiagram.getState().updateBlock('svc1', { name: 'Payment API v2' })

    const said = renderToStaticMarkup(<MapPanel />)

    // The child keeps the name it was made with; the way from it says the new name.
    expect(said).toContain('Payment API, inside')
    expect(said).toContain('Payment API v2')
  })
})
