import { useUi } from '../state/ui.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shareFetchIs } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { setOrigin } from '../state/teamLinks.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { panelTest } from '../testing/panelTest.ts'
import { DependantSystems } from './DependantSystems.tsx'

const openTeamSystem = vi.hoisted(() => vi.fn(async (_asked: { link: string; title?: string }) => true))
vi.mock('../state/openTeamSystem.ts', () => ({ openTeamSystem }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { callback: true, ref: true }),
}))

const CHECKOUT = 'checkoutsystem01'
const LEDGER = 'ledgersystem0001'
const system = (n: number, title = `System ${n}`) => ({ id: `link${String(n).padStart(12, '0')}`, title, team: n % 2 ? 'Shop' : '', version: 1, publishedAt: '2020-03-02T10:00:00.000Z' })

let rootId: string
let team: ReturnType<typeof listedSystems>
let answers: Record<string, () => Promise<Response> | Response>
const panel = panelTest(() => renderToStaticMarkup(<DependantSystems rootId={rootId} />))
const settled = async () => {
  await new Promise<void>((resolve) => setTimeout(resolve, 5))
  return panel.draw()
}
const refuse = (status: number, error: string) => () => Response.json({ error }, { status })
const list = (...systems: object[]) => () => Response.json({ systems })

beforeEach(() => {
  const entries = new Map<string, string>()
  const storage: StorageLike = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  useDiagramStorage(storage)
  useDiagrams.setState({ ...createDiagramsState(), id: 'd1' }, true)
  setOrigin('d1', { share: CHECKOUT, version: 1 }, storage)
  setOrigin('d2', { share: LEDGER, version: 1 }, storage)
  rootId = 'd1'
  team = listedSystems()
  team.signIn(BEN)
  answers = {}
  shareFetchIs(async (input) => {
    const id = String(input).split('/').at(-2)
    if (id === CHECKOUT) return answers[CHECKOUT]!()
    if (id === LEDGER) return answers[LEDGER]!()
    throw new Error('Unexpected system in test request')
  })
  openTeamSystem.mockClear()
  panel.reset()
})
afterEach(() => {
  panel.dispose()
  team.dispose()
  vi.unstubAllGlobals()
})

it('says it is looking, then names each system as text, with its team and day', async () => {
  answers[CHECKOUT] = list(system(1, '<img src=x>'), system(2))
  expect(panel.draw()).toContain('Looking…')
  const html = await settled()
  expect(html).toContain('&lt;img src=x&gt;')
  expect(html).not.toContain('<img')
  expect(html).toContain('Shop · Published 2 Mar 2020')
  expect(html).toContain('Team unknown · Published 2 Mar 2020')
  expect(html).not.toContain('Looking…')
  panel.click('System 2')
  expect(openTeamSystem).toHaveBeenCalledWith(expect.objectContaining({ link: system(2).id, title: 'System 2' }))
})

it('shows ten, then all of them', async () => {
  answers[CHECKOUT] = list(...Array.from({ length: 12 }, (_, n) => system(n)))
  panel.draw()
  expect(await settled()).not.toContain('System 10')
  expect(panel.click('Show all 12')).toContain('System 11')
})

it('says none were found only when the service said so', async () => {
  answers[CHECKOUT] = list()
  panel.draw()
  expect(await settled()).toContain('None found')
})

it.each([
  ['asked too often', refuse(429, 'often'), 'asked too often'],
  ['a fault in the service', refuse(503, 'unknown'), 'could not be read just now'],
  ['no answer', () => Promise.reject(new TypeError('offline')), 'did not answer'],
  ['a stopped link', refuse(404, 'none'), 'was stopped, has run out, or is closed to you'],
])('after %s, says so and tries again', async (_what, answer, words) => {
  answers[CHECKOUT] = answer
  panel.draw()
  const html = await settled()
  expect(html).toContain(words)
  expect(html).not.toContain('None found')
  answers[CHECKOUT] = list(system(1))
  panel.click('Try again')
  expect(await settled()).toContain('System 1')
})

it('shows nothing at all when the service has this switched off', async () => {
  answers[CHECKOUT] = refuse(404, 'unknown')
  panel.draw()
  expect(await settled()).toBe('')
})

it('asks for a sign-in, and takes the systems off the screen on a sign-out', async () => {
  answers[CHECKOUT] = list(system(1))
  panel.draw()
  expect(await settled()).toContain('System 1')
  team.signIn(null)
  const html = await settled()
  expect(html).toContain('Sign in to see')
  expect(html).not.toContain('System 1')
  team.signIn(BEN)
  expect(await settled()).toContain('System 1')
  answers[CHECKOUT] = refuse(401, 'word')
  panel.reset()
  panel.draw()
  expect(await settled()).toContain('sign-in is too old')
  expect(() => panel.button(/Sign in with Google/)).not.toThrow()
})

it('drops an answer that comes after the person moved to another system', async () => {
  let answerCheckout: (response: Response) => void = () => {}
  answers[CHECKOUT] = () => new Promise<Response>((resolve) => (answerCheckout = resolve))
  answers[LEDGER] = list(system(2, 'Ledger reports'))
  panel.draw()
  await settled()
  useDiagrams.setState({ id: 'd2' })
  rootId = 'd2'
  panel.draw()
  expect(await settled()).toContain('Ledger reports')
  answerCheckout(Response.json({ systems: [system(1, 'Checkout reports')] }))
  const html = await settled()
  expect(html).toContain('Ledger reports')
  expect(html).not.toContain('Checkout reports')
})

it('asks nothing for a system without a team link', async () => {
  rootId = 'd3'
  useDiagrams.setState({ id: 'd3' })
  expect(panel.draw()).toBe('')
})

it('identifies the source version and opens review for this system only', async () => {
  vi.stubEnv('VITE_VERSION_REVIEW', '1')
  try {
    answers[CHECKOUT] = list({ ...system(1), version: 7 })
    panel.draw()
    const html = await settled()
    expect(html).toContain('Version 7')
    expect(html).toContain('Declared')
    panel.click('Review this system with affected teams')
    expect(useUi.getState().versionReview).toBe(true)
    expect(openTeamSystem).not.toHaveBeenCalled()
    rootId = 'd2'
    answers[LEDGER] = list(system(2))
    panel.draw()
    expect(await settled()).not.toContain('Review this system with affected teams')
  } finally {
    vi.unstubAllEnvs()
    useUi.getState().setVersionReview(false)
  }
})
