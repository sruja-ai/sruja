import { followUpDay } from './followUpDay.ts'
import type { PortfolioRow } from './portfolio.ts'

/** An exception is valid through its last day. Keep separate targets counted without disclosing their identities. */
export function policyDeadlines(rows: PortfolioRow[], at: number, days: number) {
  const end = new Date(at)
  const today = followUpDay(end)
  end.setDate(end.getDate() + days)
  const through = followUpDay(end)
  const items = rows.flatMap(row => row.system.drawings.flatMap(drawing => {
    const owners = new Map(drawing.controls.map(c => [c.check, c.owner]))
    const dates = new Map<string, { check: string; due: string; count: number }>()
    for (const { check, until } of drawing.exceptionDates) {
      if (until > through) continue
      const key = JSON.stringify([check, until])
      const item = dates.get(key)
      if (item) item.count++
      else dates.set(key, { check, due: until, count: 1 })
    }
    const controls = drawing.controls.flatMap(c => c.reviewBy && c.reviewBy <= through
      ? [{ check: c.check, due: c.reviewBy, count: 0 }] : [])
    return [...controls, ...dates.values()].map(item => ({
      ...item, row, drawing, owner: owners.get(item.check), overdue: item.due < today,
    }))
  }))
  items.sort((a, b) => a.due.localeCompare(b.due) || a.row.system.name.localeCompare(b.row.system.name))
  return { today, through, items }
}
