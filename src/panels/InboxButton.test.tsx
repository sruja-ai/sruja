import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceIs } from '../io/share.ts'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import type { LibraryNews } from './nameButtonLabel.ts'
import { InboxButton } from './InboxButton.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots()),
}))

const ORIGINAL_AUTH = firebaseAuth()
const ana: SignedIn = { uid: 'ana', email: 'ana@acme.example', hd: 'acme.example' }

let news: LibraryNews = { links: 0, reviews: 0, discussions: 0 }
const panel = panelTest(() => renderToStaticMarkup(<InboxButton news={news} />))

function authIs(who: SignedIn | null, available = true) {
  firebaseAuthIs({ ...ORIGINAL_AUTH, available, current: () => who, idToken: async () => null, signOut: async () => {}, whenChanged: () => () => {} })
}

beforeEach(() => {
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  })
  panel.reset()
  news = { links: 0, reviews: 0, discussions: 0 }
  authIs(ana)
  shareServiceIs('https://share.example')
})

afterEach(() => {
  panel.dispose()
  firebaseAuthIs(ORIGINAL_AUTH)
  shareServiceIs(null)
  useUi.setState({ inbox: false })
  vi.unstubAllGlobals()
})

it('draws nothing signed out, in a build without sign-in, or without team links', () => {
  authIs(null)
  expect(panel.draw()).toBe('')
  panel.reset()
  authIs(ana, false)
  expect(panel.draw()).toBe('')
  panel.reset()
  authIs(ana)
  shareServiceIs('')
  expect(panel.draw()).toBe('')
})

it('counts waiting reviews and discussions, not watched-link news, and opens the inbox', () => {
  news = { links: 2, reviews: 1, discussions: 2 }
  const drawn = panel.draw()
  expect(drawn).toContain('aria-label="Inbox — 3 waiting"')
  panel.button(/Inbox — 3 waiting/).onClick()
  expect(useUi.getState().inbox).toBe(true)
})

it('stays quiet while nothing waits', () => {
  news = { links: 5, reviews: 0, discussions: 0 }
  const drawn = panel.draw()
  expect(drawn).toContain('aria-label="Inbox"')
  expect(drawn).not.toContain('aria-label="Inbox —')
  expect(drawn).not.toContain('icon-button__count')
})