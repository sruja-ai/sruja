import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { requestBackgroundSync } from '../offline/register.ts'
import { listPlans, openPlan, syncPlan, StaleAccountPlan, type AccountPlan } from './accountPlans.ts'
import { onDesignSaved } from './designSync.ts'
import { forgetCachedPlan } from './offlinePlans.ts'
import { readProgress, writeProgress, type OfflineProgress } from './offlineProgress.ts'
import { openProgress, progressScope, queueKey } from './progressJournal.ts'
import { ProgressSync } from './progressSync.ts'

vi.mock('./accountPlans.ts', async original => ({
  ...await original<typeof import('./accountPlans.ts')>(),
  listPlans: vi.fn(), openPlan: vi.fn(), syncPlan: vi.fn(),
}))
vi.mock('./offlineProgress.ts', () => ({ readProgress: vi.fn(), writeProgress: vi.fn() }))
vi.mock('./offlinePlans.ts', () => ({ forgetCachedPlan: vi.fn() }))
vi.mock('./designSync.ts', () => ({ onDesignSaved: vi.fn() }))
vi.mock('../offline/register.ts', () => ({ requestBackgroundSync: vi.fn() }))

const uid = 'owner'
const scope = progressScope(uid)
const item = (status: string) => ({ key: 'worker', item: 'Worker', status })
const base = { id: 'initial', at: 1, current: 'a', target: 'b', items: [item('Planned')] }
const record: OfflineProgress = {
  id: 'plan', version: 'initial', base, token: 'previous', at: 2, items: [item('Built')], attempted: 'attempt',
}

