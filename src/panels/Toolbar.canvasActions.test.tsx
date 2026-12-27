import { PlayButton } from '../canvas/PlayButton.tsx'
import { ReactFlowProvider } from '@xyflow/react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { listWatching, shareServiceIs, type Reply, type Watching } from '../io/share.ts'
import { noteSignIn } from '../io/signInNote.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { Toolbar } from './Toolbar.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../io/share.ts', async (original) => ({
  ...await original<typeof import('../io/share.ts')>(),
  listWatching: vi.fn(),
}))

let phone = false
vi.mock('../state/layout.ts', async (original) => ({
  ...await original<typeof import('../state/layout.ts')>(),
  usePhoneWindow: () => phone,
}))

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial),
    useEffect: (effect: React.EffectCallback, deps?: React.DependencyList) =>
      active ? active.effect(effect, deps) : react.useEffect(effect, deps),
  }
})

let slots: ReturnType<typeof hookSlots>
const owner = { uid: 'owner', email: 'owner@example.com', hd: 'example.com' }
const signedIn = (current: () => SignedIn | null, idToken = async (): Promise<string | null> => null) => {
  firebaseAuthIs({
    available: true, current, idToken,
    signInWithGithub: async () => null,
    signInWithGoogle: async () => null,
    signOut: async () => {},
    whenChanged: () => () => {},
  })
}

beforeEach(async () => {
  slots = hookSlots()
  phone = false
  shareServiceIs(null)
  vi.mocked(listWatching).mockReset()
  signedIn(() => null)
  const entries = new Map<string, string>()
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  vi.stubGlobal('localStorage', storage)
  useDiagramStorage(storage)
  useDiagrams.setState({ ...createDiagramsState(), id: 'orders', name: 'Orders' }, true)
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('api', 'service')]))
  useUi.setState({
    overview: false, viewOnly: false, presenting: null, panelOpen: false, library: false, morePage: null,
    sharing: false, publishing: false, unseenWatched: 0,
  })
})

afterEach(() => {
  slots.dispose()
  vi.unstubAllGlobals()
})

function draw() {
  vi.mocked(jsxDEV).mockClear()
  function Bar() {
    slots.reset()
    active = slots
    try { return Toolbar() }
    finally { active = undefined }
  }
  const html = renderToStaticMarkup(<ReactFlowProvider><Bar /></ReactFlowProvider>)
  slots.commit()
  return html
}

function click(label: string) {
  const button = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { 'aria-label'?: string })['aria-label'] === label)
  if (!button) throw new Error(`Missing toolbar button "${label}"`)
  const { onClick } = button[1] as { onClick: (event: { detail: number }) => void }
  onClick({ detail: 1 })
}

/** A button that is named in words on the page rather than by an aria-label, such as the overview's one. */
function clickClass(className: string) {
  const button = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className?.includes(className))
  if (!button) throw new Error(`Missing toolbar button ".${className}"`)
  const { onClick } = button[1] as { onClick: () => void }
  onClick()
}

it('returns from the phone overview with the bar as it was, and keeps the Review controls', () => {
  phone = true
  draw()
  expect(draw()).toContain('aria-label="Undo"')
  // The looking-or-drawing switch is a named row of More now; the row sets the same state.
  useUi.getState().toggleViewOnly()
  expect(draw()).not.toContain('aria-label="Undo"')
  clickClass('topbar__overview')
  expect(draw()).not.toContain('aria-label="Review panel"')
  clickClass('topbar__overview')
  draw()
  click('Review panel')
  expect(draw()).toMatch(/aria-label="Review panel" aria-pressed="true"/)
  click('Library — Orders')
  expect(useUi.getState().library).toBe(true)
})

it('undoes and redoes a block rename from the bar', async () => {
  useDiagram.getState().updateBlock('api', { name: 'Orders API' })
  const blockName = () => useDiagram.getState().model.nodes.find((block) => block.id === 'api')?.name
  expect(blockName()).toBe('Orders API')
  draw()
  click('Undo')
  await vi.waitFor(() => expect(blockName()).toBe('api'))
  draw()
  click('Redo')
  await vi.waitFor(() => expect(blockName()).toBe('Orders API'))
})

it('can start a presentation after returning from the desktop overview', () => {
  const current = useDiagram.getState().model
  useDiagram.setState({ model: {
    ...current,
    flows: [{ id: 'checkout', name: 'Checkout', steps: [{ id: 'start', type: 'process', caption: 'Accept the order.', nodes: ['api'] }] }],
  } })
  draw()
  const switchTo = (label: string) => {
    const button = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { children?: unknown }).children === label)
    if (!button) throw new Error(`Missing view switch "${label}"`)
    const { onClick } = button[1] as { onClick: () => void }
    onClick()
  }
  switchTo('Overview')
  expect(draw()).not.toContain('aria-label="Present a scenario"')
  switchTo('Diagram')
  expect(draw()).not.toContain('Present a scenario')
  expect(renderToStaticMarkup(<PlayButton />)).toContain('Checkout')
  clickClass('canvas-play')
  expect(useUi.getState().presenting).toMatchObject({ flowId: 'checkout', index: 0 })
})

it('offers Share until the signed-in owner has published from this diagram', () => {
  signedIn(() => owner)
  shareServiceIs('https://example.com')
  draw()
  click('Share')
  expect(useUi.getState().sharing).toBe(true)
  draw()

  const share = 'abcdefghijklmnop'
  setOrigin('orders', { share, version: 1 })
  setTeamLinkRecord(share, {
    version: 1, note: '', summary: '', diagramJson: '{}', title: 'Orders',
    publishedAt: '2026-12-20T00:00:00Z', days: 90, publisherUid: owner.uid,
  })
  useUi.getState().setSharing(false)
  draw()
  click('Publish')
  expect(useUi.getState().publishing).toBe(true)
})

