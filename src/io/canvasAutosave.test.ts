import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { CanvasAutosave } from './canvasAutosave.ts'

const original = emptyModel()
const edited = (name: string): Model => ({ ...original, nodes: [{ type: 'service', id: 'a', name, props: {} }] })
const a = edited('A')
const b = edited('B')
const persist = vi.fn(async (_model: Model) => {})

function pendingWrite() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  persist.mockReset()
  vi.useFakeTimers()
})
afterEach(() => { vi.useRealTimers() })

describe('account canvas autosave', () => {
  it('coalesces edits after half a second of inactivity and only publishes state changes', async () => {
    const save = new CanvasAutosave(original, persist)
    const states: string[] = []
    const unsubscribe = save.subscribe(() => states.push(save.read().state))
    expect(save.read()).toEqual({ state: 'clean' })
    save.edit(a)
    const dirty = save.read()
    await vi.advanceTimersByTimeAsync(400)
    save.edit(b)
    expect(save.read()).toBe(dirty)
    await vi.advanceTimersByTimeAsync(499)
    expect(persist).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(persist.mock.calls).toEqual([[b]])
    unsubscribe()
    save.edit(a)
    expect(states).toEqual(['dirty', 'saving', 'clean'])
  })

  it('saves the latest revision within two seconds of continuous input', async () => {
    const save = new CanvasAutosave(original, persist)
    for (let n = 0; n < 5; n++) {
      save.edit(edited(String(n)))
      await vi.advanceTimersByTimeAsync(400)
    }
    expect(persist.mock.calls).toEqual([[edited('4')]])
  })

  it('cancels a pending change undone before save and adopts a new baseline only while clean', async () => {
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    expect(save.reset(b)).toBe(false)
    save.edit(structuredClone(original))
    expect(save.read().state).toBe('clean')
    expect(save.reset(b)).toBe(true)
    save.edit(structuredClone(b))
    await vi.advanceTimersByTimeAsync(3000)
    expect(persist).not.toHaveBeenCalled()
  })

  it('drains through an undo during a write, including when callers flush concurrently', async () => {
    const first = pendingWrite()
    persist.mockReturnValueOnce(first.promise)
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    const result = save.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(save.reset(b)).toBe(false)
    save.edit(b)
    save.edit(original)
    const again = save.flush()
    await vi.advanceTimersByTimeAsync(3000)
    expect(persist.mock.calls).toEqual([[a]])
    expect(save.read().state).not.toBe('clean')
    first.resolve()
    expect(await Promise.all([result, again])).toEqual([true, true])
    expect(persist.mock.calls).toEqual([[a], [original]])
    expect(save.read().state).toBe('clean')
  })

  it('keeps later edits dirty until their debounce expires when an earlier autosave completes', async () => {
    const first = pendingWrite()
    persist.mockReturnValueOnce(first.promise)
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    await vi.advanceTimersByTimeAsync(500)
    save.edit(b)
    first.resolve()
    await vi.advanceTimersByTimeAsync(499)
    expect(persist.mock.calls).toEqual([[a]])
    expect(save.read().state).toBe('dirty')
    await vi.advanceTimersByTimeAsync(1)
    expect(persist.mock.calls).toEqual([[a], [b]])
    expect(save.read().state).toBe('clean')
  })

  it.each(['resolve', 'reject'] as const)('saves newer work when the debounce expires during a slow write (%s)', async outcome => {
    const first = pendingWrite()
    persist.mockReturnValueOnce(first.promise)
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    await vi.advanceTimersByTimeAsync(500)
    save.edit(b)
    await vi.advanceTimersByTimeAsync(600)
    expect(persist.mock.calls).toEqual([[a]])
    if (outcome === 'reject') first.reject(new Error('Older write failed'))
    else first.resolve()
    await vi.advanceTimersByTimeAsync(500)
    expect(persist.mock.calls).toEqual([[a], [b]])
    expect(save.read().state).toBe('clean')
  })

  it('surfaces failures without retrying forever and supports explicit retry', async () => {
    persist.mockRejectedValueOnce(new Error('No space'))
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    expect(await save.flush()).toBe(false)
    expect(save.read()).toEqual({ state: 'error', error: 'No space' })
    expect(save.reset(b)).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(await save.flush()).toBe(true)
    expect(persist.mock.calls).toEqual([[a], [a]])
    expect(save.read().state).toBe('clean')
  })

  it('cancels pending timers on disposal', async () => {
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    save.dispose()
    save.edit(b)
    expect(await save.flush()).toBe(false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(persist).not.toHaveBeenCalled()
  })

  it('stops draining after disposal even if an earlier write completes', async () => {
    const first = pendingWrite()
    persist.mockReturnValueOnce(first.promise)
    const save = new CanvasAutosave(original, persist)
    save.edit(a)
    const result = save.flush()
    await vi.advanceTimersByTimeAsync(0)
    save.edit(b)
    save.dispose()
    first.resolve()
    expect(await result).toBe(false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(persist.mock.calls).toEqual([[a]])
  })
})
