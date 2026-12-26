import type { PortfolioRow } from './portfolio.ts'

export type ControlIssue = 'all' | 'owner' | 'date' | 'overdue' | 'evidence'
type Drawing = PortfolioRow['system']['drawings'][number]
type Control = Drawing['controls'][number]

const priority = (control: Control) => control.overdue ? 0 : !control.reviewBy ? 1 : 2

/** Use the same per-diagram controls as the scan, even if the check raised no question. */
export function controlWorklist(rows: PortfolioRow[], owner: string | null, issue: ControlIssue) {
  const names = new Set<string>()
  const items: { row: PortfolioRow; drawing: Drawing; control: Control }[] = []
  let total = 0
  for (const row of rows) {
    for (const drawing of row.system.drawings) {
      for (const control of drawing.controls) {
        total++
        const name = control.owner?.trim() ?? ''
        if (name) names.add(name)
        if (owner !== null && name !== owner.trim()) continue
        if (issue === 'owner' && name) continue
        if (issue === 'date' && control.reviewBy) continue
        if (issue === 'overdue' && !control.overdue) continue
        if (issue === 'evidence' && control.evidenceRequested) continue
        items.push({ row, drawing, control })
      }
    }
  }
  items.sort((a, b) => priority(a.control) - priority(b.control) ||
    (a.control.reviewBy ?? '').localeCompare(b.control.reviewBy ?? '') ||
    a.row.system.name.localeCompare(b.row.system.name) || a.control.check.localeCompare(b.control.check))
  return { owners: [...names].sort((a, b) => a.localeCompare(b)), items, total }
}