const news: Watching = {
  id: 'abcdefghijklmnop', title: 'Orders', latestVersion: 2, lastSeenVersion: 1,
  summary: '', publishedAt: '2026-12-20T00:00:00Z',
}

it('recovers the watched-link count after missing credentials and a refused request', async () => {
  const token = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValue('token')
  signedIn(() => owner, token)
  shareServiceIs('https://example.com')
  vi.mocked(listWatching).mockResolvedValueOnce({ ok: false, reason: 'no-answer' })
    .mockResolvedValueOnce({ ok: true, value: [news] })
  draw()
  await Promise.resolve()
  expect(listWatching).not.toHaveBeenCalled()

  click('Sruja — Library')
  draw()
  await vi.waitFor(() => expect(listWatching).toHaveBeenCalledOnce())
  expect(draw()).not.toContain('link with news')

  useUi.getState().setLibrary(false)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Sruja — Library — 1 watched link with news'))
})

/** A named row of the More sheet: its label is words on the page, not an aria-label. */
function rowLabel(text: string) {
  return vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'span' && (props as { className?: string }).className === 'menu__label' && (props as { children?: unknown }).children === text)
}

it('keys the sections of the open More sheet on a phone so that no two of them share one', () => {
  phone = true
  useUi.setState({ morePage: 'main' })
  draw()
  const keys = vi.mocked(jsxDEV).mock.calls
    .filter(([tag]) => tag === 'section')
    .map((call) => (call[2] ?? (call[1] as { key?: string }).key) as string)
  expect(keys.length).toBeGreaterThan(0)
  // The phone's own section must be among them: were it dropped the sheet would lose the mode row with it.
  expect(keys).toContain('phone')
  // Two untitled sections used to share the key "actions", and React then kept a section the sheet no longer offered.
  expect(new Set(keys).size).toBe(keys.length)
})

it('offers Share from the More sheet on a phone, and Publish to the owner of the team link', () => {
  phone = true
  shareServiceIs('https://example.com')
  useUi.setState({ morePage: 'main' })
  draw()
  expect(rowLabel('Share')).toBeDefined()

  const share = 'abcdefghijklmnop'
  signedIn(() => owner)
  setOrigin('orders', { share, version: 1 })
  setTeamLinkRecord(share, {
    version: 1, note: '', summary: '', diagramJson: '{}', title: 'Orders',
    publishedAt: '2026-12-20T00:00:00Z', days: 90, publisherUid: owner.uid,
  })
  draw()
  expect(rowLabel('Publish')).toBeDefined()
  // The offer decides the row: Publish stands alone, where Share was.
  expect(rowLabel('Share')).toBeUndefined()
})

it('keeps the latest watched-link count when an older request finishes late', async () => {
  signedIn(() => owner, async () => 'token')
  shareServiceIs('https://example.com')
  let resolveOlder!: (reply: Reply<Watching[]>) => void
  const older = new Promise<Reply<Watching[]>>((resolve) => { resolveOlder = resolve })
  vi.mocked(listWatching).mockReturnValueOnce(older).mockResolvedValueOnce({ ok: true, value: [] })
  useUi.getState().setUnseenWatched(1)
  draw()
  await vi.waitFor(() => expect(listWatching).toHaveBeenCalledOnce())
  click('Sruja — Library — 1 watched link with news')
  draw()
  await vi.waitFor(() => expect(draw()).not.toContain('link with news'))
  resolveOlder({ ok: true, value: [news] })
  await older
  expect(draw()).not.toContain('link with news')
})

/** A sign-in that starts with nobody, as after a reload, and tells the bar when the account is known or changes. */
function signInLater() {
  let who: SignedIn | null = null
  const listeners = new Set<(who: SignedIn | null) => void>()
  firebaseAuthIs({
    available: true, current: () => who, idToken: async () => who?.uid ?? null,
    signInWithGithub: async () => null,
    signInWithGoogle: async () => null,
    signOut: async () => {},
    whenChanged: (heard) => {
      listeners.add(heard)
      heard(who)
      return () => listeners.delete(heard)
    },
  })
  return (next: SignedIn | null) => {
    who = next
    for (const heard of listeners) heard(next)
  }
}

it.each([['desktop', false], ['phone', true]])('says there is news on a %s once a saved sign-in comes back after a reload', async (_name, isPhone) => {
  phone = isPhone
  const accountIs = signInLater()
  noteSignIn(true)
  shareServiceIs('https://example.com')
  vi.mocked(listWatching).mockResolvedValue({ ok: true, value: [news] })
  draw()
  draw()
  expect(listWatching).not.toHaveBeenCalled()

  accountIs(owner)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('1 watched link with news'))
  expect(listWatching).toHaveBeenCalledExactlyOnceWith('owner')
})

it('takes the news away with the account it was for, on signing out and on a change of account', async () => {
  const accountIs = signInLater()
  shareServiceIs('https://example.com')
  vi.mocked(listWatching).mockResolvedValueOnce({ ok: true, value: [news] }).mockResolvedValueOnce({ ok: true, value: [news] })
    .mockResolvedValue({ ok: false, reason: 'no-answer' })
  accountIs(owner)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('link with news'))
  accountIs(null)
  draw()
  expect(draw()).not.toContain('link with news')

  accountIs(owner)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('link with news'))
  accountIs({ ...owner, uid: 'other' })
  draw()
  await vi.waitFor(() => expect(listWatching).toHaveBeenLastCalledWith('other'))
  expect(draw()).not.toContain('link with news')
})
