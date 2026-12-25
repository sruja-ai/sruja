import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StorageLike } from '../io/storage.ts'
import { shareFetchIs } from '../io/share.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { openLinkedSystem } from '../state/openLinkedSystem.ts'
import { useTeamHead } from '../state/teamHead.ts'
import { useUi } from '../state/ui.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { panelTest } from '../testing/panelTest.ts'
import { AppFoot } from './AppFoot.tsx'
import { VersionBarFor } from './VersionBar.tsx'

vi.mock('./StatusBar.tsx', () => ({ StatusBar: () => <p>Line of status</p> }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))

const LINK = 'link000000000001'
const CHECKOUT = { id: LINK, title: 'Checkout', isNested: false }
const NOTICE = 'A newer version, 2, was published'
const panel = panelTest(() => renderToStaticMarkup(<AppFoot />))
const settled = async () => {
  panel.draw()
  await new Promise<void>((resolve) => setTimeout(resolve, 10))
  return panel.draw()
}
let team: ReturnType<typeof listedSystems>
let mine: string
let headAsks: number
let watchAsks: number

beforeEach(async () => {
  const entries = new Map<string, string>()
  const storage: StorageLike = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('window', new EventTarget())
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ overview: false, presenting: null, toasts: [] })
  useTeamHead.getState().clear()
  team = listedSystems()
  team.signIn(BEN)
  shareFetchIs((input, init) => {
    if (String(input).endsWith('/head')) headAsks++
    if (String(input).endsWith('/me/watching')) watchAsks++
    return team.service.request(input, init)
  })
  panel.reset()

  // A copy of version 1 is on this device, and version 2 is published after it.
  await useDiagrams.getState().create('Orders')
  mine = useDiagrams.getState().id
  await team.list(CHECKOUT)
  await openLinkedSystem(LINK, 'svc1')
  await useDiagrams.getState().open(mine)
  await team.publish(CHECKOUT)
  headAsks = 0
  watchAsks = 0
})
afterEach(() => {
  panel.dispose()
  useTeamHead.getState().clear()
  team.dispose()
  vi.unstubAllGlobals()
})

it('says on the Overview of an older copy that a newer version is published, and asks once for both pages', async () => {
  await openLinkedSystem(LINK, 'svc1')
  expect(useUi.getState().overview).toBe(true)
  const html = await settled()
  expect(html).toContain(NOTICE)
  expect(html).toContain('Open where it changed')
  expect(html).not.toContain('Line of status')

  useUi.setState({ overview: false })
  const drawing = await settled()
  expect(drawing).toContain('Line of status')
  expect(drawing.split(NOTICE)).toHaveLength(2)
  useUi.setState({ overview: true })
  expect(await settled()).toContain(NOTICE)
  expect(headAsks).toBe(1)
})

it('keeps the notice through a step into a block and back, and asks the service nothing again', async () => {
  await openLinkedSystem(LINK, 'svc1')
  useUi.setState({ overview: false })
  expect(await settled()).toContain(NOTICE)
  const copy = useDiagrams.getState().id
  // The bar under one key is not remounted, so it keeps what it asked about watching.
  const barKey = () => vi.mocked(jsxDEV).mock.calls.find(([tag]) => tag === VersionBarFor)?.[2]
  expect(barKey()).toBe(copy)

  expect(await useDiagrams.getState().zoomIn('b0')).toBe(true)
  expect(useDiagrams.getState().id).not.toBe(copy)
  expect(await settled()).toContain(NOTICE)
  expect(barKey()).toBe(copy)
  await useDiagrams.getState().open(copy)
  expect(await settled()).toContain(NOTICE)

  expect({ headAsks, watchAsks }).toEqual({ headAsks: 1, watchAsks: 1 })
})

it('shows nothing during a talk', async () => {
  await openLinkedSystem(LINK, 'svc1')
  await settled()
  useUi.setState({ presenting: { flowId: null } as never })
  expect(panel.draw()).toBe('')
})

it.each([
  ['signed out', () => team.signIn(null)],
  ['the link was stopped', () => team.stop(LINK)],
  ['the service does not answer', () => shareFetchIs(async () => Promise.reject(new TypeError('offline')))],
])('opens the copy and names no version when %s', async (_when, change) => {
  await change()
  await openLinkedSystem(LINK, 'svc1')
  expect(useDiagrams.getState()).toMatchObject({ name: 'Checkout' })
  expect(await settled()).not.toContain('newer version')
  expect(useUi.getState().toasts.filter((toast) => toast.tone === 'error')).toEqual([])
})
