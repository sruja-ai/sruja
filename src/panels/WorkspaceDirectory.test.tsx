import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { listWatching, shareFetchIs } from '../io/share.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { panelTest } from '../testing/panelTest.ts'
import { WorkspaceDirectory } from './WorkspaceDirectory.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { callback: true, ref: true }),
}))

const onWatchingChanged = vi.fn()
const panel = panelTest(() => renderToStaticMarkup(<WorkspaceDirectory watchingChanges={0} onWatchingChanged={onWatchingChanged} />))
const { draw, click } = panel
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5))
const settled = async () => {
  await settle()
  return draw()
}
/** Draws until the search belongs to the sign-in, then waits for its answer. */
const open = () => {
  draw()
  draw()
  return settled()
}

let team: ReturnType<typeof listedSystems>
beforeEach(() => {
  panel.reset()
  onWatchingChanged.mockClear()
  team = listedSystems()
  useDirectorySearch.getState().keepFor(null)
})
afterEach(() => {
  panel.dispose()
  team.dispose()
})

it('shows what the Workspace has listed, and tells two systems apart by their team', async () => {
  await team.list({ id: 'link000000000001', title: 'Checkout', owner: 'Payments' })
  await team.list({ id: 'link000000000002', title: 'Checkout' })
  const html = await open()
  expect(html).toContain('2 systems')
  expect(html).toContain('Payments · Version 1 · Published')
  expect(html).toContain('Team unknown · Version 1')
  expect(html).toContain('<option>Payments</option>')
})

it('names the blocks that matched and the diagram each is in', async () => {
  await team.list({ id: 'link000000000001', title: 'Checkout' })
  await useDirectorySearch.getState().search({ words: 'ledger', team: '' })
  useDirectorySearch.getState().keepFor(BEN)
  await useDirectorySearch.getState().search({ words: 'ledger', team: '' })
  const html = await open()
  expect(html).toContain('1 system found')
  expect(html).toContain('Ledger in API, inside')
})

it('starts and ends a watch from a result', async () => {
  await team.list({ id: 'link000000000001', title: 'Checkout' })
  await open()
  click('Watch Checkout')
  expect(await settled()).toContain('Watching</button>')
  expect(await listWatching('ben')).toMatchObject({ ok: true, value: [{ title: 'Checkout' }] })
  click('Watch Checkout')
  expect(await settled()).toContain('Watch</button>')
  expect(onWatchingChanged).toHaveBeenCalledTimes(2)
})

it('says that nothing is listed, and offers another try when the service does not answer', async () => {
  expect(await open()).toContain('Nothing is listed yet.')
  shareFetchIs(async () => Promise.reject(new Error('offline')))
  await useDirectorySearch.getState().search({ words: '', team: '' })
  expect(draw()).toContain('The share service did not answer.')
  shareFetchIs(team.service.request)
  tryAgain()
  expect(await settled()).toContain('Nothing is listed yet.')
})

const tryAgain = () => (panel.button('Try again').onClick as (event: unknown) => void)({ currentTarget: { closest: () => null } })

it.each([
  ['nothing', () => true],
  ['only the directory', (url: string) => url.includes('/me/watching')],
])('offers Watch after another try, when the service first answered %s', async (_name, isLost) => {
  await team.list({ id: 'link000000000001', title: 'Checkout' })
  shareFetchIs(async (input, init) => (isLost(String(input)) ? Promise.reject(new Error('offline')) : team.service.request(input, init)))
  expect(await open()).not.toContain('Watch</button>')
  shareFetchIs(team.service.request)
  tryAgain()
  draw()
  expect(await settled()).toContain('Watch</button>')
  expect(draw()).not.toContain('Try again')
})

it('asks for a new sign-in when the last one is too old', async () => {
  shareFetchIs(async () => Response.json({ error: 'word' }, { status: 401 }))
  expect(await open()).toContain('Your sign-in is too old to search.')
})

it('takes the results away on sign-out', async () => {
  await team.list({ id: 'link000000000001', title: 'Checkout' })
  expect(await open()).toContain('Checkout')
  team.signIn(null)
  const html = await settled()
  expect(html).toContain('Sign in under My links')
  expect(html).not.toContain('Checkout')
})

it('shows nothing of the last search when the account changed while the Library was closed', async () => {
  await team.list({ id: 'link000000000001', title: 'Checkout' })
  useDirectorySearch.getState().keepFor(BEN)
  await useDirectorySearch.getState().search({ words: 'checkout', team: '' })
  team.signIn({ ...BEN, uid: 'eve', hd: 'other.example' })
  expect(draw()).not.toMatch(/checkout/i)
  expect(draw()).not.toMatch(/checkout/i)
  expect(useDirectorySearch.getState().query.words).toBe('')
})

it.each<[string, SignedIn, string]>([
  ['a personal account', { ...BEN, hd: null }, 'Links you made or watch are under My links.'],
  ['a Workspace that was not confirmed', { ...BEN, hd: null, sessionFailed: true }, 'We could not finish checking your account, so this list is closed. Choose Try again under My links.'],
])('asks nothing of the service for %s', async (_name, who, said) => {
  const asked = vi.fn(team.service.request)
  shareFetchIs(asked)
  team.signIn(who)
  expect(await open()).toContain(said)
  expect(asked).not.toHaveBeenCalled()
})
