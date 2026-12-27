import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { A_MINUTE, useTeamHead } from '../state/teamHead.ts'
import { setOrigin } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { label, panelTest } from '../testing/panelTest.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { VersionBarFor } from './VersionBar.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<VersionBarFor />), {
  nameOf: (props) => label(props.children, ' ').replace(/\s+/g, ' ').trim(),
})
const { draw, click } = panel

const originalAuth = firebaseAuth()
const share = 'abcdefghijklmnop'
const diagram = 'orders'
const path = `/s/${share}`
const head = { version: 4, publishedAt: '2027-01-03T00:00:00.000Z', note: '' }
const version = { n: 2, publishedAt: 'unknown', publishedBy: 'dev@example.com', note: '', summary: '' }
const token = vi.fn<() => Promise<string | null>>()
let signedIn: boolean
let watching: boolean
let versions: typeof version[]
let refused: string | null
let page: EventTarget & { visibilityState: string; activeElement: null }

const request = vi.fn<typeof fetch>(async (url, init) => {
  const route = new URL(String(url)).pathname
  if (refused === route) return Response.json({ error: 'team' }, { status: 403 })
  if (route === `${path}/head`) return Response.json(head)
  if (route === '/me/watching') return Response.json({
    watching: watching ? [{ id: share, title: 'Orders', latestVersion: 4, lastSeenVersion: 2, summary: '', publishedAt: head.publishedAt }] : [],
  })
  if (route === `${path}/versions`) return Response.json({ versions })
  if (route === `${path}/watch`) {
    watching = init?.method === 'PUT'
    return new Response(null, { status: 204 })
  }
  if (route === `${path}/versions/2` || route === `${path}/versions/4`) {
    return Response.json({ ...version, linkMadeAt: '2026-12-10T12:00:00.000Z', diagram: { title: 'Published orders' } })
  }
  throw new Error(`Unexpected request ${route}`)
})

beforeEach(() => {
  panel.reset()
  signedIn = true
  watching = false
  versions = [version]
  refused = null
  request.mockClear()
  token.mockReset().mockResolvedValue('token')
  firebaseAuthIs({
    ...originalAuth, available: true, idToken: token,
    current: () => signedIn ? { uid: 'reader', email: null, hd: 'example.com' } : null,
  })
  shareServiceIs('https://share.example')
  shareFetchIs(request)
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
  })
  page = Object.assign(new EventTarget(), { visibilityState: 'visible', activeElement: null })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('HTMLElement', class {})
  useDiagrams.setState({ id: diagram })
  useTeamHead.getState().clear()
  useUi.setState({ sharing: false, publishing: false, linkSettings: null, toasts: [] })
  setOrigin(diagram, { share, version: 1 })
})

