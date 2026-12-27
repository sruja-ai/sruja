import { followUpDay } from './followUpDay.ts'
import type { OpenTask } from './openTasks.ts'
import type { PortfolioSystem } from './portfolio.ts'

export type TaskPeriod = 'all' | 'overdue' | 'today' | 'week'
export type AgendaItem = OpenTask & { share: string; title: string }

/** Use the scan's local day throughout. The week starts tomorrow, excluding today and overdue tasks. */
export function taskAgenda(systems: readonly PortfolioSystem[], at: number, owner: string, period: TaskPeriod) {
  const end = new Date(at)
  const today = followUpDay(end)
  end.setDate(end.getDate() + 7)
  const through = followUpDay(end)
  const chosen = owner.trim()
  const items: AgendaItem[] = []
  let unavailable = 0
  let unscanned = 0
  for (const system of systems) {
    if (system.tasks === null) { unavailable++; continue }
    if (system.tasks === undefined) { unscanned++; continue }
    for (const task of system.tasks) {
      const label = task.owner.trim()
      if (!label || (chosen && label !== chosen)) continue
      const { due, version, thread } = task
      if (period === 'overdue' && due >= today) continue
      if (period === 'today' && due !== today) continue
      if (period === 'week' && (due <= today || due > through)) continue
      items.push({ share: system.id, title: system.name, owner: label, due, version, ...(thread && { thread }) })
    }
  }
  items.sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title) || a.owner.localeCompare(b.owner))
  return { today, through, items, unavailable, unscanned }
}
