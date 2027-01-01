import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { useContext, type ComponentProps, type ContextType } from 'react'
import { emptyModel } from '../model/defaults.ts'
import { InvalidAccountPlan, type AccountPlan } from '../io/accountPlans.ts'
import type { ProgressSync } from '../io/progressSync.ts'
import { PlanSync } from './planSync.ts'
import { AccountPlans } from './AccountPlans.tsx'
import type { PlanDrawings } from './PlanDrawings.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  ...panelReactHooks(() => panel.slots()),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}))

const api = vi.hoisted(() => ({
  listPlans: vi.fn(), openPlan: vi.fn(), removePlan: vi.fn(), syncPlan: vi.fn(), updatePlan: vi.fn(),
  restore: vi.fn(), sharingOn: vi.fn(), restoreRevision: vi.fn(), saveDesign: vi.fn(),
  auth: vi.fn(), who: vi.fn(), queue: vi.fn(), start: vi.fn(), stop: vi.fn(),
}))
vi.mock('../io/accountPlans.ts', () => ({ ...api, InvalidAccountPlan: class extends Error {} }))
vi.mock('../io/shareRequest.ts', () => ({ sharingOn: api.sharingOn }))
vi.mock('../io/firebaseAuth.ts', () => ({ firebaseAuth: api.auth }))
vi.mock('../state/account.ts', () => ({ useAccount: () => ({}), signedInAs: api.who }))
vi.mock('../io/progressSync.ts', () => ({ ProgressSync: { restore: api.restore } }))
vi.mock('../io/saveDesign.ts', () => api)
vi.mock('../io/progressJournal.ts', () => ({ progressScope: (id: string) => id }))
vi.mock('../io/designSync.ts', () => ({
  holdDesign: () => () => {}, designConflict: vi.fn(), drainedDesign: vi.fn(), onDesignSaved: vi.fn(),
}))
vi.mock('./useDesignQueue.ts', () => ({ useDesignQueue: api.queue }))
vi.mock('./OfflineAccess.tsx', () => ({ OfflineAccess: () => null }))
vi.mock('./OfflineEdits.tsx', () => ({ OfflineEdits: () => null }))
vi.mock('./DesignQueue.tsx', () => ({ PendingDesign: () => 'Queued drawing' }))
vi.mock('./SignInButtons.tsx', () => ({ SignInButtons: () => 'Sign in' }))
vi.mock('./PlanDrawings.tsx', () => ({
  PlanDrawings: (props: ComponentProps<typeof PlanDrawings>) => { drawings = props; return 'Drawing editor' },
}))
vi.mock('./ComparisonResult.tsx', () => ({ ComparisonResult: () => <ReadSync /> }))

const info = { id: 'plan', version: 'v1', at: 1, name: 'Order plan' }
const plan: AccountPlan = {
  info, bundle: {
    current: { name: 'Now', model: emptyModel() }, target: { name: 'Later', model: emptyModel() },
    history: [{ id: 'first', current: 'c', target: 't', at: 1, items: [] }],
  },
}
let progress: ReturnType<ProgressSync['read']>
let drawings: ComponentProps<typeof PlanDrawings>
const read = vi.fn<(value: ContextType<typeof PlanSync>) => void>()
const sync = () => read.mock.lastCall![0]!
function ReadSync() {
  read(useContext(PlanSync))
  return null
}
const guard = { current: null as (() => boolean) | null }
const panel = panelTest(() => renderToStaticMarkup(<AccountPlans guardRef={guard}><ReadSync />Local editor</AccountPlans>))
const settled = async () => {
  await new Promise(resolve => setTimeout(resolve, 0))
  return panel.draw()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { confirm: vi.fn(() => false) }))
  api.sharingOn.mockReturnValue(true)
  api.auth.mockReturnValue({ available: true })
  api.who.mockReturnValue({ uid: 'owner', email: 'owner@example.org' })
  api.queue.mockReturnValue({ edits: [] })
  api.listPlans.mockResolvedValue([info])
  api.openPlan.mockResolvedValue(plan)
  api.start.mockReturnValue(api.stop)
  progress = { plan }
  api.restore.mockResolvedValue({ read: () => progress, start: api.start })
  panel.reset()
})
afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

async function list() {
  panel.draw()
  expect(panel.click('Open account plans')).toContain('Connecting')
  expect(await settled()).toContain(info.name)
}
async function open() {
  await list()
  panel.click(/^Order plan/)
  expect(await settled()).toContain('Current · Now')
  expect(api.restore).toHaveBeenCalledWith('owner', plan)
}