afterEach(() => {
  panel.dispose()
  useTeamHead.getState().clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  firebaseAuthIs(originalAuth)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

const messages = () => useUi.getState().toasts.map((toast) => toast.message).join(' ')

it('rolls back optimistic watch changes on missing identity and service refusal, then allows retry', async () => {
  draw()
  await vi.waitFor(() => expect(draw()).toContain('A newer version, 4'))
  await vi.waitFor(() => expect(request.mock.calls.some(([url]) => String(url).endsWith('/me/watching'))).toBe(true))
  await new Promise<void>((resolve) => setTimeout(resolve, 0))

  token.mockResolvedValue(null)
  expect(click('Watch')).toContain('aria-pressed="true"')
  await vi.waitFor(() => expect(messages()).toContain('Sign in to watch this team link'))
  expect(draw()).toContain('aria-pressed="false"')

  token.mockResolvedValue('token')
  refused = `${path}/watch`
  click('Watch')
  await vi.waitFor(() => expect(messages()).toContain('This team link is for one Workspace'))
  expect(draw()).toContain('aria-pressed="false"')

  refused = null
  click('Watch')
  await vi.waitFor(() => expect(watching).toBe(true))
  expect(draw()).toContain('aria-pressed="true"')
  expect(click('Watching')).toContain('aria-pressed="false"')
  await vi.waitFor(() => expect(watching).toBe(false))
})

it('recovers history after sign-in and service failures, and opens the selected version or latest', async () => {
  const open = vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(true)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('A newer version, 4'))

  token.mockResolvedValue(null)
  click('History')
  await vi.waitFor(() => expect(messages()).toContain('Sign in to see the versions'))
  expect(draw()).not.toContain('Version history')

  token.mockResolvedValue('token')
  refused = `${path}/versions`
  click('History')
  await vi.waitFor(() => expect(messages()).toContain('This team link is for one Workspace'))
  expect(draw()).not.toContain('Version history')

  refused = null
  versions = []
  click('History')
  await vi.waitFor(() => expect(draw()).toContain('No versions of this link yet'))
  expect(click('Close')).not.toContain('Version history')

  versions = [version, { ...version, n: 4, note: 'New outbox', summary: 'Queue added' }]
  click('History')
  await vi.waitFor(() => expect(draw()).toContain('New outbox'))
  expect(draw()).toContain('Queue added')
  expect(draw()).not.toContain('Invalid Date')
  click(/^Version 2\b/)
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith(share, 2, '{"title":"Published orders"}', expect.any(Function), false, '2026-12-10T12:00:00.000Z'))
  click('Open where it changed')
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith(share, 4, '{"title":"Published orders"}', expect.any(Function), false, '2026-12-10T12:00:00.000Z'))
})

it('waits for sign-in and a visible page before reporting new versions, then forgets an unrelated diagram', async () => {
  signedIn = false
  expect(draw()).toBe('')
  expect(request).not.toHaveBeenCalled()

  signedIn = true
  watching = true
  page.visibilityState = 'hidden'
  page.dispatchEvent(new Event('visibilitychange'))
  expect(request).not.toHaveBeenCalled()
  page.visibilityState = 'visible'
  page.dispatchEvent(new Event('visibilitychange'))
  await vi.waitFor(() => expect(draw()).toContain('A newer version, 4'))

  useUi.getState().setSharing(true)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('aria-pressed="true"'))
  useDiagrams.setState({ id: 'unrelated' })
  draw()
  expect(draw()).toBe('')
  expect(useTeamHead.getState().head).toBeNull()
})

it('follows a publish from the Share sheet, and asks again as the link’s settings close a minute later', async () => {
  const headAsks = () => request.mock.calls.filter(([url]) => String(url).endsWith('/head')).length
  draw()
  await vi.waitFor(() => expect(draw()).toContain('A newer version, 4'))

  useUi.setState({ sharing: true })
  draw()
  setOrigin(diagram, { share, version: 5 })
  useTeamHead.getState().noteTeamPublish(share, { ...head, version: 5 })
  useUi.setState({ sharing: false })
  expect(draw()).not.toContain('newer version')
  expect(headAsks()).toBe(1)

  // The copy is behind again by the time the settings are closed.
  setOrigin(diagram, { share, version: 1 })
  useUi.setState({ linkSettings: share as never })
  draw()
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + A_MINUTE)
  useUi.setState({ linkSettings: null })
  draw()
  await vi.waitFor(() => expect(headAsks()).toBe(2))
  await vi.waitFor(() => expect(draw()).toContain('A newer version, 4'))
})

it('keeps the newer-version bar usable when the initial Watching list is refused', async () => {
  refused = '/me/watching'
  draw()
  await vi.waitFor(() => expect(draw()).toContain('aria-pressed="false"'))
  await vi.waitFor(() => expect(request.mock.calls.some(([url]) => String(url).endsWith(refused ?? ''))).toBe(true))
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  expect(draw()).toContain('Open where it changed')

  refused = null
  click('Watch')
  await vi.waitFor(() => expect(watching).toBe(true))
  expect(draw()).toContain('aria-pressed="true"')
})
