import type { AttentionKind, AttentionSystem } from './maintenance.ts'
import type { StorageLike, StoredDiagram } from './storage.ts'
import { systemsOf } from './systemMap.ts'

const KEY = 'sruja.weeklyAttention'
const WEEK = 7 * 86400000

/** Only the next delivery time persists. Reopening after several weeks produces one current summary. */
export function weeklyAttention(storage: StorageLike) {
  function due() {
    try {
      const value = Number(storage.getItem(KEY))
      return Number.isSafeInteger(value) && value > 0 ? value : null
    } catch { return null }
  }
  function set(enabled: boolean, now: number) {
    try {
      if (enabled) storage.setItem(KEY, String(now + WEEK))
      else storage.removeItem(KEY)
      return storage.getItem(KEY) === (enabled ? String(now + WEEK) : null)
    } catch { return false }
  }
  return {
    enabled: () => due() !== null,
    set,
    take(now: number) {
      const next = due()
      return next !== null && next <= now && set(true, now)
    },
  }
}

/** A local copy alone cannot confirm current team access. Exclude the entire linked system. */
export function weeklyCounts(diagrams: readonly StoredDiagram[], systems: readonly AttentionSystem[], linked: (id: string) => boolean) {
  const local = new Set(systemsOf(diagrams).filter(group => group.members.every(member => !linked(member.id))).map(group => group.top.id))
  const counts: Partial<Record<AttentionKind, number>> = {}
  let total = 0
  for (const system of systems) {
    if (!local.has(system.id)) continue
    total++
    for (const kind of new Set(system.reasons.map(reason => reason.kind))) counts[kind] = (counts[kind] ?? 0) + 1
  }
  return { total, counts }
}
