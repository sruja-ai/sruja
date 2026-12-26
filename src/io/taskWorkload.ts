import { followUpDay } from './followUpDay.ts'
import type { PortfolioSystem } from './portfolio.ts'

export type OwnerWorkload = {
  owner: string
  open: number
  overdue: number
  dueToday: number
  systems: number
  earliest: string
}

export type TaskWorkload = { owners: OwnerWorkload[]; unavailable: number; unscanned: number }

/**
 * Follow-up workload per owner across the portfolio's task lists, counted against the calendar day
 * of `at` in the viewer's time zone. Systems whose tasks could not be read count in `unavailable`, the
 * ones not scanned yet in `unscanned`; threads, links and messages never leave with the counts.
 */
export function taskWorkload(systems: readonly PortfolioSystem[], at: number): TaskWorkload {
  const today = followUpDay(new Date(at))
  const byOwner = new Map<string, { open: number; overdue: number; dueToday: number; earliest: string; systems: number }>()
  const rowOf = (owner: string) => {
    const row = byOwner.get(owner)
    if (row) return row
    const fresh = { open: 0, overdue: 0, dueToday: 0, earliest: '', systems: 0 }
    byOwner.set(owner, fresh)
    return fresh
  }
  let unavailable = 0
  let unscanned = 0
  for (const system of systems) {
    if (system.tasks === undefined) { unscanned++; continue }
    if (system.tasks === null) { unavailable++; continue }
    const ownersHere = new Set<string>()
    for (const task of system.tasks) {
      const owner = task.owner.trim()
      // The task source never sends a blank owner; a blank one has no row to be counted under.
      if (!owner) continue
      const row = rowOf(owner)
      if (row.open === 0 || task.due < row.earliest) row.earliest = task.due
      row.open++
      if (task.due < today) row.overdue++
      else if (task.due === today) row.dueToday++
      ownersHere.add(owner)
    }
    for (const owner of ownersHere) rowOf(owner).systems++
  }
  const owners = [...byOwner].map(([owner, row]) =>
    ({ owner, open: row.open, overdue: row.overdue, dueToday: row.dueToday, systems: row.systems, earliest: row.earliest })
  ).sort((a, b) => b.overdue - a.overdue || a.earliest.localeCompare(b.earliest) || a.owner.localeCompare(b.owner))
  return { owners, unavailable, unscanned }
}
