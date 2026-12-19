import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { useProviders } from '../io/files/providers.ts'
import type { FileProvider, ProviderId } from '../io/files/types.ts'
import { shareServiceIs } from '../io/share.ts'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { bundledExamples } from '../state/examples.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { pageTitle } from './documentTitle.ts'
import { nameButtonLabel } from './nameButtonLabel.ts'
import { whereItLives } from './whereItLives.ts'
import { Library } from './Library.tsx'

vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

function fakeProvider(id: ProviderId, label: string, isAvailable: boolean): FileProvider {
  return {
    id,
    label,
    available: () => isAvailable,
    open: async () => ({ ok: false, problem: 'cancelled' }),
    save: async () => ({ ok: false, problem: 'cancelled' }),
    saveAs: async () => ({ ok: false, problem: 'cancelled' }),
  }
}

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

const headButtons = (html: string) =>
  [...html.matchAll(/<button\b[^>]*class="library__action[^"]*"[^>]*>(.*?)<\/button>/g)].map(([, inner]) => (inner ?? '').split(/<[^>]+>/).join('')).map((words) => words.trim())
const foot = (html: string) =>
  (html.match(/<p class="popover__foot">(.*?)<\/p>/)?.[1] ?? '').split('&quot;').join('"')

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ library: true, morePage: null, sharing: false, unseenWatched: 0 })
  useProviders([])
  shareServiceIs('')
})

afterEach(() => {
  useProviders(null)
})

