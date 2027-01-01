import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { ProgressSync } from './progressSync.ts'
import { listPlans, openPlan, syncPlan, InvalidAccountPlan, StaleAccountPlan, type AccountPlan } from './accountPlans.ts'

vi.mock('./accountPlans.ts', async original => ({
  ...await original<typeof import('./accountPlans.ts')>(),
  listPlans: vi.fn(), openPlan: vi.fn(), syncPlan: vi.fn(),
}))

function plan(version: string, status = ''): AccountPlan {
  const drawing = { name: 'Drawing', model: emptyModel() }
  return {
    info: { id: 'id', version, name: 'Plan', at: 1 },
    bundle: { current: drawing, target: drawing, history: [{
      id: version, current: 'current', target: 'target', at: 1,
      items: [{ key: 'queue', item: 'Queue', status }],
    }] },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('automatic progress sync', () => {
  it('sends an open draft on reconnect even when the editor is hidden', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: true }))
    vi.stubGlobal('navigator', { onLine: true })
    vi.mocked(syncPlan).mockResolvedValue(plan('two', 'Built'))
    const engine = new ProgressSync('user', plan('one'))
    const stop = engine.start()
    engine.edit('queue', 'Built')
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)
    expect(syncPlan).toHaveBeenCalledTimes(1)
    stop()
  })

  it('coalesces rapid edits and cancels a reverted selection', async () => {
    vi.useFakeTimers()
    const saved = plan('two', 'Planned')
    vi.mocked(syncPlan).mockResolvedValue(saved)
    const engine = new ProgressSync('user', plan('one'))
    engine.edit('queue', 'Built')
    engine.edit('queue', '')
    await vi.advanceTimersByTimeAsync(2000)
    expect(syncPlan).not.toHaveBeenCalled()
    engine.edit('queue', 'Built')
    engine.edit('queue', 'Planned')
    await vi.advanceTimersByTimeAsync(999)
    expect(syncPlan).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(syncPlan).toHaveBeenCalledTimes(1)
    expect(vi.mocked(syncPlan).mock.calls[0]![1].history[0]!.items[0]!.status).toBe('Planned')
    expect(engine.read()).toEqual({ plan: saved })
  })

  it('ignores a refresh that arrives after typing', async () => {
    let finish!: (plan: AccountPlan) => void
    const later = new Promise<AccountPlan>(resolve => { finish = resolve })
    const remote = plan('two', 'Built')
    vi.mocked(listPlans).mockResolvedValue([remote.info])
    vi.mocked(openPlan).mockReturnValue(later)
    const engine = new ProgressSync('user', plan('one'))
    const reading = engine.refresh()
    await Promise.resolve()
    expect(openPlan).toHaveBeenCalled()
    engine.edit('queue', 'Planned')
    finish(remote)
    await reading
    expect(engine.read().draft?.[0]?.status).toBe('Planned')
    expect(engine.read().plan.info.version).toBe('one')
    engine.edit('queue', '')
  })

  it('reconciles a lost write response without duplicating progress', async () => {
    const engine = new ProgressSync('user', plan('one'))
    const saved = plan('two', 'Built')
    saved.bundle.history.push(plan('one').bundle.history[0]!)
    vi.mocked(syncPlan).mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new StaleAccountPlan())
    vi.mocked(openPlan).mockResolvedValue(saved)
    engine.edit('queue', 'Built')
    await engine.save()
    expect(engine.read().error).toBeTruthy()
    engine.edit('queue', '')
    expect(engine.read().draft?.[0]?.status).toBe('Built')
    await engine.refresh()
    expect(syncPlan).toHaveBeenCalledTimes(2)
    expect(engine.read()).toEqual({ plan: saved })
  })

  it('does not replay an acknowledged edit over a later reversal on another device', async () => {
    const engine = new ProgressSync('user', plan('one'))
    vi.mocked(syncPlan).mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new StaleAccountPlan())
    engine.edit('queue', 'Built')
    await engine.save()
    const remote = plan('three')
    remote.bundle.history.push(vi.mocked(syncPlan).mock.calls[0]![1].history[0]!)
    vi.mocked(openPlan).mockResolvedValue(remote)
    await engine.refresh()
    expect(syncPlan).toHaveBeenCalledTimes(2)
    expect(engine.read()).toEqual({ plan: remote })
  })

  it('stops retrying invalid or oversized progress and keeps edits for copying', async () => {
    const engine = new ProgressSync('user', plan('one'))
    vi.mocked(syncPlan).mockRejectedValueOnce(new InvalidAccountPlan('700 KB limit'))
    engine.edit('queue', 'Built')
    await engine.save()
    await engine.refresh()
    expect(syncPlan).toHaveBeenCalledTimes(1)
    expect(engine.read().error).toContain('700 KB')
    expect(engine.read().draft?.[0]?.status).toBe('Built')
  })

  it('stops after a remote removal and never recreates the plan', async () => {
    const engine = new ProgressSync('user', plan('one'))
    vi.mocked(listPlans).mockResolvedValue([])
    await engine.refresh()
    expect(engine.read().removed).toBe(true)
    engine.edit('queue', 'Planned')
    await engine.refresh()
    expect(listPlans).toHaveBeenCalledTimes(1)
    expect(syncPlan).not.toHaveBeenCalled()
  })
})

