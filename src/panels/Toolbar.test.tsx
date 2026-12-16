import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The top bar asks the canvas for its view only to move it. Nothing here has a canvas to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The bar is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { useDiagramStorage } from '../state/diagrams.ts'
import { saveSaved } from '../io/storage.ts'
import { stored, savedWith, systemRecord } from '../testing/fixtures.ts'
import { shareServiceIs } from '../io/share.ts'
import { noteShare } from '../io/shareRecords.ts'
import { moreItems } from './more.ts'
import { Toolbar } from './Toolbar.tsx'

/** A diagram with layers and a scenario to play: everything the top bar can react to is there. */
const full = () => ({
  ...model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]),
  layers: [{ id: 'ingest', name: 'Ingestion', order: 0, orientation: 'column' as const }],
  flows: [{ id: 'nightly', name: 'Nightly load', steps: [{ id: 's1', type: 'process' as const, caption: 'The service calls the store.', nodes: ['svc1'] }] }],
})

/** The name of every button on the bar itself: what is drawn before any sheet it can open. The breadcrumb strip's row is the trail's, and has its own tests. */
const barButtons = (html: string) => {
  const withoutTrail = html.replace(/<nav class="topbar__trail"[\s\S]*?<\/nav>/, '')
  return [...withoutTrail.slice(0, withoutTrail.indexOf('role="dialog"') === -1 ? undefined : withoutTrail.indexOf('role="dialog"')).matchAll(/<button\b[^>]*\baria-label="([^"]*)"/g)].map((match) => match[1])
}

/** What each row of the open More sheet is called, in order. */
const rowLabels = (html: string) => [...html.slice(html.indexOf('role="dialog"')).matchAll(/<span class="menu__label">([^<]*)<\/span>/g)].map((match) => match[1])

