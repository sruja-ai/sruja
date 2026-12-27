import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import type { Watching } from '../io/share.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import type { StorageLike } from '../io/storage.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { LinkRows, MyLinks, WatchingList, WatchingRows } from './MyLinks.tsx'
import { openWatched } from './linkOpen.ts'

/*
 * My links is drawn the way the Share sheet is: once, to markup. What it says about who is signed in, and whether it is
 * there at all where Firebase is not in the build, is what is read from it.
 */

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

describe('My links', () => {
  it('is not drawn at all where Firebase is not in this build', () => {
    firebaseAuthIs(as({ available: false }))
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toBe('')
  })

  it('asks for a sign-in where there is none', () => {
    firebaseAuthIs(as())
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('Sign in with Google')
    expect(said).toContain('Sign in to see the links')
  })

  it('asks with the branded Google button', () => {
    firebaseAuthIs(as())
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('share__google')
    expect(said).toContain('<svg')
  })

  it('draws each link as a row with its mode named', () => {
    const said = renderToStaticMarkup(
      <LinkRows
        rows={[
          { id: 's1', title: 'Deploy plan', mode: 'team', expiresAt: '2027-03-01T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' },
          { id: 's2', title: '', mode: 'link', expiresAt: '2027-04-01T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' },
        ]}
      />,
    )
    expect(said).toContain('share__list')
    expect(said).toContain('Deploy plan')
    expect(said).toContain('share__badge--team')
    expect(said).toContain('share__badge--anyone')
    expect(said).toContain('s2')
  })

  it('says no date where the service gave none, and the sheet still stands', () => {
    const html = renderToStaticMarkup(
      <LinkRows
        rows={[{ id: 's9', title: 'Odd row', mode: 'team', expiresAt: undefined as unknown as string, updatedAt: '2026-12-15T00:00:00.000Z' }]}
        onSettings={() => undefined}
        onStop={() => undefined}
      />,
    )

    // The words of a date are the service's to give: none said, none shown, and no fall-over.
    expect(html).toContain('Odd row')
    expect(html).not.toMatch(/until\s*undefined|until\s*NaN/)
    expect(html).not.toMatch(/class="share__row-until"/)
  })

  it('carries the settings of each link beside its stop, and hands the row over when asked', () => {
    const asked: string[] = []
    const said = renderToStaticMarkup(
      <LinkRows
        rows={[{ id: 's1', title: 'Deploy plan', mode: 'team', expiresAt: '2027-03-01T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' }]}
        onSettings={(one) => asked.push(one.id)}
        onOpen={(one) => asked.push(`open:${one.mode}`)}
      />,
    )

    expect(said).toMatch(/<button[^>]*>Link settings</)
    const [rows] = Object.values(import.meta.glob<string>('./MyLinks.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(rows).toMatch(/onOpen\?\.\(one\)/)
    expect(asked).toEqual([])
  })

  it('says who is signed in, and that team links are readable by the server', () => {
    firebaseAuthIs(
      as({
        current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
        whenChanged: (heard) => {
          heard({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' })
          return () => {}
        },
      }),
    )
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('a@example.com')
    expect(said).toContain('Workspace example.com')
    expect(said).toContain('we can read those')
    expect(said).toContain('Sign out')
  })

  // A Workspace sign-in whose confirm did not go through is not a personal account, though it looks like one: it is
  // said so, with a way to try again, right where the sign-in was made.
  it('says when the Workspace could not be confirmed, and offers to try again', () => {
    const unsure = { uid: 'user-1', email: 'a@example.com', hd: null, sessionFailed: true as const }
    firebaseAuthIs(
      as({
        current: () => unsure,
        whenChanged: (heard) => {
          heard(unsure)
          return () => {}
        },
      }),
    )
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('could not confirm your Workspace')
    expect(said).toContain('Try again')
    expect(said).toContain('Sign out')

    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: null }) }))
    expect(renderToStaticMarkup(<MyLinks />)).not.toContain('could not confirm your Workspace')
  })

  // Where the claims still know the Workspace, team links work with it: no doubt is said, whatever the
  // last sign-in went through.
  it('says no doubt where the claims know the Workspace', () => {
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com', sessionFailed: true }) }))
    expect(renderToStaticMarkup(<MyLinks />)).not.toContain('could not confirm your Workspace')
  })

  // Pressing the try again, and the mark the auth leaves when a session would not start, are done in a page the
  // moment it happens. A server that draws a page once has none of that, so it is read from the sources, as the
  // review's cards are.
  it('asks the sign-in once more when the try again is pressed, and the auth marks a session that would not start', () => {
    const [links] = Object.values(import.meta.glob<string>('./MyLinks.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [claims] = Object.values(import.meta.glob<string>('../io/accountClaims.ts', { eager: true, query: '?raw', import: 'default' }))

    // The try again signs in once more, and the links are read back for whoever is in then.
    expect(links).toMatch(/const tryAgain = async[\s\S]*?await firebaseAuth\(\)\.signInWithGoogle\(\)[\s\S]*?showLinks\(await readLinks\(\)/)
    // It asks once at a time: while a try stands, the press is held.
    expect(links).toMatch(/disabled=\{trying\}/)
    expect(links).toMatch(/Trying…/)
    // A try that lands where the last one did says so, where the press was made.
    expect(links).toMatch(/setSaid\(after\?\.sessionFailed/)
    // And a sign-in whose session would not start is marked, so the sheet can say why team links stay off.
    expect(claims).toMatch(/sessionFailed: true/)
  })
})

/** A keeper the tests can look into, for the saves the app writes while a link opens. */
function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

describe('the watched links', () => {
  /** One row as the watching list says it, so the section can be drawn from a stand-in of the list. */
  const watched = (over: Partial<Watching> = {}): Watching => ({
    id: 'abcdefghijklmnop',
    title: 'Orders platform',
    latestVersion: 9,
    lastSeenVersion: 9,
    summary: '',
    publishedAt: '2026-12-14T12:00:00.000Z',
    ...over,
  })

  it('lists each with its name and how far the link has come', () => {
    const said = renderToStaticMarkup(
      <WatchingRows
        rows={[
          watched({ title: 'Orders platform', latestVersion: 9 }),
          watched({ id: 'bbcdefghijklmnop', title: 'Deploy plan', latestVersion: 3, lastSeenVersion: 3 }),
        ]}
      />,
    )

    expect(said).toContain('share__list')
    expect(said).toContain('Orders platform')
    expect(said).toContain('Deploy plan')
    expect(said).toContain('v9')
    expect(said).toContain('v3')
    expect(said).not.toContain('version 9')
  })

  it('marks the link that is behind with a dot and the middot-joined note and summary it came with, and the seen ones with neither', () => {
    const said = renderToStaticMarkup(
      <WatchingRows
        rows={[
          watched({
            title: 'Orders platform',
            latestVersion: 9,
            lastSeenVersion: 7,
            note: 'Payments now writes to the outbox.',
            summary: '+ Outbox (queue)\n+ Orders API → Outbox',
          }),
          watched({ id: 'bbcdefghijklmnop', title: 'Deploy plan', latestVersion: 3, lastSeenVersion: 3, summary: '+ A replica for the sale' }),
        ]}
      />,
    )

    expect((said.match(/share__dot/g) ?? []).length).toBe(1)
    expect(said).toContain('Payments now writes to the outbox. · + Outbox (queue) · + Orders API → Outbox')
    expect(said).not.toContain('+ A replica for the sale')
  })

  it('says why a stop came to nothing while the rows still stand', () => {
    const said = renderToStaticMarkup(
      <WatchingList rows={[watched()]} said="The share service did not answer. Try the link again in a moment." />,
    )

    expect(said).toContain('Orders platform')
    expect(said).toMatch(/<button[^>]*>Stop</)
    expect(said).toMatch(/role="status"[^>]*>The share service did not answer/)
  })

  it('says why the list said nothing where there is nothing watched', () => {
    const said = renderToStaticMarkup(<WatchingList rows={[]} said="The share service did not answer. Try the link again in a moment." />)

    expect(said).toMatch(/role="status"[^>]*>The share service did not answer/)
    expect(said).not.toContain('Nothing watched yet')
  })

  it('offers to stop watching on each row, and stopping asks the service with the row\u2019s id and takes the row back out', () => {
    const said = renderToStaticMarkup(<WatchingRows rows={[watched()]} />)
    expect(said).toMatch(/<button[^>]*>Stop</)

    // The press asks the service and reads the list again, so the row is gone — done in a page, which a server
    // that draws one once has none of. So the wiring is read from the source, as the row's opening above is.
    const [links] = Object.values(import.meta.glob<string>('./MyLinks.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(links).toMatch(/unwatchTeam\(one\.id, token\)/)
    expect(links).toMatch(/stopWatching\(one\)/)
    expect(links).toMatch(/if \(ended\.ok\) showLinks\(await readLinks\(\)\)/)
  })

  // The list is asked beside the links this person made, and a row opens the link the way a shared link
  // opens — done in a page, which a server that draws one once has none of. So the wiring is read from the
  // source, as the try again above is.
  it('is read beside the made links once signed in, and a row opens its link through the store', () => {
    const [links] = Object.values(import.meta.glob<string>('./MyLinks.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [link] = Object.values(import.meta.glob<string>('./linkOpen.ts', { eager: true, query: '?raw', import: 'default' }))

    expect(links).toMatch(/listMyShares\(token\)[\s\S]*?listWatching\(token\)/)
    // A sign-out seen here, or one that happened in another tab, clears the lists as who changes, so one account's
    // rows are never shown for another while the reading is on its way.
    expect(links).toMatch(/whenChanged\(\(next\) => \{\s*setWho\(next\)[\s\S]*?setRows\(\[\]\)/)
    expect(link).toMatch(/openShared\(\{ id: one\.id, key: null \}/)
  })

  it('says nothing of watching where nobody is signed in', () => {
    firebaseAuthIs(as())

    expect(renderToStaticMarkup(<MyLinks />)).not.toContain('Watching')
  })

  describe('opening a watched row at its landing', () => {
    beforeEach(() => {
      vi.restoreAllMocks()
      // The app's own saves need a keeper that takes them: a landing the keeper refuses changes nothing.
      useDiagramStorage(fakeStorage())
      useDiagrams.setState(createDiagramsState(), true)
      useDiagram.setState(createInitialState(), true)
      useUi.setState({ toasts: [], sharing: true, selected: { nodes: [], edges: [] } })
    })

    it('opens a watched link at the landing of its latest version', async () => {
      vi.spyOn(useDiagrams.getState(), 'openShared').mockImplementation(async (_link, clear) => {
        await useDiagrams.getState().openBundle([{ id: 'top', name: 'Orders', model: model([node('q', 'queue')]) }])
        clear([])
      })

      await openWatched(watched({ landing: { diagram: 'top', block: 'q' } }))

      expect(useUi.getState().sharing).toBe(false)
      expect(useUi.getState().selected.nodes).toEqual(['q'])
    })

    it('opens a watched link at the top when its latest version has no landing', async () => {
      vi.spyOn(useDiagrams.getState(), 'openShared').mockImplementation(async (_link, clear) => {
        await useDiagrams.getState().openBundle([{ id: 'top', name: 'Orders', model: model([node('q', 'queue')]) }])
        clear([])
      })

      await openWatched(watched())

      expect(useUi.getState().sharing).toBe(false)
      expect(useUi.getState().selected.nodes).toEqual([])
    })
  })
})