describe('recovering offline progress against the current account copy', () => {
  const base = plan('one', 'Planned').bundle.history[0]!
  const stored = {
    id: 'id', token: crypto.randomUUID(), at: 1, version: 'one', base,
    items: [{ key: 'queue', item: 'Offline label', status: 'Built' }],
  }

  it('keeps a queued status separate from a restored copy of the same drawings', async () => {
    const remote = plan('restored', 'Planned')
    remote.bundle.history.push({ ...base, id: 'middle', target: 'other' }, base)
    const sync = await ProgressSync.restore('owner', remote, stored)
    await sync.save()
    expect(sync.read().earlier).toEqual(stored.items)
    expect(syncPlan).not.toHaveBeenCalled()
  })

  it('leaves competing edits for the owner to resolve after reload', async () => {
    const remote = plan('two', 'In progress')
    remote.bundle.history.push(base)
    const sync = await ProgressSync.restore('owner', remote, stored)
    await sync.save()
    expect(sync.read().pending?.merge?.conflicts).toEqual([
      { key: 'queue', item: 'Queue', base: 'Planned', local: 'Built', remote: 'In progress' },
    ])
    expect(syncPlan).not.toHaveBeenCalled()
  })

  it('keeps earlier labels available for copying without carrying statuses across drawing revisions', async () => {
    const remote = plan('two')
    remote.bundle.history[0]!.target = 'replacement'
    remote.bundle.history.push(base)
    const sync = await ProgressSync.restore('owner', remote, stored)
    await sync.save()
    expect(sync.read().earlier).toEqual(stored.items)
    expect(sync.read().pending?.merge).toBeNull()
    expect(sync.read().draft).toBeUndefined()
    expect(syncPlan).not.toHaveBeenCalled()
  })

  it('combines a separate remote edit with queued local progress, keeping authoritative labels', async () => {
    const remote = plan('two', 'Planned')
    const worker = { key: 'worker', item: 'Worker', status: '' }
    remote.bundle.history[0]!.items.push({ ...worker, status: 'In progress' })
    const original = { ...base, items: [...base.items, worker] }
    remote.bundle.history.push(original)
    const sync = await ProgressSync.restore('owner', remote, {
      ...stored, base: original, items: [...stored.items, worker],
    })
    expect(sync.read().draft).toEqual([
      { key: 'queue', item: 'Queue', status: 'Built' },
      { ...worker, status: 'In progress' },
    ])
    expect(sync.read().pending).toBeUndefined()
  })
})
