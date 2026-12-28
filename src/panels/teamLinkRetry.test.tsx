import { createElement, type ComponentProps, type DependencyList, type EffectCallback, type ReactElement } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { originOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { model, node } from '../testing/fixtures.ts'
import { ShareDialog } from './ShareDialog.tsx'
import { ShareSheet } from './ShareSheet.tsx'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

// As in LinkInteractions.test.tsx: the form's hooks are kept between draws, and only its effects are run.
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial),
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
    useCallback: <T extends (...args: never[]) => unknown>(callback: T, deps: DependencyList) =>
      active ? active.memo(callback, deps) : react.useCallback(callback, deps),
    useEffect: (effect: EffectCallback, deps?: DependencyList) => {
      if (active) active.effect(effect, deps)
      else react.useEffect(effect, deps)
    },
  }
})

const originalAuth = firebaseAuth()
let hooks = hookSlots()
const settle = () => new Promise<void>((done) => setTimeout(done, 0))

/** Draws the open share form and returns what its sheet was given. */
function drawSheet(): { sheet: Sheet; actions: ShareActions } {
  vi.mocked(jsxDEV).mockClear()
  function Form() {
    const form = ShareDialog() as ReactElement<object, (props: object) => ReactElement>
    hooks.reset()
    active = hooks
    try {
      return form.type(form.props)
    } finally {
      active = undefined
    }
  }
  renderToStaticMarkup(<Form />)
  hooks.commit()
  const drawn = vi.mocked(jsxDEV).mock.calls.find(([type]) => type === ShareSheet)
  if (!drawn) throw new Error('The share sheet was not drawn.')
  return drawn[1] as { sheet: Sheet; actions: ShareActions }
}

/** The share sheet as it was last drawn, as a person would see it: its markup. */
function drawnSheet(): string {
  const drawn = vi.mocked(jsxDEV).mock.calls.find(([type]) => type === ShareSheet)
  if (!drawn) throw new Error('The share sheet was not drawn.')
  return renderToStaticMarkup(createElement(ShareSheet, drawn[1] as ComponentProps<typeof ShareSheet>))
}

/** What the sheet offers, by what it says on its buttons, with whether each is held back. */
const offered = (html: string) => [...html.slice(html.indexOf('class="dialog__actions"')).matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)].map(([, attributes, inside]) => [(inside ?? '').split(/<[^>]+>/).join(''), /\bdisabled=""/.test(attributes ?? '')] as [string, boolean])

beforeEach(async () => {
  // A fresh set of slots for each case: a leftover sheet or effect of one case must never stand for another's.
  hooks = hookSlots()
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  })
  vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  await useDiagrams.getState().importModel(model([node('api', 'service')]), 'Orders')
  shareServiceIs('https://share.example')
  useUi.setState({ sharing: true })
})

afterEach(() => {
  hooks.dispose()
  useUi.setState({ sharing: false })
  firebaseAuthIs(originalAuth)
  shareServiceIs(null)
  shareFetchIs(fetch)
  vi.unstubAllGlobals()
})

it('says so when the sign-in cannot be refreshed, and makes the team link on a second try in the same dialog', async () => {
  const idToken = vi.fn(async (): Promise<string | null> => 'token')
  firebaseAuthIs({ ...originalAuth, available: true, idToken })
  const sent = vi.fn(async (_url: unknown, init?: RequestInit) =>
    init?.method === 'PUT'
      ? Response.json({ id: 'abcdefghij123456', expiresAt: '2099-01-01T00:00:00.000Z', version: 1 })
      : Response.json({ turnstile: null, maxBytes: 500_000, hooks: [] }),
  )
  shareFetchIs(sent)
  const puts = () => sent.mock.calls.filter(([, init]) => init?.method === 'PUT').length
  drawSheet()
  await settle()

  idToken.mockRejectedValueOnce(new Error('offline'))
  drawSheet().actions.makeTeam({ title: 'Orders', days: 90 })
  expect(drawSheet().sheet.doing).toBe('sending')
  await settle()
  const refused = drawSheet()
  expect(refused.sheet.doing).toBe('nothing')
  expect(refused.sheet.trouble).toBe('Your sign-in could not be checked, so no link was made. Check the connection, then try again.')
  expect(puts()).toBe(0)

  refused.actions.makeTeam({ title: 'Orders', days: 90 })
  await settle()
  const made = drawSheet()
  expect(made.sheet).toMatchObject({ doing: 'nothing', trouble: null, team: { version: 1 } })
  expect(puts()).toBe(1)
  expect(originOf(useDiagrams.getState().id)?.version).toBe(1)
})

