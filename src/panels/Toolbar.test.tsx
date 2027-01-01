import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagramStorage, useDiagrams, diagramsKept } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, stored, savedWith, systemRecord } from '../testing/fixtures.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'

// The top bar asks the canvas for its view only to move it. Nothing here has a canvas to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The bar is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { shareServiceIs } from '../io/share.ts'
import { noteShare } from '../io/shareRecords.ts'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { restore } from '../io/startup.ts'
import { saveOpen } from '../state/saving.ts'
import { setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'
import { useTeamHead } from '../state/teamHead.ts'
import { noteFile } from '../io/files/links.ts'
import { noteFileWrite } from '../state/fileWrites.ts'
import { translatorFor } from '../i18n/catalog.ts'
import { moreItems } from './more.ts'
import { Toolbar } from './Toolbar.tsx'

/** A stand-in of the sign-in, as the My links tests keep one. */
const as = (over: Partial<AuthApi> = {}): AuthApi => ({
  available: true,
  signInWithGithub: async () => null,
  async signInWithGoogle() {
    return null
  },
  async signOut() {},
  current: () => null,
  async idToken() {
    return null
  },
  whenChanged: () => () => {},
  ...over,
})

/** A diagram with layers and a scenario to play: everything the top bar can react to is there. */
const full = () => ({
  ...model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]),
  layers: [{ id: 'ingest', name: 'Ingestion', order: 0, orientation: 'column' as const }],
  flows: [{ id: 'nightly', name: 'Nightly load', steps: [{ id: 's1', type: 'process' as const, caption: 'The service calls the store.', nodes: ['svc1'] }] }],
})

/** The name of every button on the bar itself: what is drawn before any sheet it can open. The way here and the name block — the name, its line and the link under it — have their own tests. */
const barButtons = (html: string) => {
  const withoutTrail = html.replace(/<nav class="topbar__trail"[\s\S]*?<\/nav>/, '')
  const withoutName = withoutTrail.replace(/<span class="topbar__line-row">[\s\S]*?<\/span><\/div>/, '</div>')
  return [...withoutName.slice(0, withoutName.indexOf('role="dialog"') === -1 ? undefined : withoutName.indexOf('role="dialog"')).matchAll(/<button\b[^>]*\baria-label="([^"]*)"/g)].map((match) => match[1])
}

/** What each row of the open More sheet is called, in order. */
const rowLabels = (html: string) => [...html.slice(html.indexOf('role="dialog"')).matchAll(/<span class="menu__label">([^<]*)<\/span>/g)].map((match) => match[1])

/** The strip of crumbs, where there is one. */
const strip = (html: string) => html.match(/<nav class="topbar__trail"[\s\S]*?<\/nav>/)?.[0] ?? ''

