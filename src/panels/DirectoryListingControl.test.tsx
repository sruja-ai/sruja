import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { searchWorkspaceDirectory } from '../io/workspaceDirectory.ts'
import { panelTest } from '../testing/panelTest.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { DirectoryListingControl } from './DirectoryListingControl.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { callback: true, ref: true }),
}))

const ID = 'abcdefghijklmnop'
const panel = panelTest(() => renderToStaticMarkup(<DirectoryListingControl id={ID} />))
const { draw, click } = panel
const retry = () => (panel.button('Try again').onClick as (event: unknown) => void)({ currentTarget: { closest: () => null } })
const originalAuth = firebaseAuth()
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

let service: ReturnType<typeof fakeTeamService>
let signedIn: string | null
let notify: (who: SignedIn | null) => void

const drawing = (blocks: string[]) => ({
  version: 2,
  diagrams: [{ id: 'top', name: 'Top', model: { overview: { purpose: 'Takes payments' }, about: {}, nodes: blocks.map((name, at) => ({ id: `b${at}`, name, type: 'service' })) } }],
})
const listedTitles = async () => {
  const found = await searchWorkspaceDirectory({ words: '', team: '' }, null, 'ben')
  return found.ok ? found.value.systems.map((system) => system.title) : found.reason
}
const open = async () => {
  draw()
  await settle()
  return draw()
}

beforeEach(async () => {
  panel.reset()
  service = fakeTeamService()
  service.signUp('ana', 'acme.example')
  service.signUp('ben', 'acme.example')
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  signedIn = 'ana'
  firebaseAuthIs({
    ...originalAuth,
    available: true,
    idToken: async () => signedIn,
    // As the real one does, it tells the sign-in at once, and again when Firebase has loaded.
    whenChanged: (heard) => {
      notify = heard
      heard(null)
      void Promise.resolve().then(() => heard(null))
      return () => {}
    },
  })
  const sent = await sendTeamShare(ID, { title: 'Checkout', days: 30, note: '', summary: '', lastSeen: null, diagram: drawing(['Payments API', ...Array.from({ length: 9 }, (_, at) => `Worker ${at}`)]) }, 'ana')
  expect(sent.ok).toBe(true)
})

afterEach(() => {
  panel.dispose()
  shareServiceIs(null)
  shareFetchIs((input, init) => globalThis.fetch(input, init))
  firebaseAuthIs(originalAuth)
})

it('shows the owner what would be listed, then lists and unlists the link', async () => {
  const before = await open()
  expect(before).toContain('Not listed. Teammates need the link')
  expect(before).toContain('Takes payments')
  expect(before).toContain('<dt>Team</dt><dd>Unknown</dd>')
  expect(before).toContain('Payments API')
  expect(before).toContain('and 2 more')
  expect(await listedTitles()).toEqual([])

  expect(click('List in directory')).toContain('Saving…')
  await settle()
  expect(draw()).toContain('Listed. Teammates with access')
  expect(await listedTitles()).toEqual(['Checkout'])

  click('Remove from directory')
  await settle()
  expect(draw()).toContain('Not listed.')
  expect(await listedTitles()).toEqual([])
})

it('asks the service once as the sheet opens', async () => {
  const request = vi.fn(service.request)
  shareFetchIs(request)
  expect(await open()).toContain('Not listed.')
  expect(request).toHaveBeenCalledOnce()
})

it('draws nothing for a teammate, and goes away when the owner signs out', async () => {
  signedIn = 'ben'
  expect(await open()).toBe('')
  signedIn = 'ana'
  notify(null)
  await settle()
  expect(draw()).toContain('Not listed.')
  signedIn = null
  notify(null)
  await settle()
  expect(draw()).toBe('')
})

it('offers another try when the service does not answer', async () => {
  shareFetchIs(async () => Promise.reject(new Error('offline')))
  expect(await open()).toContain('Could not check whether this link is in the Workspace directory.')
  shareFetchIs(service.request)
  retry()
  await settle()
  expect(draw()).toContain('Not listed.')
})

it('keeps saying what the service last confirmed when a change gets no answer', async () => {
  await open()
  shareFetchIs(async () => Promise.reject(new Error('offline')))
  click('List in directory')
  await settle()
  const after = draw()
  expect(after).toContain('Not listed.')
  expect(after).toContain('this may not have changed')
})

it('drops an answer that comes after the person signed out', async () => {
  await open()
  let answerNow = () => {}
  shareFetchIs(async (input, init) => {
    await new Promise<void>((resolve) => (answerNow = resolve))
    return service.request(input, init)
  })
  click('List in directory')
  await settle()
  signedIn = null
  notify(null)
  answerNow()
  await settle()
  expect(draw()).toBe('')
})

it('offers another try when the sign-in could not be renewed', async () => {
  const renew = vi.fn(async (): Promise<string | null> => Promise.reject(new Error('offline')))
  firebaseAuthIs({ ...firebaseAuth(), idToken: renew })
  expect(await open()).toContain('Could not check whether this link is in the Workspace directory.')
  renew.mockResolvedValueOnce('ana')
  retry()
  await settle()
  expect(draw()).toContain('Not listed.')

  click('List in directory')
  await settle()
  const after = draw()
  expect(after).not.toContain('Saving…')
  expect(after).toContain('Not listed.')
  expect(after).toContain('this may not have changed')
  expect(await listedTitles()).toEqual([])
})

it('takes the controls away as soon as another account signs in', async () => {
  await open()
  let answerNow = () => {}
  shareFetchIs(async (input, init) => {
    await new Promise<void>((resolve) => (answerNow = resolve))
    return service.request(input, init)
  })
  signedIn = 'ben'
  notify({ uid: 'ben', email: 'ben@acme.example', hd: 'acme.example' })
  expect(draw()).toBe('')
  await settle()
  answerNow()
  await settle()
  expect(draw()).toBe('')
})