describe('the Library', () => {
  it('is closed until it is asked for', () => {
    useUi.setState({ library: false })
    expect(renderToStaticMarkup(<Library />)).toBe('')
  })

  it('holds the four sections, starting and opening above them all', async () => {
    await bundledExamples()
    const who = { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
    firebaseAuthIs(as({ current: () => who }))
    shareServiceIs('https://share.example')

    const html = renderToStaticMarkup(<Library />)
    const head = html.indexOf('library__head')
    const device = html.indexOf('On this device')
    const links = html.indexOf('My links')
    const watching = html.indexOf('Watching')
    const examples = html.indexOf('Examples')

    expect(head).toBeGreaterThan(-1)
    expect(device).toBeGreaterThan(head)
    expect(links).toBeGreaterThan(device)
    expect(watching).toBeGreaterThan(links)
    expect(examples).toBeGreaterThan(watching)
  })

  it('keeps starting and opening at the head: New, New with the same packs, Open a file, Drive', () => {
    useProviders([fakeProvider('local', 'this computer', true), fakeProvider('drive', 'Google Drive', true)])

    const html = renderToStaticMarkup(<Library />)
    const offered = headButtons(html)

    expect(offered[0]).toBe('New')
    // The same-packs choice stands under the small arrow, closed until it is asked for.
    expect(html).toMatch(/aria-label="New with the same packs" aria-expanded="false"/)
    expect(offered).toContain('Open a file…')
    expect(offered).toContain('Open from Google Drive…')
    // Saving and exporting the open diagram are More's to offer, and marking as checked is Properties'.
    expect(offered).not.toContain('Download')
    expect(offered).not.toContain('Export…')
    expect(offered).not.toContain('Save to a file…')
    expect(offered).not.toContain('Mark as checked')
  })

  it('asks the local file picker where there is no local provider, and offers each remote one', () => {
    useProviders([fakeProvider('drive', 'Google Drive', true)])
    const html = renderToStaticMarkup(<Library />)

    expect(headButtons(html)).toContain('Open from Google Drive…')
    expect(html).toContain('type="file"')
  })

  it('says at the foot what Ctrl/Cmd+S saves to, and the file drop where there is no file', () => {
    expect(foot(renderToStaticMarkup(<Library />))).toBe('A diagram file dropped anywhere on the page opens as a new diagram.')

    useProviders([fakeProvider('local', 'this computer', true)])
    useDiagrams.setState({ file: { provider: 'local', id: 'f1', name: 'orders.json', version: '1' } })

    expect(foot(renderToStaticMarkup(<Library />))).toBe('Ctrl/Cmd+S saves to "orders.json" on this computer.')
  })

  it('sorts local diagrams by recent use, the open one first, and says which system each is part of', () => {
    vi.stubGlobal('localStorage', fakeStorage())
    try {
      // The kept diagrams say which system they belong to: a block of Orders system opens Orders API.
      const systemTop = { id: 'd1', name: 'Orders system', savedAt: savedAt(1), viewport: DEFAULT_VIEWPORT, model: model([{ ...node('svc', 'service'), opens: 'd2' }, node('payblk', 'service'), node('oldblk', 'service')]), systemId: 's1', parent: null }
      saveSaved(
        {
          version: 3,
          open: 'd3',
          prefs: { recentDiagrams: ['d2', 'd4'] },
          systems: { s1: { id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' } },
          diagrams: [
            systemTop,
            { id: 'd2', name: 'Orders API', savedAt: savedAt(2), viewport: DEFAULT_VIEWPORT, model: model([node('api', 'service')]), systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc' } },
            { id: 'd3', name: 'Payments sketch', savedAt: savedAt(3), viewport: DEFAULT_VIEWPORT, model: model([node('pay', 'service')]), systemId: 's1', parent: { diagramId: 'd1', blockId: 'payblk' } },
            { id: 'd4', name: 'Old checkout', savedAt: savedAt(4), viewport: DEFAULT_VIEWPORT, model: model([node('old', 'service')]), systemId: 's1', parent: { diagramId: 'd1', blockId: 'oldblk' } },
          ],
        },
        localStorage as unknown as Parameters<typeof saveSaved>[1],
      )
      useDiagrams.setState({
        id: 'd3',
        name: 'Payments sketch',
        listing: [
          { id: 'd1', name: 'Orders system', savedAt: savedAt(1) },
          { id: 'd2', name: 'Orders API', savedAt: savedAt(2) },
          { id: 'd3', name: 'Payments sketch', savedAt: savedAt(3) },
          { id: 'd4', name: 'Old checkout', savedAt: savedAt(4) },
        ],
      })

      const html = renderToStaticMarkup(<Library />)
      const names = [...html.matchAll(/<span class="library__name">([^<]*)<\/span>/g)].map((match) => match[1])

      // The open one first, then the recent order, then the rest; the top of a system needs no context of its own.
      expect(names).toEqual(['Payments sketch', 'Orders API', 'Old checkout', 'Orders system'])
      // The member row says which system holds it, and the top's row says nothing of one.
      expect(html).toContain('Open now')
      expect(html).toMatch(/<span class="library__when">Saved [^<]*· part of Orders system<\/span>/)
      expect(html).not.toMatch(/Orders system<\/span><span class="library__when">[^<]*part of/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps every local row reachable with its actions in one menu: open, rename, duplicate, delete', () => {
    useDiagrams.setState({ listing: [{ id: 'd1', name: 'Orders system', savedAt: savedAt(1) }] })
    const html = renderToStaticMarkup(<Library />)

    expect(html).toMatch(/aria-label="Actions for Orders system"/)
    // The actions themselves are done in a page the moment the menu is opened; a server that draws one once has none of
    // that, so the wiring is read from the source, as the review's cards are.
    const [library] = Object.values(import.meta.glob<string>('./Library.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(library).toMatch(/open\(row\.id\)/)
    expect(library).toMatch(/rename\(/)
    expect(library).toMatch(/duplicate\(row\.id\)/)
    expect(library).toMatch(/remove\(row\.id\)/)
    // A system's top is copied whole, new ids throughout: a bare copy of an overview would hang in
    // no system with its insides still pointing at the original's children.
    expect(library).toMatch(/duplicateSystem\(row\.id\)/)
  })

  // The rename box keeps the sheet's Tab to itself: only Enter and Escape are its own keys.
  it('keeps the sheet\u2019s Tab order while a name is being typed', () => {
    const [library] = Object.values(import.meta.glob<string>('./Library.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(library).toMatch(/event\.key !== 'Enter' && event\.key !== 'Escape'\) return/)
  })

  // The name of a link row copies the link, where the key is not needed to open it.
  it('copies a team link when its row is pressed, and hands anonymous ones their settings', () => {
    const [library] = Object.values(import.meta.glob<string>('./Library.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(library).toMatch(/onOpen=\{\(one: MyShare\) =>/)
    expect(library).toMatch(/mode === 'team'/)
  })

  // A way back for the menu: Escape closes it and leaves the Library standing, for the next Escape to close.
  it('closes a row menu with Escape, and the Library with the next one', () => {
    const [library] = Object.values(import.meta.glob<string>('./Library.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(library).toMatch(/menu\.open && event\.key === 'Escape'[\s\S]{0,120}stopPropagation\(\)[\s\S]{0,120}menu\.close\(\)/)
  })

  it('shows My links and Watching only where a share service is on, with sign-in at the head of My links', () => {
    firebaseAuthIs(as())
    expect(renderToStaticMarkup(<Library />)).not.toContain('My links')

    shareServiceIs('https://share.example')
    const html = renderToStaticMarkup(<Library />)
    expect(html).toContain('My links')
    expect(html).toContain('Sign in with Google')

    // Signed in, the watched links stand under their own heading, as My links has always held them.
    const who = { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
    firebaseAuthIs(as({ current: () => who }))
    expect(renderToStaticMarkup(<Library />)).toContain('Watching')
  })

  it('draws none of My links where sign-in is not in this build', () => {
    firebaseAuthIs(as({ available: false }))
    shareServiceIs('https://share.example')

    expect(renderToStaticMarkup(<Library />)).not.toContain('My links')
  })

  it('draws the examples it has read, and stands them under the device rows', async () => {
    await bundledExamples()
    useDiagrams.setState({ listing: [{ id: 'd1', name: 'Orders system', savedAt: savedAt(1) }] })

    const html = renderToStaticMarkup(<Library />)
    expect(html).toContain('GCP data lake')
    expect(html.indexOf('library__diagrams')).toBeLessThan(html.indexOf('Examples'))
  })

  it('says what level the open diagram is drawn at, beside the name on the bar', () => {
    useDiagram.setState({ model: { ...useDiagram.getState().model, level: 'containers' } })

    expect(nameButtonLabel('Orders system', 0)).toBe('Library — Orders system')
    expect(nameButtonLabel('Orders system', 2)).toBe('Library — Orders system — 2 watched links with news')
    expect(nameButtonLabel('Orders system', 1)).toBe('Library — Orders system — 1 watched link with news')
    expect(renderToStaticMarkup(<Library />)).not.toContain('topbar__level')
  })

  it('names the browser tab: the drawing within its system, its overview, or the app alone', () => {
    expect(pageTitle(null, null, false)).toBe('Sruja')
    expect(pageTitle('', null, false)).toBe('Sruja')
    expect(pageTitle(null, 'Payments', true)).toBe('Sruja')
    expect(pageTitle('Orders', null, false)).toBe('Orders — Sruja')
    expect(pageTitle('Orders', 'Payments', false)).toBe('Orders · Payments — Sruja')
    expect(pageTitle('Payments', 'Payments', false)).toBe('Payments — Sruja')
    expect(pageTitle('Orders', 'Payments', true)).toBe('Payments Overview — Sruja')
  })

  it('keeps a tab title to one short line, whatever the names it is given', () => {
    expect(pageTitle('  Orders \n system ', 'Payments', false)).toBe('Orders system · Payments — Sruja')
    const long = 'O'.repeat(80)
    expect(pageTitle('🎨'.repeat(61), null, false)).toBe(`${'🎨'.repeat(60)}… — Sruja`)
    expect(pageTitle(long, null, false)).toBe(`${'O'.repeat(60)}… — Sruja`)
    expect(pageTitle('Orders', long, true)).toBe(`${'O'.repeat(60)}… Overview — Sruja`)
  })

  // A shared link lands on a view-only page, and under 600 wide the bar hides the line that says
  // where the diagram lives. The Library is the one place such a visit is sent to (the diagram
  // button always shows), so it carries the sentence — plain words, no button of its own: its own
  // action would open the Library it stands in.
  it('says where the diagram lives under On this device while only looking, and not while editing', () => {
    // The state kept here is a plain diagram: no file, no share, no team link — the line's bare words.
    const said = whereItLives({ saved: useUi.getState().saved, file: null, share: null, origin: null, head: null })

    useUi.setState({ viewOnly: true })
    expect(renderToStaticMarkup(<Library />)).toContain(`<p class="library__where">${said.words}</p>`)

    useUi.setState({ viewOnly: false })
    expect(renderToStaticMarkup(<Library />)).not.toContain('library__where')
  })
})

/** The day a listing row carries, ascending by the number given. */
function savedAt(day: number): number {
  return Date.UTC(2026, 11, day, 12, 0, 0)
}

/** The page's storage as this test keeps it: a map in place of what the browser holds. */
function fakeStorage() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}