describe('the top bar', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(full())
    useDiagrams.setState({ ...createDiagramsState(), name: 'Orders system example' })
    useUi.setState({ overview: false, morePage: null, paletteOpen: true, panelOpen: true, layersShown: true, theme: 'system', sharing: false, viewOnly: false, unseenWatched: 0, library: false })
    shareServiceIs('')
  })

  it('keeps the bar quiet, with everything a diagram can have on show', () => {
    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.length).toBeLessThanOrEqual(7)
    expect(bar).toEqual(['Hide diagrams', 'Sruja — Library', 'Undo', 'Redo', 'Review panel', 'Drawing chat', 'More'])
  })

  it('shows four ordered activities with one active and a separate overview switch', () => {
    const html = renderToStaticMarkup(<Toolbar />)
    const navigation = html.match(/class="lens-switch"[^>]*>(.*?)<\/div>/)?.[1] ?? ''
    const activities = Array.from(navigation.matchAll(/<button\b[^>]*>([^<]*)/g), match => match[1])
    expect(activities).toEqual(['Diagram', 'Review', 'Flows', 'Changes'])
    expect(navigation.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(html).toContain('id="topbar-overview"')
    expect(html).not.toContain('id="topbar-diagram"')

    useUi.setState({ overview: true })
    const open = renderToStaticMarkup(<Toolbar />)
    expect(open).not.toContain('Present a scenario')
    expect(open).not.toContain('topbar__crumb')
    expect(open).not.toContain('Review panel')
    expect(open).toContain('id="topbar-diagram"')
    expect(open).not.toContain('class="lens-switch"')
  })

  it('opens the Library from the single brand button on desktop, and leaves the diagram title non-interactive', () => {
    const html = renderToStaticMarkup(<Toolbar />)

    expect(html).toMatch(/<button type="button" class="topbar__home" aria-haspopup="dialog" aria-label="Sruja — Library"/)
    expect(html).toMatch(/<div class="topbar__diagram">/)
    expect(html.match(/aria-label="[^"]*Library/g)).toHaveLength(1)
    // The sheet itself is App's to draw, as the other sheets are.
    expect(html).not.toContain('role="dialog"')
  })

  it('says on the Library button how many watched links have news, for ears as for eyes', () => {
    useUi.setState({ unseenWatched: 2 })

    const html = renderToStaticMarkup(<Toolbar />)
    expect(html).toMatch(/aria-label="Sruja — Library — 2 watched links with news"/)
    expect(html.match(/class="topbar__dot"/g)).toHaveLength(1)
  })

  it('shows the Sruja brand button at the far left on desktop and keeps the mark inside Library on phone', () => {
    const desktop = renderToStaticMarkup(<Toolbar />)
    expect(desktop.indexOf('topbar__home')).toBeGreaterThan(-1)
    expect(desktop.indexOf('topbar__home')).toBeLessThan(desktop.indexOf('topbar__trail'))
    expect(desktop).toContain('<span class="topbar__name">Sruja</span>')
    expect(desktop.match(/topbar__logo/g)).toHaveLength(1)
    expect(desktop.match(/aria-haspopup="dialog" aria-label="[^"]*Library/g)).toHaveLength(1)

    useUi.setState({ overview: true })
    const desktopOverview = renderToStaticMarkup(<Toolbar />)
    expect(desktopOverview.indexOf('topbar__home')).toBeGreaterThan(-1)
    expect(desktopOverview.indexOf('topbar__home')).toBeLessThan(desktopOverview.indexOf('system-switcher__trigger'))
    expect(desktopOverview.match(/topbar__logo/g)).toHaveLength(1)

    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      useUi.setState({ overview: false })
      const phone = renderToStaticMarkup(<Toolbar />)
      expect(phone).not.toContain('topbar__home')
      expect(phone).not.toContain('class="topbar__name"')
      expect(phone).toMatch(/<button[^>]*class="topbar__diagram"[\s\S]*?topbar__logo/)
      expect(phone.match(/aria-haspopup="dialog" aria-label="[^"]*Library/g)).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('has no Present button when there is nothing to play', async () => {
    await useDiagram.getState().open(model())

    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toEqual(['Hide diagrams', 'Sruja — Library', 'Undo', 'Redo', 'Review panel', 'Drawing chat', 'More'])
  })

  // The panel can start put away, in a window too narrow for both beside the canvas, so its button is the way to it.
  it('keeps a minimized conversation reachable on a view-only phone', () => {
    useUi.setState({ viewOnly: true, drawingChat: 'minimized' })
    try {
      expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Resume drawing chat')
    } finally {
      useUi.setState({ drawingChat: 'closed' })
    }
  })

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
    const offered = moreItems({ hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: false, file: null, viewOnly: false }, translatorFor('en'))

    const shown = offered.filter((section) => !section.fold)
    expect(html).toContain('>Advanced tools</button>')
    expect(rowLabels(html)).toEqual(['Ask AI', ...shown.flatMap(section => section.items.map(item => item.label))])
    expect(rowLabels(html)).not.toContain('Ask about this diagram')
    expect(html).toContain('>Theme</button>')
    expect(html).toContain('aria-expanded="false"')

    // With none, there is nothing to share through, and the row is not there to lead to nothing.
    shareServiceIs('')
    expect(rowLabels(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })

  it('offers Share on the bar when the page can share, between Redo and Present', () => {
    shareServiceIs('https://share.example')

    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.indexOf('Share')).toBe(bar.indexOf('Redo') + 1)
    expect(bar.indexOf('Share')).toBe(bar.indexOf('Review panel') - 1)
  })

  // The bar says Publish only to the one whose link it is: this browser published it, and a Workspace
  // account is in. Anyone else — a teammate's copy, nobody signed in — is offered Share.
  it('says Publish on the bar for the owner of the diagram\u2019s team link, and Share for anyone else', () => {
    shareServiceIs('https://share.example')
    useDiagrams.setState({ id: 'd1' })
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Share')

      noteShare('d1', share)
      expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Share')

      setOrigin('d1', { share: 'abcdefghijklmnop', version: 4 })
      setTeamLinkRecord('abcdefghijklmnop', { version: 4, note: '', summary: '', diagramJson: '{}', publishedAt: '2026-12-15T00:00:00.000Z', title: 'Orders', days: 90 })
      expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Share')

      firebaseAuthIs(as({ current: () => ({ uid: 'u1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
      expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Publish')
      expect(barButtons(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // The bar's Share is the one place a link is made from: it opens the sheet itself, not a row of a
  // sheet that no longer holds it. Read from the source, as the wiring-only facts are.
  it('opens the Share sheet itself when its button is pressed', () => {
    const [toolbar] = Object.values(import.meta.glob<string>('./Toolbar.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(toolbar).toMatch(/setSharing\(true\)/)
    expect(toolbar).not.toMatch(/carryOut\('share'\)/)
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

    expect(bar).toEqual(['Hide diagrams', 'Sruja — Library', 'Review panel', 'Edit diagram', 'More'])
  })

  it('keeps a phone bar to the overview, the review and More, and leaves the looking-or-drawing switch to the sheet', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      useUi.setState({ viewOnly: true })
      const html = renderToStaticMarkup(<Toolbar />)
      // The overview is a button named in words now, not a telescope to decode; Review and More stay icons.
      expect(barButtons(html)).toEqual(['Hide diagrams', 'Library — Orders system example', 'System overview', 'Review panel', 'More'])
      expect(html).toContain('class="topbar__overview"')
      expect(html).toContain('<span>Overview</span>')
      expect(html).not.toContain('topbar__second')
      expect(html).toContain('aria-describedby="phone-storage"')
      expect(html).toContain('>Browser only</span>')
      // Share and Present are elsewhere on a phone: the Library, and the canvas itself.
      expect(barButtons(html)).not.toContain('Share')
      expect(barButtons(html)).not.toContain('Present a scenario')

      // Editing adds drawing chat and a second row with the way here, where the diagram is kept, Undo and Redo.
      useUi.setState({ viewOnly: false })
      const [first, second] = renderToStaticMarkup(<Toolbar />).split('<div class="topbar__second">')
      expect(barButtons(first!)).toEqual(['Hide diagrams', 'Library — Orders system example', 'System overview', 'Review panel', 'Drawing chat', 'More'])
      expect(second).toContain('aria-label="The way here"')
      expect(second).toContain('>Browser only</span>')
      expect(barButtons(second!)).toEqual(expect.arrayContaining(['Undo', 'Redo']))
      // The switch back to looking is a named row of More.
      expect(second).not.toContain('View only')
      useUi.getState().setMorePage('main')
      expect(rowLabels(renderToStaticMarkup(<Toolbar />))).toContain('View only')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps where the diagram lives on a phone under a preview, with the steps gone and no switch offered, since the preview locks the drawing and not the person’s editing', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      // A phone switched to drawing, then a proposal previewed: the second row stays for the way here and where it lives, without Undo and Redo.
      useUi.setState({ viewOnly: false, previewLock: true })
      const html = renderToStaticMarkup(<Toolbar />)
      const second = html.split('<div class="topbar__second">')[1]
      expect(second).toContain('aria-label="The way here"')
      expect(second).toContain('>Browser only</span>')
      expect(barButtons(second!)).not.toContain('Undo')
      // The first row offers no switch: the phone is still in its drawing mode, so the cue of the looking mode stays away.
      expect(barButtons(html)).not.toContain('Edit diagram')
      expect(html).not.toContain('aria-describedby="phone-storage"')

      // The phone's own looking mode is as it was with a preview on top of it: no second row, the cue on the name.
      useUi.setState({ viewOnly: true })
      const looking = renderToStaticMarkup(<Toolbar />)
      expect(looking).not.toContain('topbar__second')
      expect(looking).toContain('aria-describedby="phone-storage"')
    } finally {
      vi.unstubAllGlobals()
      useUi.setState({ viewOnly: false, previewLock: false })
    }
  })

  it('draws the name once at the top of a system, with Up and the system\u2019s switcher beside it', () => {
    const html = renderToStaticMarkup(<Toolbar />)
    const here = strip(html)

    // The way stands even at the top — Up is put away there, and the switcher offers the systems —
    // but no crumb is drawn, for the name would be said twice.
    expect(here).not.toContain('Open the diagram above')
    expect(here).not.toContain('topbar__crumb-name')
    expect(html.match(/topbar__diagram-name/g)?.length).toBe(1)
    // The link to here stands under the name, outside any strip.
    expect(html).toMatch(/aria-label="Share a link to here…"/)
  })
})

/**
 * The way here in the bar: it comes from the tree the diagrams make, not from the visits of the
 * person, so a diagram opened straight from the Map still says where it is. Up stands to its left,
 * the system's switcher beside it, and a long way folds its middle into one "…".
 */
describe('the way here in the bar', () => {
  let storage: ReturnType<typeof fakeLocalStorage>

  beforeEach(() => {
    storage = fakeLocalStorage()
    vi.stubGlobal('localStorage', storage)
    useDiagramStorage(storage)
    useUi.setState({ overview: false, morePage: null, paletteOpen: true, panelOpen: true, layersShown: true, theme: 'system', sharing: false, viewOnly: false, unseenWatched: 0, library: false })
    shareServiceIs('')
  })

  /** Payments, three deep, with a second branch and one deeper level. */
  const seedWay = async (open: string) => {
    useDiagram.setState(createInitialState(), true)
    const top = stored('top', 'Payments overview', [node('api', 'service'), node('ledger', 'service')], { systemId: 's1' })
    const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const auth = stored('authorization', 'Authorization, inside', [node('fraud', 'service')], { systemId: 's1', parent: { diagramId: 'payment-api', blockId: 'auth' } })
    const fraud = stored('fraud', 'Fraud detection, inside', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'authorization', blockId: 'fraud' } })
    const deep = stored('deep', 'Deep policy, inside', [node('pin', 'service')], { systemId: 's1', parent: { diagramId: 'fraud', blockId: 'db' } })
    const ledger = stored('ledger', 'Ledger, inside', [node('book', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'ledger' } })
    const all = [top, api, auth, fraud, deep, ledger]
    saveSaved(savedWith(all, { systems: { s1: systemRecord('s1', 'Payments', 'top') }, open: 'top' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: all.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
    if (open !== 'top') await useDiagrams.getState().open(open)
    return all
  }

  it('derives the way from the tree, not from the visits', async () => {
    await seedWay('payment-api')
    const html = renderToStaticMarkup(<Toolbar />)
    const here = strip(html)

    // The way stands in the strip; the diagram on screen is named by the name block that follows it.
    let at = here.indexOf('system-switcher__trigger')
    expect(at).toBeGreaterThan(-1)
    const found = here.indexOf('Payments overview')
    expect(found).toBeGreaterThan(-1)
    expect(found, 'Payments overview after the switcher').toBeGreaterThan(at)
    const named = html.indexOf('Payment API, inside')
    expect(named).toBeGreaterThan(-1)
    expect(named, 'the open diagram named once, after the way').toBeGreaterThan(html.indexOf('topbar__trail'))
  })

  it('leaves the switcher out at a root that carries the name of its system, and nowhere else', async () => {
    await seedWay('top')
    expect(strip(renderToStaticMarkup(<Toolbar />)), 'the names differ').toContain('system-switcher__trigger')

    useDiagrams.getState().renameSystem('s1', 'Payments overview')
    const same = renderToStaticMarkup(<Toolbar />)
    expect(strip(same)).not.toContain('system-switcher__trigger')
    expect(strip(same)).not.toContain('Open the diagram above')
    expect(same.replace(/<[^>]*>/g, '\n').match(/^Payments overview$/gm)).toHaveLength(1)

    await useDiagrams.getState().open('payment-api')
    expect(strip(renderToStaticMarkup(<Toolbar />)), 'an inner diagram').toContain('system-switcher__trigger')
  })

  it('says a name once where the system and its top diagram share it, and still opens that diagram', async () => {
    await seedWay('payment-api')
    await useDiagrams.getState().renameSystem('s1', 'Payments overview')
    const readable = () => renderToStaticMarkup(<Toolbar />).replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, '\n')
    expect(readable().match(/^Payments overview$/gm)).toHaveLength(1)

    // The switcher says the name, and the crumb says which diagram of the system it opens.
    const here = strip(renderToStaticMarkup(<Toolbar />))
    expect(here).toMatch(/aria-label="System: Payments overview"/)
    expect(here).toMatch(/title="Open &quot;Payments overview&quot;"[^>]*><span class="visually-hidden">Payments overview<\/span><span class="topbar__crumb-name">Top diagram</)

    // At a level of C4 the crumb is named by it.
    const top = diagramsKept().find((one) => one.id === 'top')!
    useDiagrams.getState().updateStoredModel('top', { ...top.model, level: 'containers' })
    expect(strip(renderToStaticMarkup(<Toolbar />))).toContain('<span class="topbar__crumb-name">Containers</span></button>')
    expect(diagramsKept().find((one) => one.id === 'top')?.name, 'nothing saved is renamed').toBe('Payments overview')
  })

  // The name no longer ends the strip — it is the name block's to say, once — so the way folds one
  // stop later than it did: five stops of way and system, not four.
  it('folds the middle once the way is long', async () => {
    await seedWay('deep')

    const here = strip(renderToStaticMarkup(<Toolbar />))

    // System › Root › … : the middle names are the fold's to tell, and the name block says where you are.
    expect(here).toContain('topbar__crumb-fold')
    expect(here).not.toContain('Payment API, inside')
    expect(here).toContain('Payments overview')
  })

  it('keeps the way unfolded while it is short', async () => {
    await seedWay('payment-api')

    const here = strip(renderToStaticMarkup(<Toolbar />))

    expect(here).not.toContain('topbar__crumb-fold')
    expect(here).toContain('Payments overview')
    // The open diagram is named by the name block, once, not by a crumb here.
    const html = renderToStaticMarkup(<Toolbar />)
    expect(html.match(/topbar__diagram-name[^>]*>Payment API, inside</g)).toHaveLength(1)
  })

  it('stands Up to the left of the way, off at the root and on elsewhere', async () => {
    await seedWay('top')
    expect(strip(renderToStaticMarkup(<Toolbar />))).not.toContain('Open the diagram above')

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

  // A window too narrow for the panels folds the way early: Up, the system and the fold stay, and
  // the ancestors are the fold's to tell, while the name block keeps the name.
  it('folds the way early in a narrow window, keeping Up, the system and the fold', async () => {
    await seedWay('fraud')

    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 899px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      const html = renderToStaticMarkup(<Toolbar />)

      const here = strip(html)
      expect(here).toContain('Open the diagram above')
      expect(here).toContain('system-switcher__trigger')
      expect(here).toContain('topbar__crumb-fold')
      expect(here).not.toContain('Payment API, inside')
      expect(html.match(/topbar__diagram-name[^>]*>Fraud detection, inside</g)).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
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

// The item under the name — the link to here — with its share/no-share wording (spec 19, N.2b).
describe('the link to here under the name', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ unseenWatched: 0 })
  })

  const nameArea = (html: string) => html.match(/<div class="topbar__named">[\s\S]*?<\/div><\/div><div class="lens-switch"/)?.[0] ?? ''

  it('stands under the name, and offers the link to here', async () => {
    const entries = new Map<string, string>()
    const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
    const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
    const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    saveSaved(savedWith([top, api], { systems: { s1: systemRecord('s1', 'Payments', 'top') }, open: 'top' }), storage)
    vi.stubGlobal('localStorage', storage)
    try {
      useDiagramStorage(storage)
      useDiagram.setState(createInitialState(), true)
      useDiagrams.setState(createDiagramsState(), true)
      useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [top, api].map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
      await useDiagrams.getState().open('payment-api')

      const html = renderToStaticMarkup(<Toolbar />)

      // The crumbs stand before the name block; the link sits inside it, at the end of the line.
      expect(html.indexOf('Payments overview')).toBeLessThan(html.indexOf('topbar__named'))
      expect(nameArea(html)).toMatch(/<button[^>]*class="topbar__line-icon"[^>]*aria-label="Share a link to here…"[^>]*>/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('takes its wording from the share: Copy link to here where a link exists, Share a link to here… where not', () => {
    useDiagrams.setState({ id: 'd1', name: 'Payments', trail: [] })
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const bare = nameArea(renderToStaticMarkup(<Toolbar />))
      expect(bare).toContain('aria-label="Share a link to here…"')
      expect(bare).toContain('<span class="topbar__line" title="Only in this browser">Only in this browser</span>')
      expect(bare).not.toContain('>Only in this browser</button>')

      noteShare('d1', share)
      const shared = nameArea(renderToStaticMarkup(<Toolbar />))
      expect(shared).toContain('aria-label="Copy link to here"')
      expect(shared).toMatch(/<button type="button" class="topbar__line" title="Open Share">Anyone with the link/)
      expect(shared).not.toContain('Share a link to here…')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('says the latest under the name straight after a publish, and counts what has not gone out', () => {
    useDiagrams.setState({ id: 'd1' })
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const base = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
      useDiagram.setState({ model: base })
      // What this browser keeps of the system is the drawing as it went out, so the count reads both.
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      saveSaved(
        {
          version: 3,
          open: 'd1',
          prefs: {},
          systems: { s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' } },
          diagrams: [{ id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: base }],
        },
        storage,
      )
      useDiagramStorage(storage)
      setOrigin('d1', { share: 'abcdefghijklmnop', version: 4 })
      setTeamLinkRecord('abcdefghijklmnop', {
        version: 4,
        note: '',
        summary: '',
        diagramJson: JSON.stringify({ version: 2, systems: {}, diagrams: [{ id: 'd1', name: 'Orders system example', systemId: 's1', parent: null, model: base }] }),
        publishedAt: '2026-12-17T00:00:00.000Z',
        title: 'Orders',
        days: 90,
      })
      // The link's head, as the page's once-a-minute ask has said it: the service stands at version 4.
      useTeamHead.setState({ head: { version: 4, publishedAt: '2026-12-17T00:00:00.000Z', note: '' } })

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      // Straight after a publish the drawing and the link agree, and the service says the link
      // stands where this publish put it: the line says so, and no lie of unpublished changes
      // stands under the name.
      expect(said()).toContain('Team link · version 4 · the latest')

      // A newer version on the service — a teammate's, say — is said before anything local: "the
      // latest" is never claimed while the link stands behind what the service has.
      useTeamHead.setState({ head: { version: 5, publishedAt: '2026-12-17T00:05:00.000Z', note: '' } })
      expect(said()).toContain('Team link · version 4 · version 5 is newer')
      expect(said()).not.toContain('the latest')

      // Where the ask said nothing, even a comparison that found nothing is not "the latest".
      useTeamHead.setState({ head: null })
      expect(said()).toContain('Team link · version 4 · no unpublished changes · could not check for a newer version')

      // The count reads the drawing on screen, not what the browser last kept: an edit that only
      // the live model holds (the autosave has not run) is still a change not published.
      const queued = model([node('svc1', 'service'), node('db1', 'database'), node('queue1', 'queue')], [edge('svc1', 'db1')])
      useDiagram.setState({ model: queued })
      expect(said()).toContain('Local draft · 1 change from Team v4')

      // A technology edited on a block whose id kept is a change too, though nothing was added.
      const postgres = model([{ ...node('svc1', 'service'), props: { technology: 'Postgres' } }, node('db1', 'database')], [edge('svc1', 'db1')])
      useDiagram.setState({ model: postgres })
      expect(said()).toContain('Local draft · 1 change from Team v4')

      // The drawing's own words are part of it: a comment written beside it went nowhere until a
      // publish, and the count says so however little the drawing itself moved.
      const commented = { ...postgres, comments: [{ id: 'cm1', target: 'svc1', author: 'Ana', at: '2026-12-17T10:00:00.000Z', text: 'Two replicas now.' }] }
      useDiagram.setState({ model: commented })
      expect(said()).toContain('Local draft · 2 changes from Team v4')

      // What the publish takes along goes with the drawing whole: a diagram checked, a question put
      // aside, a level moved — none of it moves the blocks, and none of it reads as gone out. The
      // detailed diff cannot count these, so the line stays vague rather than countless — but it
      // never says "the latest" over them. Each stands alone on the drawing as it went out.
      const checked = { ...base, checked: { by: 'Ana', at: '2026-12-17T11:00:00.000Z' } }
      useDiagram.setState({ model: checked })
      expect(said()).toContain('Local draft · Unpublished changes from Team v4')
      expect(said()).not.toContain('the latest')

      const dismissed = { ...base, dismissed: ['core-db-no-replica:db1'] }
      useDiagram.setState({ model: dismissed })
      expect(said()).toContain('Local draft · Unpublished changes from Team v4')
      expect(said()).not.toContain('the latest')

      const levelled = { ...base, level: 'containers' as const }
      useDiagram.setState({ model: levelled })
      expect(said()).toContain('Local draft · Unpublished changes from Team v4')
      expect(said()).not.toContain('the latest')

      // A drawing kept here that never went out is unpublished too: a child beneath this diagram,
      // made after the publish, stands in nothing the link carries. The line stays vague, for a
      // drawing that never went out is not a count of edits — but it never says "the latest".
      const child = model([node('db1', 'database')])
      saveSaved(
        {
          version: 3,
          open: 'd1',
          prefs: {},
          systems: { s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' } },
          diagrams: [
            { id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: base },
            { id: 'd2', name: 'Payment API, inside', savedAt: 2, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: child },
          ],
        },
        storage,
      )
      expect(said()).toContain('Local draft · Unpublished changes from Team v4')
      expect(said()).not.toContain('the latest')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('never says the latest where the service stands behind the record, for the publisher', () => {
    useDiagrams.setState({ id: 'd1' })
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const base = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
      useDiagram.setState({ model: base })
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      saveSaved(
        {
          version: 3,
          open: 'd1',
          prefs: {},
          systems: { s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' } },
          diagrams: [{ id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: base }],
        },
        storage,
      )
      useDiagramStorage(storage)
      setOrigin('d1', { share: 'abcdefghijklmnop', version: 4 })
      setTeamLinkRecord('abcdefghijklmnop', {
        version: 4,
        note: '',
        summary: '',
        diagramJson: JSON.stringify({ version: 2, systems: {}, diagrams: [{ id: 'd1', name: 'Orders system example', systemId: 's1', parent: null, model: base }] }),
        publishedAt: '2026-12-17T00:00:00.000Z',
        title: 'Orders',
        days: 90,
      })
      // The service says version 3 — behind the record, whatever it was that made it so.
      useTeamHead.setState({ head: { version: 3, publishedAt: '2026-12-16T00:00:00.000Z', note: '' } })

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      expect(said()).toContain('Team link · version 4 · no unpublished changes · the service says version 3')
      expect(said()).not.toContain('the latest')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps what this browser keeps of other systems out of the count', () => {
    useDiagrams.setState({ id: 'd1' })
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const base = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
      useDiagram.setState({ model: base })
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      saveSaved(
        {
          version: 3,
          open: 'd1',
          prefs: {},
          systems: {
            s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' },
            s2: { id: 's2', name: 'Billing system', rootDiagramId: 'd9', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' },
          },
          diagrams: [
            { id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: base },
            { id: 'd9', name: 'Billing overview', savedAt: 2, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's2', parent: null, model: model([node('bill1', 'service')]) },
          ],
        },
        storage,
      )
      useDiagramStorage(storage)
      setOrigin('d1', { share: 'abcdefghijklmnop', version: 4 })
      setTeamLinkRecord('abcdefghijklmnop', {
        version: 4,
        note: '',
        summary: '',
        diagramJson: JSON.stringify({ version: 2, systems: {}, diagrams: [{ id: 'd1', name: 'Orders system example', systemId: 's1', parent: null, model: base }] }),
        publishedAt: '2026-12-17T00:00:00.000Z',
        title: 'Orders',
        days: 90,
      })
      useTeamHead.setState({ head: { version: 4, publishedAt: '2026-12-17T00:00:00.000Z', note: '' } })

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      // A Billing system kept beside the published one is no business of the Orders link: what a
      // publish would carry is the Orders drawings, and against those, nothing stands unpublished.
      expect(said()).toContain('Team link · version 4 · the latest')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('says an emptied drawing unpublished, its undo as the latest, over the startup path itself — and a canvas not yet put on screen as what is kept', async () => {
    useDiagrams.setState({ id: 'd1' })
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const base = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      saveSaved(
        {
          version: 3,
          open: 'd1',
          prefs: {},
          systems: { s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' } },
          diagrams: [{ id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: base }],
        },
        storage,
      )
      useDiagramStorage(storage)

      /** A page brought up again: the canvas born empty, the saved drawing restored the way start-up restores it. */
      const reload = async () => {
        useDiagram.setState(createInitialState(), true)
        useDiagrams.getState().adopt(await restore(storage))
      }
      /** What the app's own save keeps now. */
      const save = () => saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)

      await reload()
      expect(useDiagram.getState().putOnScreen).toBe(true)
      useDiagrams.setState({ id: 'd1', name: 'Orders system example' })
      setOrigin('d1', { share: 'abcdefghijklmnop', version: 4 })
      setTeamLinkRecord('abcdefghijklmnop', {
        version: 4,
        note: '',
        summary: '',
        diagramJson: JSON.stringify({ version: 2, systems: {}, diagrams: [{ id: 'd1', name: 'Orders system example', systemId: 's1', parent: null, model: base }] }),
        publishedAt: '2026-12-17T00:00:00.000Z',
        title: 'Orders',
        days: 90,
      })
      useTeamHead.setState({ head: { version: 4, publishedAt: '2026-12-17T00:00:00.000Z', note: '' } })

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      expect(said()).toContain('Team link · version 4 · the latest')

      // Both blocks deleted: what went out carries two blocks and the connection between them, and
      // the drawing on screen carries none of it. An emptied drawing is an emptied drawing — the
      // count says what has not gone out, and "the latest" is never said over it.
      useDiagram.getState().removeElements(['svc1', 'db1'], ['svc1->db1'])
      expect(useDiagram.getState().model.nodes).toHaveLength(0)
      expect(said()).toContain('Local draft · 3 changes from Team v4')
      expect(said()).not.toContain('the latest')

      // The deletion taken back, the drawing is what went out again.
      useDiagram.getState().undo()
      expect(useDiagram.getState().model.nodes).toHaveLength(2)
      expect(said()).toContain('Team link · version 4 · the latest')

      // Kept, then the page brought up again: the restore puts the drawing on the canvas the same
      // way, and it is still what went out.
      save()
      await reload()
      expect(said()).toContain('Team link · version 4 · the latest')

      // And the reviewer's own road: emptied on a restored page, kept, and the page brought up
      // again — the emptying comes back as what is kept, and is still not "the latest".
      useDiagram.getState().removeElements(['svc1', 'db1'], ['svc1->db1'])
      save()
      await reload()
      expect(useDiagram.getState().model.nodes).toHaveLength(0)
      expect(said()).toContain('Local draft · 3 changes from Team v4')
      expect(said()).not.toContain('the latest')

      // A canvas that holds nothing before any diagram has been put on it is a page still bringing
      // one in: what is kept stands for it — and what is kept, at this point in the story, is the
      // emptied drawing the last save carried, so that is what the count reads.
      useDiagram.setState(createInitialState(), true)
      expect(useDiagram.getState().putOnScreen).toBe(false)
      expect(said()).toContain('Local draft · 3 changes from Team v4')
      expect(said()).not.toContain('the latest')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('says the latest of a publish that went out from a drawing beneath, as the link carried it', () => {
    useDiagrams.setState({ id: 'd2' })
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const overview = model([{ ...node('svc1', 'service'), opens: 'd2' }])
      const child = model([node('db1', 'database')])
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      saveSaved(
        {
          version: 3,
          open: 'd2',
          prefs: {},
          systems: { s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' } },
          diagrams: [
            { id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: overview },
            { id: 'd2', name: 'Payment API, inside', savedAt: 2, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: child },
          ],
        },
        storage,
      )
      useDiagramStorage(storage)
      useDiagram.setState(createInitialState(), true)
      useDiagram.setState({ model: child })
      useDiagrams.setState({ id: 'd2', name: 'Payment API, inside' })
      setOrigin('d2', { share: 'abcdefghijklmnop', version: 4 })
      // The publish went out from the drawing beneath: the link carries it first, rebased to stand alone.
      setTeamLinkRecord('abcdefghijklmnop', {
        version: 4,
        note: '',
        summary: '',
        diagramJson: useDiagrams.getState().toTeamJson(),
        publishedAt: '2026-12-17T00:00:00.000Z',
        title: 'Payment API',
        days: 90,
      })
      useTeamHead.setState({ head: { version: 4, publishedAt: '2026-12-17T00:00:00.000Z', note: '' } })

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      // The rebase is the publish's own, and the comparison repeats it: the drawing beneath stands
      // where the link put it, and nothing of it stands unpublished.
      expect(said()).toContain('Team link · version 4 · the latest')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('says a linked file as saved only where a write confirmed it, and as a link to update where not', () => {
    useDiagrams.setState({ id: 'd1' })
    const entries = new Map<string, string>()
    const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
    vi.stubGlobal('localStorage', storage)
    try {
      const kept = model([node('svc1', 'service')])
      const keptDiagram = { id: 'd1', name: 'Orders system example', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: kept }
      saveSaved({ version: 3, open: 'd1', prefs: {}, systems: { s1: systemRecord('s1', 'Orders system', 'd1') }, diagrams: [keptDiagram] }, storage)
      useDiagramStorage(storage)
      useDiagram.setState(createInitialState(), true)
      useDiagram.setState({ model: kept })
      const ref = { provider: 'drive' as const, id: 'file-1', name: 'orders.json', version: '10' }
      noteFile('d1', ref, storage)
      useDiagrams.setState({ file: ref })

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      // A link alone was never a save: with no confirmed write remembered, the line says what the
      // file is and how to true it up, and never that the file has what is on screen.
      expect(said()).toContain('Linked to &quot;orders.json&quot; on Google Drive · save to update it')
      expect(said()).not.toContain('Saved to')

      // The write goes out and is remembered: now the line may say saved.
      noteFileWrite('d1', [keptDiagram], storage)
      expect(said()).toContain('Saved to &quot;orders.json&quot; on Google Drive')

      // An edit the browser has not even kept yet unconfirms it at once: the autosave is not a write.
      const edited = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
      useDiagram.setState({ model: edited })
      expect(said()).toContain('Linked to &quot;orders.json&quot; on Google Drive · save to update it')
      expect(said()).not.toContain('Saved to')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('counts a changed child beneath the unchanged overview, the way the link ships the whole system', () => {    useDiagrams.setState({ id: 'd1' })
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }), whenChanged: () => () => {} }))
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const overview = model([node('svc1', 'service')])
      const child = model([node('db1', 'database')])
      useDiagram.setState({ model: overview })
      setOrigin('d1', { share: 'abcdefghijklmnop', version: 4 })
      // The record keeps the system as it went out: the overview and the child beneath it.
      setTeamLinkRecord('abcdefghijklmnop', {
        version: 4,
        note: '',
        summary: '',
        diagramJson: JSON.stringify({
          version: 2,
          systems: {},
          diagrams: [
            { id: 'd1', name: 'Payments overview', systemId: 's1', parent: null, model: overview },
            { id: 'd2', name: 'Payment API, inside', systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: child },
          ],
        }),
        publishedAt: '2026-12-17T00:00:00.000Z',
        title: 'Orders',
        days: 90,
      })
      // The child as this browser keeps it has changed since: a queue came between the database and the service.
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      saveSaved(
        {
          version: 3,
          open: 'd1',
          prefs: {},
          systems: { s1: { id: 's1', name: 'Payments', rootDiagramId: 'd1', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' } },
          diagrams: [
            { id: 'd1', name: 'Payments overview', savedAt: 1, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: null, model: overview },
            { id: 'd2', name: 'Payment API, inside', savedAt: 2, viewport: { x: 0, y: 0, zoom: 1 }, systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: model([node('db1', 'database'), node('queue1', 'queue')], [edge('db1', 'queue1')]) },
          ],
        },
        storage,
      )
      useDiagramStorage(storage)

      const said = () => nameArea(renderToStaticMarkup(<Toolbar />))

      // The overview on screen agrees with the link; the child beneath it does not — a queue came,
      // and the connection to it. "The latest" would be a lie said over changes the team has not got.
      expect(said()).toContain('Local draft · 2 changes from Team v4')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('routes to the same handler the block menu uses, with the chosen block when one is (source pin)', () => {
    const sources = import.meta.glob<string>(['./WhereItLivesLine.tsx', '../canvas/ContextMenu.tsx', '../state/linkToHere.ts'], {
      eager: true,
      query: '?raw',
      import: 'default',
    })
    // The name's item hands the one chosen block, and none where it would be ambiguous.
    expect(sources['./WhereItLivesLine.tsx']!).toMatch(/copyLinkToHere\(chosen\.length === 1 \? chosen\[0\] : undefined\)/)
    // The block menu's copy-link case and the name both reach the one handler.
    expect(sources['../canvas/ContextMenu.tsx']!).toMatch(/case 'copy-link':\s*\n\s*if \(at\.target === 'pane'\) void copyLinkToHere\(\)\s*\n\s*else if \(nodes\.length === 1 && nodes\[0\]\) void copyLinkToHere\(nodes\[0\]\)/)
    expect(sources['../state/linkToHere.ts']!).toBeDefined()
    expect(sources['../state/linkToHere.ts']!).toMatch(/export async function copyLinkToHere\(blockId\?: string\)/)
  })
})

it('the way here is the visit when a named view was opened from another block (roadmap #199)', async () => {
  const entries = new Map<string, string>()
  const storage: StorageLike = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
  vi.stubGlobal('localStorage', storage)
  useDiagramStorage(storage)
  useDiagram.setState(createInitialState(), true)
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [{ ...node('api', 'service'), opens: 'payment-api' }, node('ledger', 'service')], { systemId: 's1' })
  const api = stored('payment-api', 'Payment API, inside', [{ ...node('auth', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] }], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, api, deployed], { systems: { s1: system }, open: 'top' }), storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: [top, api, deployed].map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
  await useDiagrams.getState().open('payment-api')
  await useDiagrams.getState().openFrom('auth', { view: 'deployed' })

  const here = strip(renderToStaticMarkup(<Toolbar />))

  // The visit stands: the opener is named on the way, though the tree's way would say the top alone.
  expect(here).toContain('Payment API, inside')
})
