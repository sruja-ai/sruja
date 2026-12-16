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

import { shareServiceIs } from '../io/share.ts'
import { noteShare } from '../io/shareRecords.ts'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'
import { moreItems } from './more.ts'
import { Toolbar } from './Toolbar.tsx'

/** A stand-in of the sign-in, as the My links tests keep one. */
const as = (over: Partial<AuthApi> = {}): AuthApi => ({
  available: true,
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

/** The name of every button on the bar itself: what is drawn before any sheet it can open. The name block — the name, its line and the link under it — has its own tests. */
const barButtons = (html: string) => {
  const withoutName = html.replace(/<span class="topbar__line-row">[\s\S]*?<\/span><\/div>/, '</div>')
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
    useUi.setState({ morePage: null, paletteOpen: true, panelOpen: true, layersShown: true, theme: 'system', sharing: false, viewOnly: false, unseenWatched: 0, library: false })
    shareServiceIs('')
  })

  it('keeps the bar quiet, with everything a diagram can have on show', () => {
    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.length).toBeLessThanOrEqual(7)
    expect(bar).toEqual(['Library — Orders system example', 'Undo', 'Redo', 'Present a scenario', 'Review panel', 'More'])
  })

  it('opens the Library from the name, and says so', () => {
    const html = renderToStaticMarkup(<Toolbar />)

    expect(html).toMatch(/<button type="button" class="topbar__diagram" aria-haspopup="dialog" aria-label="Library — Orders system example"/)
    // The sheet itself is App's to draw, as the other sheets are.
    expect(html).not.toContain('role="dialog"')
  })

  it('says on the name how many watched links have news, for ears as for eyes', () => {
    useUi.setState({ unseenWatched: 2 })

    expect(renderToStaticMarkup(<Toolbar />)).toMatch(/aria-label="Library — Orders system example — 2 watched links with news"/)
    expect(renderToStaticMarkup(<Toolbar />)).toMatch(/class="topbar__dot"/)
  })

  it('has no Present button when there is nothing to play', async () => {
    await useDiagram.getState().open(model())

    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toEqual(['Library — Orders system example', 'Undo', 'Redo', 'Review panel', 'More'])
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
    const offered = moreItems({ hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: false, file: null })

    // Four short headings. The view's choices start folded: their heading stands closed, with the
    // rows behind it — nothing is lost. The show-and-hide rows need no fold; they are few.
    const shown = [...offered.slice(0, 3), offered[4]!]
    expect(rowLabels(html)).toEqual(shown.flatMap((section) => section.items.map((item) => item.label)))
    expect(html).toContain('>View</button>')
    expect(html).toContain('aria-expanded="false"')

    // With none, there is nothing to share through, and the row is not there to lead to nothing.
    shareServiceIs('')
    expect(rowLabels(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })

  it('offers Share on the bar when the page can share, between Redo and Present', () => {
    shareServiceIs('https://share.example')

    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.indexOf('Share')).toBe(bar.indexOf('Redo') + 1)
    expect(bar.indexOf('Share')).toBe(bar.indexOf('Present a scenario') - 1)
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

    expect(bar).toEqual(['Library — Orders system example', 'Present a scenario', 'Review panel', 'Edit diagram', 'More'])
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

  it('draws the name once at the top of a system, with the way to share it under it', () => {
    const html = renderToStaticMarkup(<Toolbar />)

    // No breadcrumb at the top level: the name would be said twice.
    expect(html).not.toContain('topbar__trail')
    expect(html.match(/topbar__diagram-name/g)?.length).toBe(1)
    // The link to here stands under the name, outside any strip.
    expect(html).toMatch(/aria-label="Share a link to here…"/)
  })

  it('shows the way here only inside another diagram, ending at the name that opens the Library', () => {
    useDiagrams.setState({ trail: [{ diagram: 'd0', name: 'Orders API', block: null }] })
    const html = renderToStaticMarkup(<Toolbar />)
    const here = strip(html)

    expect(html).toContain('topbar__trail')
    // The strip holds the crumbs alone; the name button follows it — where you are, and the way to every diagram.
    expect(here).not.toContain('topbar__diagram')
    expect(html.indexOf('topbar__trail')).toBeLessThan(html.indexOf('topbar__diagram'))
    expect(html.match(/topbar__diagram-name/g)?.length).toBe(1)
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

  const nameArea = (html: string) => html.match(/<div class="topbar__named">[\s\S]*?<\/div><\/div><div class="topbar__actions">/)?.[0] ?? ''

  it('stands under the name, inside it or out, and offers the link to here', () => {
    useDiagrams.setState({ id: 'd1', name: 'Payments', trail: [{ diagram: 'd0', name: 'Orders API', block: null }] })
    const html = renderToStaticMarkup(<Toolbar />)

    // The crumbs stand before the name block; the link sits inside it, at the end of the line.
    expect(html.indexOf('Orders API')).toBeLessThan(html.indexOf('topbar__named'))
    expect(nameArea(html)).toMatch(/<button[^>]*class="topbar__line-icon"[^>]*aria-label="Share a link to here…"[^>]*>/)
  })

  it('takes its wording from the share: Copy link to here where a link exists, Share a link to here… where not', () => {
    useDiagrams.setState({ id: 'd1', name: 'Payments', trail: [] })
    vi.stubGlobal('localStorage', fakeLocalStorage())
    try {
      const bare = nameArea(renderToStaticMarkup(<Toolbar />))
      expect(bare).toContain('aria-label="Share a link to here…"')
      expect(bare).toContain('>Only in this browser</button>')

      noteShare('d1', share)
      const shared = nameArea(renderToStaticMarkup(<Toolbar />))
      expect(shared).toContain('aria-label="Copy link to here"')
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
    // The name's item hands the one chosen block, and none where it would be ambiguous.
    expect(sources['./Toolbar.tsx']!).toMatch(/copyLinkToHere\(chosen\.length === 1 \? chosen\[0\] : undefined\)/)
    // The block menu's copy-link case and the name both reach the one handler.
    expect(sources['../canvas/ContextMenu.tsx']!).toMatch(/case 'copy-link':\s*\n\s*if \(nodes\.length === 1 && nodes\[0\]\) void copyLinkToHere\(nodes\[0\]\)/)
    expect(sources['../state/linkToHere.ts']!).toBeDefined()
    expect(sources['../state/linkToHere.ts']!).toMatch(/export async function copyLinkToHere\(blockId\?: string\)/)
  })
})
