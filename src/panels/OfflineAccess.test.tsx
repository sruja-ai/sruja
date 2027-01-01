import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { AccountPlan } from '../io/accountPlans.ts'
import { emptyModel } from '../model/defaults.ts'
import { OfflineAccess } from './OfflineAccess.tsx'

const api = vi.hoisted(() => ({
  cachedPlans: vi.fn(), cachedPlan: vi.fn(), keepPlan: vi.fn(), forgetCachedPlan: vi.fn(),
  prepareOffline: vi.fn(), current: vi.fn(), show: vi.fn(),
}))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  ...panelReactHooks(() => panel.slots()),
}))
vi.mock('../io/offlinePlans.ts', () => api)
vi.mock('../offline/register.ts', () => api)
vi.mock('../io/progressJournal.ts', () => ({ progressScope: (uid: string) => 'scope-' + uid }))
vi.mock('../io/firebaseAuth.ts', () => ({ firebaseAuth: () => api }))

const info = { id: 'design', name: 'Store', version: 'new', at: 1 }
const plan: AccountPlan = { info, bundle: {
  current: { name: 'Legacy', model: emptyModel() }, target: { name: 'New', model: emptyModel() }, history: [],
} }
let active: AccountPlan | undefined
let busy: boolean
const panel = panelTest(() => renderToStaticMarkup(<OfflineAccess uid="owner" plan={active} busy={busy} show={api.show} />))
async function settled() {
  await new Promise(resolve => setTimeout(resolve, 0))
  return panel.draw()
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('window', new EventTarget())
  api.cachedPlans.mockResolvedValue([])
  api.current.mockReturnValue({ uid: 'owner' })
  active = undefined
  busy = false
  panel.reset()
})
afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

it.each([true, false])('reports the actual background sync capability (%s) and removes only the device copy', async background => {
  active = plan
  api.prepareOffline.mockResolvedValue(background)
  panel.draw()
  await settled()
  api.cachedPlans.mockResolvedValue([info])
  expect(panel.click('Make available offline')).toContain('Preparing offline access')
  expect(panel.button('Make available offline').disabled).toBe(true)
  const saved = await settled()
  expect(api.keepPlan).toHaveBeenCalledWith('scope-owner', plan)
  expect(saved).toContain(background ? 'schedule background sync' : 'Reopen Sruja')
  expect(saved).not.toContain('Update offline copy')
  api.cachedPlans.mockResolvedValue([])
  panel.click('Remove offline copy')
  expect(await settled()).toContain('pending edits are unchanged')
  expect(api.forgetCachedPlan).toHaveBeenCalledWith('scope-owner', info.id)
})

it('avoids writing to the previous account after setup changes identity', async () => {
  active = plan
  api.cachedPlans.mockResolvedValue([{ ...info, version: 'old' }])
  panel.draw()
  await settled()
  panel.click('Update offline copy')
  api.current.mockReturnValue(null)
  expect(await settled()).toContain('Update offline copy')
  expect(api.keepPlan).not.toHaveBeenCalled()
})

it('opens an offline copy as a device revision and permits forgetting it from the shelf', async () => {
  api.cachedPlans.mockResolvedValue([info])
  api.cachedPlan.mockResolvedValue(plan)
  busy = true
  panel.draw()
  await settled()
  expect(panel.button(/^Store/).disabled).toBe(true)
  busy = false
  panel.draw()
  panel.click(/^Store/)
  await settled()
  expect(api.show).toHaveBeenCalledWith({ ...plan, fromDevice: true })
  panel.click('Remove offline copy of Store')
  await settled()
  expect(api.forgetCachedPlan).toHaveBeenCalledWith('scope-owner', info.id)
})

it('never opens missing or other-account copies', async () => {
  api.cachedPlans.mockResolvedValue([info])
  panel.draw()
  await settled()
  panel.click(/^Store/)
  expect(await settled()).toContain('Could not update offline access')
  api.cachedPlan.mockResolvedValue(plan)
  api.current.mockReturnValue({ uid: 'other' })
  panel.click(/^Store/)
  expect(await settled()).toContain('Could not update offline access')
  expect(api.show).not.toHaveBeenCalled()
})

it('ignores a stale read after refocus and reports a later storage failure', async () => {
  let finish!: (rows: typeof info[]) => void
  const slow = new Promise<typeof info[]>(resolve => { finish = resolve })
  api.cachedPlans.mockReturnValueOnce(slow)
  panel.draw()
  window.dispatchEvent(new Event('focus'))
  finish([info])
  expect(await settled()).not.toContain('Store')
  api.cachedPlans.mockRejectedValueOnce(new Error('blocked'))
  window.dispatchEvent(new Event('focus'))
  expect(await settled()).toContain('Cannot read offline copies')
})