function plan(version = 'initial', status = 'Planned'): AccountPlan {
  const drawing = { name: 'Example', model: emptyModel() }
  const history = version === 'initial' ? [base] : [{ ...base, id: version, items: [item(status)] }, base]
  return { info: { id: 'plan', version, at: 1, name: 'Plan' }, bundle: { current: drawing, target: drawing, history } }
}
const drain = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  vi.mocked(writeProgress).mockResolvedValue(true)
  vi.mocked(forgetCachedPlan).mockResolvedValue(undefined)
  vi.mocked(onDesignSaved).mockReturnValue(vi.fn())
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('durable progress edits', () => {
  it('keeps an unreadable queue untouched, including after a retry or edit', async () => {
    vi.mocked(readProgress).mockRejectedValueOnce(new Error('corrupt'))
    const session = await ProgressSync.restore(uid, plan())
    session.edit('worker', 'Built')
    await session.refresh()
    expect(session.read()).toMatchObject({ storageError: true, invalid: true })
    expect(writeProgress).not.toHaveBeenCalled()
    expect(listPlans).not.toHaveBeenCalled()
  })

  it('writes rapid edits against the last successful token and checkpoints undo before clearing', async () => {
    const session = await ProgressSync.restore(uid, plan())
    session.edit('worker', 'Built')
    session.edit('worker', 'In progress')
    session.edit('worker', 'Planned')
    await drain()
    const writes = vi.mocked(writeProgress).mock.calls
    expect(writes.map(call => call[3]?.items[0]?.status)).toEqual(['Built', 'In progress', 'Planned', undefined])
    expect(writes[0]![2]).toBeUndefined()
    for (let i = 1; i < writes.length; i++) expect(writes[i]![2]).toBe(writes[i - 1]![3]!.token)
    expect(writes[3]![3]).toBeNull()
    expect(session.read()).toEqual({ plan: plan() })
    expect(syncPlan).not.toHaveBeenCalled()
  })

  it('allows retrying an interrupted reversal without writing it as new progress', async () => {
    const session = await ProgressSync.restore(uid, plan(), record)
    vi.mocked(writeProgress).mockRejectedValueOnce(new Error('storage full'))
    session.edit('worker', 'Planned')
    await drain()
    expect(session.read()).toMatchObject({ storageError: true, error: 'Could not store the reversal.' })
    await session.save()
    expect(session.read()).toEqual({ plan: plan() })
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeProgress).toHaveBeenNthCalledWith(2, scope, 'plan', record.token, expect.any(Object))
  })

  it('discards only the acknowledged token, reporting any newer local checkpoint', async () => {
    vi.mocked(writeProgress).mockResolvedValue(false)
    const session = await ProgressSync.restore(uid, plan('attempt', 'Built'), record)
    expect(writeProgress).toHaveBeenCalledWith(scope, 'plan', record.token, null)
    expect(session.read().storageError).toBe(true)
    expect(session.read().draft).toBeUndefined()
  })

  it('does not replay a reverted record after a reload', async () => {
    vi.mocked(readProgress).mockResolvedValue({ ...record, items: base.items })
    const session = await ProgressSync.restore(uid, plan())
    expect(session.read()).toEqual({ plan: plan() })
    expect(writeProgress).toHaveBeenCalledWith(scope, 'plan', record.token, null)
  })

  it('warns before unloading an unsaved edit when the device cannot queue it', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    vi.mocked(writeProgress).mockResolvedValue(false)
    const session = await ProgressSync.restore(uid, plan())
    const stop = session.start()
    session.edit('worker', 'Built')
    await session.save()
    expect(session.read()).toMatchObject({ offline: true, durable: false, storageError: true })
    expect(session.read().error).toContain('Copy your edits')
    const event = new Event('beforeunload', { cancelable: true })
    Object.defineProperty(event, 'returnValue', { writable: true, value: false })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(event.returnValue).toBe(true)
    stop()
  })

  it('keeps the durable offline draft editable and requests sync on exit', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const session = await ProgressSync.restore(uid, plan())
    const stop = session.start()
    session.edit('worker', 'Built')
    await session.save()
    expect(session.read()).toMatchObject({ durable: true, offline: true })
    expect(session.read().error).toContain('Saved on this device')
    session.edit('worker', 'In progress')
    await session.save()
    expect(session.read().draft).toEqual([item('In progress')])
    vi.mocked(requestBackgroundSync).mockClear()
    window.dispatchEvent(new Event('pagehide'))
    expect(requestBackgroundSync).toHaveBeenCalledOnce()
    stop()
    expect(requestBackgroundSync).toHaveBeenCalledTimes(2)
    expect(syncPlan).not.toHaveBeenCalled()
  })

  it('restores and automatically uploads using the original attempt id', async () => {
    const saved = plan('attempt', 'Built')
    vi.mocked(syncPlan).mockResolvedValue(saved)
    const session = await ProgressSync.restore(uid, plan(), record)
    const stop = session.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(vi.mocked(syncPlan).mock.calls[0]![1].history[0]?.id).toBe('attempt')
    expect(session.read()).toEqual({ plan: saved })
    expect(vi.mocked(writeProgress).mock.calls.at(-1)![3]).toBeNull()
    stop()
  })

  it('stops a conditional upload if the journal cannot checkpoint the attempt', async () => {
    vi.mocked(writeProgress).mockResolvedValue(false)
    const session = await ProgressSync.restore(uid, plan(), record)
    await session.save()
    expect(syncPlan).not.toHaveBeenCalled()
    expect(session.read()).toMatchObject({ storageError: true, draft: record.items })
  })
})