it('offers the named choice only once the service has answered, and makes no link before it has', async () => {
  const who = { uid: 'one', email: 'ana@acme.example', hd: 'acme.example' }
  const idToken = vi.fn(async (): Promise<string | null> => 'token')
  const listeners = new Set<(heard: typeof who | null) => void>()
  firebaseAuthIs({
    ...originalAuth,
    available: true,
    idToken,
    current: () => who,
    // The real sign-in announces who is in the moment it is heard, so the sheet knows at once.
    whenChanged: (heard) => { listeners.add(heard); heard(who); return () => void listeners.delete(heard) },
  })
  // The service's answer is held back, so the ask stands while a fast hand reaches for the choice.
  const answer = () => Response.json({ turnstile: null, maxBytes: 500_000, days: 90, hooks: [] })
  let held: Promise<Response> | null = null
  const releasers: (() => void)[] = []
  const sent = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (init?.method === 'PUT') return Response.json({ id: 'abcdefghij123456', expiresAt: '2099-01-01T00:00:00.000Z', version: 1 })
    if (held === null) {
      held = new Promise<Response>((done) => { releasers.push(() => done(answer())) })
      return held
    }
    return answer()
  })
  shareFetchIs(sent)
  const putBodies = () => sent.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => JSON.parse(String(init?.body)))
  drawSheet()
  await settle()

  // While the answer is on its way, My team cannot be chosen.
  expect(drawSheet().sheet.check).toBe('asking')
  expect(drawnSheet()).toMatch(/id="share-mode-team"[^>]*disabled=""/)

  // And even where a team way was taken anyway, nothing of a named list stands to be typed, the make is held back,
  // and no link is asked of the service.
  drawSheet().actions.setMode('team')
  const forced = drawSheet()
  const forcedMarkup = drawnSheet()
  expect(forcedMarkup).not.toContain('id="share-members"')
  expect(offered(forcedMarkup)).toContainEqual(['Make the link', true])
  forced.actions.make()
  await settle()
  expect(putBodies()).toHaveLength(0)

  // The answer lands. The choice opens: team, the people named, a draft, and the make goes to the link they named.
  releasers[0]?.()
  await vi.waitFor(() => { expect(drawSheet().sheet.check).toBe('none') }, { timeout: 2000 })
  const answered = drawSheet()
  expect(answered.sheet.check).toBe('none')
  expect(drawnSheet()).not.toMatch(/id="share-mode-team"[^>]*disabled=""/)
  answered.actions.setMode('team')
  drawSheet().actions.setTeamAudience('named')
  drawSheet().actions.setReaderEmails('ben@acme.example')
  const chosen = drawSheet()
  expect(chosen.sheet).toMatchObject({ mode: 'team', teamAudience: 'named', readerEmails: 'ben@acme.example' })
  expect(offered(drawnSheet())).toContainEqual(['Make the link', false])
  chosen.actions.make()
  await settle()
  const bodies = putBodies()
  expect(bodies).toHaveLength(1)
  expect(bodies[0].audience).toBe('named')
  const made = drawSheet()
  expect(made.sheet.team).toMatchObject({ version: 1 })
  expect(made.sheet.link).toBeNull()
})
