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
  const groups = systemsOf(diagrams)
  const home = new Map(groups.flatMap(group => group.members.map(member => [member.id, group] as const)))
  const excluded = new Set(groups.filter(group => group.members.some(member => linked(member.id))))
  // A named view may live under another root. Set iteration also visits newly added roots, once each.
  for (const group of excluded) {
    for (const member of group.members) for (const node of member.model.nodes) {
      for (const view of node.views ?? []) {
        const target = home.get(view.diagram)
        if (target) excluded.add(target)
      }
    }
  }
  const local = new Set(groups.filter(group => !excluded.has(group)).map(group => group.top.id))
  const counts: Partial<Record<AttentionKind, number>> = {}
  let total = 0
  for (const system of systems) {
    if (!local.has(system.id)) continue
    total++
    for (const kind of new Set(system.reasons.map(reason => reason.kind))) counts[kind] = (counts[kind] ?? 0) + 1
  }
  return { total, counts }
}
