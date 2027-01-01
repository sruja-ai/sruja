import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { draftRevision } from './proposedChange.ts'
import { queuedDesigns, readDesign, writeDesign, type DesignEdit } from './offlineDesigns.ts'

// Mimic the IndexedDB cursor over a single key or a scope. Inject changes at the transaction boundary.
const rows = new Map<string, unknown>()
let beforeWrite: (() => void) | undefined
vi.mock('./localVersions.ts', () => ({
  localHistoryTransaction: async (mode: string, run: (store: object, result: (value: unknown) => void) => void) => {
    if (mode === 'readwrite') beforeWrite?.()
    return new Promise(resolve => run({
      openCursor(key: string[]) {
        const keys = [...rows.keys()].filter(k => JSON.stringify(JSON.parse(k).slice(0, key.length)) === JSON.stringify(key))
        const request = { result: null as unknown, onsuccess: () => {} }
        const step = () => {
          const k = keys.shift()
          request.result = k ? { key: JSON.parse(k), value: rows.get(k), continue: step } : null
          queueMicrotask(() => request.onsuccess())
        }
        step()
        return request
      },
      put(value: unknown, key: string[]) { rows.set(JSON.stringify(key), value) },
      delete(key: string[]) { rows.delete(JSON.stringify(key)) },
    }, resolve))
  },
}))

async function edit(): Promise<DesignEdit> {
  const model = emptyModel()
  const revision = await draftRevision(model)
  const id = crypto.randomUUID()
  return {
    id, token: crypto.randomUUID(), base: { id, version: crypto.randomUUID(), name: 'Plan', at: 1 },
    bundle: {
      current: { name: 'Now', model }, target: { name: 'Later', model },
      history: ['new', 'base'].map(id => ({ id, at: 1, current: revision, target: revision, items: [] })),
    },
  }
}

const owner = JSON.stringify(['https://example.org', 'alice'])
beforeEach(() => {
  rows.clear()
  beforeWrite = undefined
  vi.stubGlobal('IDBKeyRange', { bound: (lower: string[]) => lower })
})
afterEach(() => vi.unstubAllGlobals())

describe('offline diagram edits', () => {
  it('persists both drawings and their history only under the original account and service', async () => {
    const first = await edit()
    expect(await writeDesign(owner, first.id, undefined, first)).toBe(true)
    for (const other of [['https://example.org', 'bob'], ['https://other.example.org', 'alice']]) {
      const scope = JSON.stringify(other)
      expect(await queuedDesigns(scope)).toEqual([])
      expect(await readDesign(scope, first.id)).toBeUndefined()
      expect(await writeDesign(scope, first.id, first.token, null)).toBe(false)
    }
    expect(await readDesign(owner, first.id)).toEqual(first)
    expect(await queuedDesigns(owner)).toEqual([first])
  })

  it('keeps the scope of a selective restore through reload and rejects a mismatched drawing', async () => {
    const first = await edit()
    const { current, target, history } = first.bundle
    first.bundle.revisions = [{ id: 'base', current, target }]
    history.push({ ...history[1]!, id: 'older' })
    const model = { ...current.model, dismissed: ['rule:diagram'] }
    first.bundle.current = { ...current, model }
    history[0]!.current = await draftRevision(model)
    first.restoreId = { source: 'older', side: 'target' }
    await expect(writeDesign(owner, first.id, undefined, first)).rejects.toThrow()
    first.restoreId = { source: 'missing', side: 'current' }
    await expect(writeDesign(owner, first.id, undefined, first)).rejects.toThrow()
    first.restoreId = { source: 'older', side: 'current' }
    expect(await writeDesign(owner, first.id, undefined, first)).toBe(true)
    expect(await readDesign(owner, first.id)).toEqual(first)
  })

  it('stores a cross-drawing selection atomically only when both drawings changed', async () => {
    const batch = await edit()
    const { current, target, history } = batch.bundle
    batch.bundle.revisions = [{ id: 'base', current, target }]
    history.push({ ...history[1]!, id: 'older' })
    batch.restoreId = { source: 'older', side: 'both' }
    for (const side of ['current', 'target'] as const) {
      await expect(writeDesign(owner, batch.id, undefined, batch)).rejects.toThrow()
      const model = { ...emptyModel(), dismissed: ['rule:' + side] }
      batch.bundle[side] = { name: side, model }
      history[0]![side] = await draftRevision(model)
    }
    expect(await writeDesign(owner, batch.id, undefined, batch)).toBe(true)
    expect(await queuedDesigns(owner)).toEqual([batch])
    expect(await queuedDesigns('other')).toEqual([])
  })

  it('never clears newer edits or recreates one removed by another tab', async () => {
    const first = await edit()
    const next = { ...first, token: crypto.randomUUID() }
    const { id, token } = first
    await writeDesign(owner, id, undefined, first)
    expect(await writeDesign(owner, id, undefined, next)).toBe(false)
    expect(await writeDesign(owner, id, token, next)).toBe(true)
    expect(await writeDesign(owner, id, token, null)).toBe(false)
    expect(await readDesign(owner, id)).toEqual(next)
    expect(await writeDesign(owner, id, next.token, null)).toBe(true)
    expect(await writeDesign(owner, id, next.token, first)).toBe(false)
    await writeDesign(owner, id, undefined, first)
    beforeWrite = () => rows.clear()
    expect(await writeDesign(owner, id, token, next)).toBe(false)
    expect(rows.size).toBe(0)
  })

  it('keeps corrupt bytes even when acknowledging a matching token and recovers other plans', async () => {
    const first = await edit()
    const second = await edit()
    await writeDesign(owner, first.id, undefined, first)
    await writeDesign(owner, second.id, undefined, second)
    const key = JSON.stringify(['offlineDesign', owner, first.id])
    const broken = JSON.stringify({ token: first.token, base: first.base, text: '{}' })
    beforeWrite = () => rows.set(key, broken)
    expect(await writeDesign(owner, first.id, first.token, null)).toBe(false)
    const unreadable = vi.fn()
    expect(await queuedDesigns(owner, unreadable)).toEqual([second])
    expect(unreadable).toHaveBeenCalledOnce()
    await expect(readDesign(owner, first.id)).rejects.toThrow()
    await expect(writeDesign(owner, first.id, first.token, null)).rejects.toThrow()
    expect(rows.get(key)).toBe(broken)
  })

  it('rejects missing scope, wrong plan identity, reused tokens and invalid revisions', async () => {
    const first = await edit()
    await expect(queuedDesigns('')).rejects.toThrow()
    await expect(writeDesign(owner, crypto.randomUUID(), undefined, first)).rejects.toThrow()
    await expect(writeDesign(owner, first.id, first.token, first)).rejects.toThrow()
    first.bundle.history[0]!.target = 'sha256:' + '0'.repeat(64)
    await expect(writeDesign(owner, first.id, undefined, first)).rejects.toThrow()
    expect(rows.size).toBe(0)
  })
})