describe('refresh and conflict decisions', () => {
  it('does not overwrite a local edit when account progress changed independently', async () => {
    const remote = plan('next', 'In progress')
    const session = await ProgressSync.restore(uid, plan(), record)
    vi.mocked(syncPlan).mockRejectedValueOnce(new StaleAccountPlan()).mockResolvedValue(plan('resolved', 'Built'))
    vi.mocked(openPlan).mockResolvedValue(remote)
    await session.save()
    expect(session.read().pending?.merge?.conflicts[0]?.key).toBe('worker')
    session.resolve(new Map())
    expect(session.read().pending).toBeDefined()
    session.resolve(new Map([['worker', 'Built']]))
    await drain()
    expect(vi.mocked(syncPlan).mock.calls[1]![2]).toEqual(remote.info)
    expect(session.read().plan.info.version).toBe('resolved')
    session.resolve(new Map())
    expect(syncPlan).toHaveBeenCalledTimes(2)
  })

  it('never uploads a cached drawing or assumes a new revision can inherit older progress', async () => {
    const cached = { ...plan(), fromDevice: true } as const
    const remote = plan('replacement')
    remote.bundle.history[0]!.target = 'new drawing'
    const session = await ProgressSync.restore(uid, cached, record)
    vi.mocked(openPlan).mockResolvedValue(remote)
    await session.save()
    expect(session.read().pending).toEqual({ remote, merge: null })
    session.resolve(new Map())
    await drain()
    expect(syncPlan).not.toHaveBeenCalled()
    expect(session.read()).toEqual({ plan: remote })
  })

  it('rebases onto fresh account drawings and pauses if a second writer wins the retry', async () => {
    const remote = plan('next')
    const session = await ProgressSync.restore(uid, { ...plan(), fromDevice: true }, record)
    vi.mocked(openPlan).mockResolvedValue(remote)
    vi.mocked(syncPlan).mockRejectedValue(new StaleAccountPlan())
    await session.save()
    expect(syncPlan).toHaveBeenCalledOnce()
    expect(vi.mocked(syncPlan).mock.calls[0]![2]).toEqual(remote.info)
    expect(session.read()).toMatchObject({ durable: true, saving: false, draft: record.items })
    expect(session.read().error).toContain('retry automatically')
  })

  it('deduplicates refreshes, handles focus and forgets a removed cached plan', async () => {
    const local = plan()
    const session = await ProgressSync.restore(uid, { ...local, fromDevice: true })
    vi.mocked(listPlans).mockResolvedValue([local.info])
    vi.mocked(openPlan).mockResolvedValue(local)
    const changed = vi.fn()
    const off = session.subscribe(changed)
    const stop = session.start()
    expect(openProgress.has(queueKey(scope, local.info.id))).toBe(true)
    await session.refresh()
    await drain()
    expect(openPlan).toHaveBeenCalledOnce()
    expect(changed).toHaveBeenCalledOnce()
    off()
    vi.mocked(listPlans).mockRejectedValueOnce(new Error('network'))
    window.dispatchEvent(new Event('focus'))
    await drain()
    expect(session.read().error).toContain('retry')
    document.dispatchEvent(new Event('visibilitychange'))
    await drain()
    expect(session.read()).toEqual({ plan: local })
    expect(openPlan).toHaveBeenCalledOnce()
    vi.mocked(listPlans).mockResolvedValue([])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(forgetCachedPlan).toHaveBeenCalledWith(scope, local.info.id)
    expect(changed).toHaveBeenCalledOnce()
    stop()
    expect(openProgress.has(queueKey(scope, local.info.id))).toBe(false)
  })

  it('accepts a design acknowledgement only for the open account and a clean draft', async () => {
    const session = await ProgressSync.restore(uid, plan())
    const stop = session.start()
    const receive = vi.mocked(onDesignSaved).mock.calls[0]![0]
    const next = plan('peer')
    receive('unrelated', next, 'token')
    receive(scope, { ...next, info: { ...next.info, id: 'other' } }, 'token')
    expect(session.read().plan.info.version).toBe('initial')
    receive(scope, next, 'token')
    expect(session.read().plan).toBe(next)
    session.edit('worker', 'Built')
    receive(scope, plan('later'), 'token')
    expect(session.read().plan).toBe(next)
    stop()
    await drain()
  })
})

it('leaves a hidden clean session idle until it becomes visible', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: true }))
  const session = await ProgressSync.restore(uid, plan())
  const stop = session.start()
  window.dispatchEvent(new Event('online'))
  window.dispatchEvent(new Event('focus'))
  window.dispatchEvent(new Event('pagehide'))
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(false)
  expect(requestBackgroundSync).not.toHaveBeenCalled()
  expect(listPlans).not.toHaveBeenCalled()
  stop()
})

it('keeps a checkpoint for another session if the editor closes during a save', async () => {
  const session = await ProgressSync.restore(uid, plan(), record)
  const stop = session.start()
  const saving = session.save()
  stop()
  await saving
  expect(writeProgress).toHaveBeenCalledOnce()
  expect(syncPlan).not.toHaveBeenCalled()
})

it('ignores a failed refresh after an edit starts', async () => {
  vi.mocked(listPlans).mockRejectedValueOnce(new Error('lost connection'))
  const session = await ProgressSync.restore(uid, plan())
  const reading = session.refresh()
  session.edit('worker', 'Built')
  await reading
  await drain()
  expect(session.read().error).toBeUndefined()
  expect(session.read().durable).toBe(true)
})
