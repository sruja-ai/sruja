import type { DependencyList, EffectCallback } from 'react'

const sameDeps = (previous?: DependencyList, next?: DependencyList) =>
  previous !== undefined && next !== undefined && previous.length === next.length &&
  previous.every((value, index) => Object.is(value, next[index]))

/** Keeps hook state between explicit server renders. Tests call commit after each render and dispose on unmount. */
export function hookSlots() {
  const slots: unknown[] = []
  const effects: (() => void)[] = []
  const cleanups = new Map<object, () => void>()
  let index = 0
  function slot<T>(initial: () => T): T {
    const at = index++
    if (!(at in slots)) slots[at] = initial()
    return slots[at] as T
  }
  return {
    slot,
    state(initial: unknown) {
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() as unknown : initial }))
      return [state.value, (next: unknown) => {
        state.value = typeof next === 'function' ? next(state.value) : next
      }]
    },
    memo<T>(callback: T, deps: DependencyList) {
      const memo = slot(() => ({ value: callback, deps }))
      if (!sameDeps(memo.deps, deps)) Object.assign(memo, { value: callback, deps })
      return memo.value
    },
    effect(effect: EffectCallback, deps?: DependencyList) {
      const entry = slot(() => ({ deps: undefined as DependencyList | undefined }))
      if (sameDeps(entry.deps, deps)) return
      entry.deps = deps
      effects.push(() => {
        cleanups.get(entry)?.()
        cleanups.delete(entry)
        const cleanup = effect()
        if (cleanup) cleanups.set(entry, cleanup)
      })
    },
    commit() {
      for (const effect of effects.splice(0)) effect()
    },
    reset() { index = 0 },
    dispose() {
      for (const cleanup of cleanups.values()) cleanup()
      cleanups.clear()
    },
  }
}