describe('the top bar', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(full())
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ morePage: null, paletteOpen: true, panelOpen: true, layersShown: true, theme: 'system', sharing: false, viewOnly: false })
    shareServiceIs('')
  })

  it('keeps the bar quiet, with everything a diagram can have on show', () => {
    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.length).toBeLessThanOrEqual(7)
    expect(bar).toEqual(['Diagrams', 'Undo', 'Redo', 'Packs', 'Present a scenario', 'Review panel', 'More'])
  })

  it('has no Present button when there is nothing to play', async () => {
    await useDiagram.getState().open(model())

    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toEqual(['Diagrams', 'Undo', 'Redo', 'Packs', 'Review panel', 'More'])
  })

  // The panel can start put away, in a window too narrow for both beside the canvas, so its button is the way to it.
  it('says with its button whether the review panel is on show', () => {
    const pressed = () => renderToStaticMarkup(<Toolbar />).match(/<button\b[^>]*aria-label="Review panel"[^>]*>/)?.[0].match(/aria-pressed="(\w+)"/)?.[1]

    expect(pressed()).toBe('true')
    useUi.setState({ panelOpen: false })
    expect(pressed()).toBe('false')
  })

  it('lists in its More sheet every action it keeps out of sight', () => {
    // On a page that can share, which is one with a share service set for it.
    shareServiceIs('https://share.example')
    useUi.getState().setMorePage('main')
    const html = renderToStaticMarkup(<Toolbar />)
    const offered = moreItems({ hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: false, canShare: true, file: null, unseen: 0 })

    // The advanced rows start put away: their heading alone stands between the everyday rows and
    // the rest, closed, with the rows behind it — nothing is lost.
    const everyday = offered[0]!
    const rest = offered.slice(2)
    expect(rowLabels(html)).toEqual([...everyday.items.map((item) => item.label), ...rest.flatMap((section) => section.items.map((item) => item.label))])
    expect(html).toContain('>Advanced</button>')
    expect(html).toContain('aria-expanded="false"')

    // With none, there is nothing to share through, and the row is not there to lead to nothing.
    shareServiceIs('')
    expect(rowLabels(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })

  it('offers Share on the bar when the page can share, between Packs and Present', () => {
    shareServiceIs('https://share.example')

    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.indexOf('Share')).toBe(bar.indexOf('Packs') + 1)
    expect(bar.indexOf('Share')).toBe(bar.indexOf('Present a scenario') - 1)
  })

  it('offers Share in view-friendly mode too, and not at all when the page cannot share', () => {
    shareServiceIs('https://share.example')
    useUi.setState({ viewOnly: true })
    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Share')

    shareServiceIs('')
    expect(barButtons(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })

  it('hides editing tools in view-friendly mode and offers a clear switch into editing', () => {
    useUi.setState({ viewOnly: true })
    const html = renderToStaticMarkup(<Toolbar />)
    const bar = barButtons(html)

    expect(bar).toEqual(['Diagrams', 'Present a scenario', 'Review panel', 'Edit diagram', 'More'])
    // The bar says it is for looking, since under 600 wide its rows depend on it.
    expect(html).toMatch(/<header class="topbar topbar--viewing">/)
  })

  it('offers a switch back to view-friendly mode while editing on a phone-sized window', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      useUi.setState({ viewOnly: false })
      const bar = barButtons(renderToStaticMarkup(<Toolbar />))

      expect(bar).toContain('Undo')
      expect(bar).toContain('View only')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // A window too narrow for the panels has no room to say the open diagram's name twice over: the
  // strip folds its way early, and the name is left to the button of the diagrams beside it.
  it('folds the way early in a narrow window, keeping Up, the system and the fold', async () => {
    useDiagram.setState(createInitialState(), true)
    const entries = new Map<string, string>()
    const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
    const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
    const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const auth = stored('authorization', 'Authorization, inside', [node('fraud', 'service')], { systemId: 's1', parent: { diagramId: 'payment-api', blockId: 'auth' } })
    const fraud = stored('fraud', 'Fraud detection, inside', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'authorization', blockId: 'fraud' } })
    const all = [top, api, auth, fraud]
    saveSaved(savedWith(all, { systems: { s1: systemRecord('s1', 'Payments', 'top') }, open: 'top' }), storage)
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: all.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
    await useDiagrams.getState().open('fraud')

    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 899px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      const html = renderToStaticMarkup(<Toolbar />)

      // Up, the system and the fold stay; the ancestors are the fold's to tell, and the last name is
      // the button of the diagrams beside the strip, which says it once.
      const here = strip(html)
      expect(here).toContain('Open the diagram above')
      expect(here).toContain('system-switcher__trigger')
      expect(here).toContain('topbar__crumb-fold')
      expect(here).not.toContain('topbar__crumb--here')
      expect(here).not.toContain('Payment API, inside')
      expect(html.match(/topbar__diagram-name[^>]*>Fraud detection, inside</g)).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

/**
 * The breadcrumb: the way it shows comes from the tree the diagrams make, not from the visits of the
 * person, so a diagram opened straight from the Map still says where it is. Up stands to its left,
 * and a way five segments long folds its middle into one "…".
 */
describe('the way here in the bar', () => {
  let storage: ReturnType<typeof fakeLocalStorage>

  beforeEach(() => {
    storage = fakeLocalStorage()
    vi.stubGlobal('localStorage', storage)
    useDiagramStorage(storage)
  })

  /** Payments, three deep, with a second branch. */
  const seedWay = async (open: string) => {
    useDiagram.setState(createInitialState(), true)
    const top = stored('top', 'Payments overview', [node('api', 'service'), node('ledger', 'service')], { systemId: 's1' })
    const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const auth = stored('authorization', 'Authorization, inside', [node('fraud', 'service')], { systemId: 's1', parent: { diagramId: 'payment-api', blockId: 'auth' } })
    const fraud = stored('fraud', 'Fraud detection, inside', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'authorization', blockId: 'fraud' } })
    const ledger = stored('ledger', 'Ledger, inside', [node('book', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'ledger' } })
    const all = [top, api, auth, fraud, ledger]
    saveSaved(savedWith(all, { systems: { s1: systemRecord('s1', 'Payments', 'top') }, open: 'top' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: all.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
    if (open !== 'top') await useDiagrams.getState().open(open)
    return all
  }

  it('derives the way from the tree, not from the visits', async () => {
    await seedWay('payment-api')
    const here = strip(renderToStaticMarkup(<Toolbar />))

    const order = ['Payments overview', 'Payment API, inside']
    let at = here.indexOf('system-switcher__trigger')
    expect(at).toBeGreaterThan(-1)
    for (const wanted of order) {
      const found = here.indexOf(wanted)
      expect(found, wanted).toBeGreaterThan(-1)
      expect(found, `${wanted} after what is before it`).toBeGreaterThan(at)
      at = found
    }
  })

  it('marks the diagram on screen as the page, and folds the middle at five segments', async () => {
    await seedWay('fraud')

    const here = strip(renderToStaticMarkup(<Toolbar />))

    expect(here).toContain('aria-current="page"')
    // System › Root › … › Current: the middle names are the fold's to tell, not the bar's.
    expect(here).toContain('topbar__crumb-fold')
    expect(here).not.toContain('Payment API, inside')
    expect(here).toContain('Payments overview')
  })

  it('keeps the way unfolded at four segments', async () => {
    await seedWay('payment-api')

    const here = strip(renderToStaticMarkup(<Toolbar />))

    expect(here).not.toContain('topbar__crumb-fold')
    expect(here).toContain('Payments overview')
    expect(here).toContain('Payment API, inside')
    expect(here).toContain('aria-current="page"')
  })

  it('stands Up to the left of the way, off at the root and on elsewhere', async () => {
    await seedWay('top')
    expect(strip(renderToStaticMarkup(<Toolbar />))).toMatch(/aria-label="Open the diagram above"[^>]*disabled/)

    await seedWay('fraud')
    const here = strip(renderToStaticMarkup(<Toolbar />))
    const up = here.indexOf('Open the diagram above')
    expect(up).toBeGreaterThan(-1)
    expect(here.slice(up - 160, up + 120)).not.toMatch(/disabled/)
  })

  it('an ancestor crumb says it opens the diagram it names', async () => {
    await seedWay('payment-api')

    const here = strip(renderToStaticMarkup(<Toolbar />))

    expect(here).toContain('title="Open &quot;Payments overview&quot;"')
  })

  it('the system segment is the system switcher, name and all', async () => {
    await seedWay('fraud')

    const here = strip(renderToStaticMarkup(<Toolbar />))

    expect(here).toContain('system-switcher__trigger')
    expect(here).toMatch(/aria-label="System: Payments"/)
  })

  it('the fold takes the keys: the first row focused as it opens, the arrows walking', async () => {
    const sources = import.meta.glob<string>(['./Toolbar.tsx'], { eager: true, query: '?raw', import: 'default' })
    const bar = sources['./Toolbar.tsx']!
    expect(bar).toMatch(/querySelector<HTMLElement>\('\[role="menuitem"\]'\)\?\.focus\(\)/)
    expect(bar).toMatch(/walkFold/)
    expect(bar).toMatch(/rows\[\(at \+ \(event\.key === 'ArrowDown' \? 1 : rows\.length - 1\)\) % rows\.length\]\?\.focus\(\)/)
  })

  it('walks the way with the Alt and the up arrow (source pin), guarded against menus and sheets', async () => {
    const sources = import.meta.glob<string>(['../canvas/keyboard.ts', './shortcuts.ts'], { eager: true, query: '?raw', import: 'default' })
    expect(sources['../canvas/keyboard.ts']!).toMatch(/ArrowUp[\s\S]{0,400}?getState\(\)\.up\(\)/)
    expect(sources['../canvas/keyboard.ts']!).toMatch(/ArrowUp[\s\S]{0,400}?ui\.deleting/)
    expect(sources['./shortcuts.ts']!).toMatch(/Open the diagram above/)
  })
})

/** The page's storage as this test keeps it: a map in place of what the browser holds, so a share can be noted in it. */
const fakeLocalStorage = () => {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}

/** A share as the browser would have made it, whole enough for the links book to keep. */
const share = { id: 'abcdefghijklmnop', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2027-12-12T09:30:00.000Z', of: 'abc-123' }

/** Only the breadcrumb strip of a drawn bar. */
const strip = (html: string) => html.match(/<nav class="topbar__trail"[\s\S]*?<\/nav>/)?.[0] ?? ''

// The item under the breadcrumb's last name — the diagram on screen — with its share/no-share
// wording (spec 19, N.2b).
describe('the copy link under the breadcrumb', () => {
  it('ends the strip with the diagram on screen, and offers the link to here under its name', () => {
    useDiagrams.setState({ id: 'd1', name: 'Payments', trail: [{ diagram: 'd0', name: 'Orders API', block: null }] })
    const here = strip(renderToStaticMarkup(<Toolbar />))

    // The last name is the diagram on screen: marked as the page, after the way above it.
    expect(here).toMatch(/topbar__crumb--here[^>]*aria-current="page"[^>]*><span class="topbar__crumb-name">Payments<\/span>/)
    expect(here.indexOf('Payments')).toBeGreaterThan(here.indexOf('Orders API'))
    // The item sits under that last name, inside the same stop, and is named for what it does.
    expect(here).toMatch(/<span class="topbar__crumb-name">Payments<\/span>[\s\S]*?<button[^>]*aria-label="Share a link to here…"[^>]*>Share a link to here…<\/button>/)
  })

  it('stands at the top of a system too, where the strip used to be nothing', () => {
    useDiagrams.setState({ id: 'd1', name: 'Payments', trail: [] })
    expect(strip(renderToStaticMarkup(<Toolbar />))).toContain('Share a link to here…')
  })

  it('takes its wording from the share: Copy link to here where a link exists, Share a link to here… where not', () => {
    useDiagrams.setState({ id: 'd1', name: 'Payments', trail: [] })
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      expect(strip(renderToStaticMarkup(<Toolbar />))).toContain('aria-label="Share a link to here…"')

      noteShare('d1', share)
      const shared = strip(renderToStaticMarkup(<Toolbar />))
      expect(shared).toContain('aria-label="Copy link to here"')
      expect(shared).toContain('>Copy link to here</button>')
      expect(shared).not.toContain('Share a link to here…')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('routes to the same handler the block menu uses, with the chosen block when one is (source pin)', () => {
    const sources = import.meta.glob<string>(['./Toolbar.tsx', '../canvas/ContextMenu.tsx', '../state/linkToHere.ts'], {
      eager: true,
      query: '?raw',
      import: 'default',
    })
    // The breadcrumb's item hands the one chosen block, and none where it would be ambiguous.
    expect(sources['./Toolbar.tsx']!).toMatch(/copyLinkToHere\(chosen\.length === 1 \? chosen\[0\] : undefined\)/)
    // The menu's copy-link case and the breadcrumb both reach the one handler: from a block, with
    // that block chosen; from the canvas, the diagram alone.
    expect(sources['../canvas/ContextMenu.tsx']!).toMatch(
      /case 'copy-link':\s*\n\s*if \(at\.target === 'pane'\) void copyLinkToHere\(\)\s*\n\s*else if \(nodes\.length === 1 && nodes\[0\]\) void copyLinkToHere\(nodes\[0\]\)/,
    )
    expect(sources['../state/linkToHere.ts']!).toBeDefined()
    expect(sources['../state/linkToHere.ts']!).toMatch(/export async function copyLinkToHere\(blockId\?: string\)/)
  })
})
