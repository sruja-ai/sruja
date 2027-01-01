import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { AccountPlan } from './accountPlans.ts'
import { cachedPlan, cachedPlans, forgetCachedPlan, keepPlan, refreshCachedPlan } from './offlinePlans.ts'
import { draftRevision } from './proposedChange.ts'

// These tests exercise the same keys and serialized bytes without requiring IndexedDB in Node.
const rows = new Map<string, unknown>()
vi.mock('./localVersions.ts', () => ({
  localHistoryTransaction: async (_mode: string, run: (store: object, result: (value: unknown) => void) => void) => {
    let result: unknown
    run({
      get(key: string[]) {
        const request = { result: rows.get(JSON.stringify(key)), onsuccess: () => {} }
        queueMicrotask(() => request.onsuccess())
        return request
      },
      put(value: unknown, key: string[]) { rows.set(JSON.stringify(key), value) },
      delete(key: string[]) { rows.delete(JSON.stringify(key)) },
    }, value => { result = value })
    await Promise.resolve()
    return result
  },
}))

async function plan(): Promise<AccountPlan> {
  const model = emptyModel()
  const current = await draftRevision(model)
  const target = { name: 'Next', model: emptyModel() }
  return {
    info: { id: crypto.randomUUID(), version: crypto.randomUUID(), name: 'Now → Next', at: 1 },
    bundle: {
      current: { name: 'Now', model }, target,
      history: [{ id: 'one', at: 1, current, target: await draftRevision(target.model), items: [] }],
    },
  }
}

const owner = JSON.stringify(['https://example.org', 'alice'])
beforeEach(() => rows.clear())

describe('offline account diagrams', () => {
  it('stores only the plan fields, scoped by service and owner', async () => {
    const original = await plan()
    const info = { ...original.info, token: 'secret' }
    await keepPlan(owner, { info, bundle: original.bundle })
    expect(JSON.stringify([...rows.values()])).not.toContain('secret')
    expect(await cachedPlan(owner, info.id)).toEqual(original)
    for (const other of [['https://example.org', 'bob'], ['https://other.example.org', 'alice']]) {
      expect(await cachedPlan(JSON.stringify(other), info.id)).toBeUndefined()
      await forgetCachedPlan(JSON.stringify(other), info.id)
    }
    expect(await cachedPlan(owner, info.id)).toEqual(original)
  })

  it('requires opt-in, rejects stale updates and never resurrects removed copies', async () => {
    const original = await plan()
    const { id, version } = original.info
    const revised = { ...original, info: { ...original.info, version: crypto.randomUUID() } }
    expect(await refreshCachedPlan(owner, revised, version)).toBe(false)
    await keepPlan(owner, original)
    expect(await refreshCachedPlan(owner, revised, version)).toBe(true)
    expect(await refreshCachedPlan(owner, original, version)).toBe(false)
    expect(await cachedPlan(owner, id)).toEqual(revised)
    await forgetCachedPlan(owner, id)
    expect(await refreshCachedPlan(owner, original, revised.info.version)).toBe(false)
    expect(await cachedPlan(owner, id)).toBeUndefined()
  })

  it('checks metadata and revisions before replacing a readable copy', async () => {
    const original = await plan()
    await keepPlan(owner, original)
    for (const patch of [{ name: ' ' }, { at: NaN }, { version: 'old' }, { id: 'bad' }]) {
      await expect(keepPlan(owner, { ...original, info: { ...original.info, ...patch } })).rejects.toThrow()
    }
    const broken = structuredClone(original)
    broken.bundle.history[0]!.target = 'sha256:' + '0'.repeat(64)
    await expect(keepPlan(owner, broken)).rejects.toThrow()
    expect(await cachedPlan(owner, original.info.id)).toEqual(original)
    await expect(cachedPlans('')).rejects.toThrow()
  })

  it('rejects damaged stored data without touching it', async () => {
    const { info } = await plan()
    const key = JSON.stringify(['offlinePlan', owner, info.id])
    for (const row of [{ info, text: '{}' }, { info: { ...info, id: crypto.randomUUID() }, text: '{}' }]) {
      rows.set(key, row)
      await expect(cachedPlan(owner, info.id)).rejects.toThrow()
      expect(rows.get(key)).toBe(row)
    }
  })
})