it('keeps the local editor available with sharing off, auth unavailable or signed out', () => {
  api.sharingOn.mockReturnValueOnce(false)
  expect(panel.draw()).toBe('Local editor')
  api.auth.mockReturnValueOnce({ available: false })
  expect(panel.draw()).toBe('Local editor')
  api.who.mockReturnValue(null)
  expect(panel.draw()).toContain('Sign in to open account plans')
  expect(api.listPlans).not.toHaveBeenCalled()
})

it('separates a network error from a corrupt plan and only deletes after confirmation', async () => {
  await list()
  api.openPlan.mockRejectedValueOnce(new Error('Offline'))
  panel.click(/^Order plan/)
  const offlineView = await settled()
  expect(offlineView).toContain('Offline')
  expect(offlineView).not.toContain('Delete unopened plan')
  api.openPlan.mockRejectedValueOnce(new InvalidAccountPlan('Unreadable'))
  panel.click(/^Order plan/)
  await settled()
  panel.click('Delete unopened plan')
  expect(panel.click('Cancel')).toContain('Delete unopened plan')
  expect(api.removePlan).not.toHaveBeenCalled()
  panel.click('Delete unopened plan')
  panel.click('Remove account plan')
  expect(await settled()).toContain('No account plans yet')
  expect(api.removePlan).toHaveBeenCalledWith('owner', info)
  expect(panel.click('Hide account plans')).not.toContain('No account plans yet')
})

it('ignores late replies from an earlier account even when the new account is signed in', async () => {
  panel.draw()
  panel.click('Open account plans')
  api.who.mockReturnValue({ uid: 'next' })
  panel.draw()
  const page = await settled()
  expect(page).not.toContain(info.name)
  expect(page).toContain('your account')
})

it('creates and updates only the requested destination, then removes the active account plan', async () => {
  panel.draw()
  api.syncPlan.mockResolvedValue(plan)
  sync().upload(plan.bundle)
  await settled()
  expect(api.syncPlan).toHaveBeenCalledWith('owner', plan.bundle)
  expect(panel.click('Back to local plans')).toContain('Local editor')
  expect(api.stop).toHaveBeenCalled()
  api.updatePlan.mockResolvedValue(plan)
  sync().upload(plan.bundle, info)
  await settled()
  expect(api.updatePlan).toHaveBeenCalledWith('owner', plan.bundle, info)
  await sync().remove()
  expect(api.removePlan).toHaveBeenCalledWith('owner', info)
  expect(panel.draw()).toContain('Local editor')
})

it('guards unsaved, saving and durable work separately and does not delete a draft', async () => {
  await open()
  progress = { plan, saving: true }
  expect(guard.current?.()).toBe(false)
  progress = { plan, draft: [] }
  expect(panel.click('Back to local plans')).toContain('Current · Now')
  expect(await sync().remove()).toBe(false)
  expect(api.removePlan).not.toHaveBeenCalled()
  progress.storageError = true
  expect(guard.current?.()).toBe(false)
  expect(window.confirm).toHaveBeenCalled()
  progress.durable = true
  expect(panel.click('Back to local plans')).toContain('Local editor')
  expect(guard.current).toBeNull()
})

it('rejects a stale preview, and reports a successful restore only on the matching revision', async () => {
  await open()
  const stale = sync().restoreRevision!
  progress = { plan: { ...plan, fromDevice: true } }
  await expect(stale('first')).rejects.toThrow('Preview')
  expect(api.restoreRevision).not.toHaveBeenCalled()
  expect(panel.draw()).toContain('Offline copy')
  api.restoreRevision.mockResolvedValue(plan)
  await sync().restoreRevision!('first')
  panel.draw()
  expect(sync().restored).toBe('account')
  api.queue.mockReturnValue({ edits: [{ id: info.id, token: 'saved', bundle: plan.bundle, restoreId: 'first' }] })
  expect(panel.draw()).toContain('Queued drawing')
  expect(sync().restored).toBe('device')
  expect(sync().restoreRevision).toBeUndefined()
})

it('holds the original revision while editing, and blocks closing with unsaved work', async () => {
  await open()
  const details = vi.mocked(jsxDEV).mock.calls.find(([tag]) => tag === 'details')![1] as {
    onToggle(event: { currentTarget: { open: boolean } }): void
  }
  details.onToggle({ currentTarget: { open: true } })
  expect(panel.draw()).toContain('Drawing editor')
  await expect(drawings.edit!('current', plan.bundle.current.model)).rejects.toThrow('Reopen')
  drawings.onEditing!(true)
  panel.draw()
  expect(guard.current?.()).toBe(false)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  await drawings.edit!('target', plan.bundle.target.model)
  expect(api.saveDesign).toHaveBeenCalledWith('owner', plan, undefined, 'target', plan.bundle.target.model)
  drawings.onEditing!(false)
  panel.draw()
  expect(guard.current?.()).toBe(true)
})
