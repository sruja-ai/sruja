import type { Lens } from './navLink.ts'
import type { PortfolioDrawing, PortfolioRow } from './portfolio.ts'
import { sumReviewCounts, type ReviewCounts } from './reviewCounts.ts'

/*
 * The maintenance queue a portfolio's own scan already found: one line per drawing that carries a
 * reason, with the reasons grouped so each opens the drawing at the lens that answers it, and one
 * owner line per system root. Every fact here is the scan's own — the rules are never run again —
 * and what a partial scan could not read stands as a reason, never as clean.
 */

export type MaintenanceCategory =
  | 'proven'
  | 'unverified'
  | 'overdue-control'
  | 'expired-exception'
  | 'deployment-drift'
  | 'changed'
  | 'stale'
  | 'never-reviewed'
  | 'check-review-date'
  | 'no-comparison'
  | 'owner'
  | 'incomplete'

export type MaintenanceReason = { category: MaintenanceCategory; words: string; lens: Lens }

/** One line of the queue: the drawing it is about, the scan version and date where the scan knows
    them, the drawing's own question counts, and the reasons with where each is answered. */
export type MaintenanceLine = {
  key: string
  systemId: string
  systemName: string
  diagramId: string
  drawingName: string
  version?: number
  publishedAt?: string
  counts: ReviewCounts
  reasons: MaintenanceReason[]
}

export type MaintenanceQueue = { owners: MaintenanceLine[]; drawings: MaintenanceLine[] }

/** The lens each reason is answered at: blockers and policy checks in the review, changes in the
    change lens, and everything recorded about the drawing itself in its about. */
const LENS_OF: Record<MaintenanceCategory, Lens> = {
  proven: 'questions',
  unverified: 'questions',
  'overdue-control': 'questions',
  'expired-exception': 'questions',
  'deployment-drift': 'about',
  changed: 'changes',
  stale: 'about',
  'never-reviewed': 'about',
  'check-review-date': 'about',
  'no-comparison': 'about',
  owner: 'about',
  incomplete: 'about',
}

/** The order the reasons are asked for in the queue's filter, and the words each filter says. */
export const MAINTENANCE_CATEGORIES: readonly MaintenanceCategory[] = [
  'proven', 'unverified', 'overdue-control', 'expired-exception', 'deployment-drift',
  'changed', 'stale', 'never-reviewed', 'check-review-date', 'no-comparison', 'owner', 'incomplete',
]

export const MAINTENANCE_LABEL: Record<MaintenanceCategory, string> = {
  proven: 'Proven blockers',
  unverified: 'Unverified blockers',
  'overdue-control': 'Overdue policy checks',
  'expired-exception': 'Expired exceptions',
  'deployment-drift': 'Deployment drift',
  changed: 'Changed since review',
  stale: '90-day review overdue',
  'never-reviewed': 'Never reviewed',
  'check-review-date': 'Check review date',
  'no-comparison': 'Review comparison unavailable',
  owner: 'Missing owner',
  incomplete: 'Incomplete or partial',
}

const many = (count: number, one: string, more = one + 's') => `${count} ${count === 1 ? one : more}`

function reasonsOf(drawing: PortfolioDrawing): MaintenanceReason[] {
  const reasons: MaintenanceReason[] = []
  const push = (category: MaintenanceCategory, words: string) => reasons.push({ category, words, lens: LENS_OF[category] })
  if (drawing.counts.proven > 0) push('proven', many(drawing.counts.proven, 'proven blocker'))
  if (drawing.counts.unverified > 0) push('unverified', many(drawing.counts.unverified, 'unverified blocker'))
  const overdue = drawing.controls.filter((check) => check.overdue).length
  if (overdue > 0) push('overdue-control', many(overdue, 'overdue policy check'))
  if (drawing.evidence.expired > 0) push('expired-exception', many(drawing.evidence.expired, 'expired exception'))
  if (drawing.deployment && drawing.deployment.unresolved > 0) {
    push('deployment-drift', many(drawing.deployment.unresolved, 'unresolved deployment difference'))
  }
  if (drawing.changes > 0) push('changed', many(drawing.changes, 'change since review', 'changes since review'))
  if (drawing.review === 'Overdue') push('stale', 'Reviewed more than 90 days ago')
  if (drawing.review === 'Never reviewed') push('never-reviewed', 'Never reviewed')
  if (drawing.review === 'Check review date') push('check-review-date', 'Check review date')
  if (drawing.comparisonMissing) push('no-comparison', 'Review comparison unavailable')
  if (drawing.incomplete) push('incomplete', 'Incomplete scan')
  // A missing or partial deployment record is a reason, never a clean answer: what was not read
  // cannot stand for what did not drift.
  if (!drawing.deployment || drawing.deployment.partial) push('incomplete', 'Missing or partial deployment record')
  return reasons
}

/** The lines of the queue: one per drawing that carries a reason, and one owner line per system
    root whose owner the scan does not know. Drawings with no reason are not in it. */
export function maintenanceQueueOf(rows: readonly PortfolioRow[]): MaintenanceQueue {
  const owners: MaintenanceLine[] = []
  const drawings: MaintenanceLine[] = []
  for (const { system } of rows) {
    if (system.owner === '') {
      const root = system.root ?? system.drawings[0]
      owners.push({
        // Three parts where a drawing key has two, with null where a drawing id would stand: no
        // drawing id can fold the owner line into itself.
        key: JSON.stringify([system.id, null, 'owner']),
        systemId: system.id,
        systemName: system.name,
        diagramId: root?.id ?? '',
        drawingName: root?.name ?? system.name,
        ...(system.version !== undefined && { version: system.version }),
        ...(system.publishedAt !== undefined && { publishedAt: system.publishedAt }),
        counts: sumReviewCounts(system.drawings.map((one) => one.counts)),
        reasons: [{ category: 'owner', words: 'No owner recorded for the system', lens: 'about' }],
      })
    }
    for (const drawing of system.drawings) {
      const reasons = reasonsOf(drawing)
      if (reasons.length === 0) continue
      drawings.push({
        key: JSON.stringify([system.id, drawing.id]),
        systemId: system.id,
        systemName: system.name,
        diagramId: drawing.id,
        drawingName: drawing.name,
        ...(system.version !== undefined && { version: system.version }),
        ...(system.publishedAt !== undefined && { publishedAt: system.publishedAt }),
        counts: drawing.counts,
        reasons,
      })
    }
  }
  return { owners, drawings }
}

/** The lines a filter leaves standing: a line stays while any of its reasons is still asked for. */
export function visibleLines(queue: MaintenanceQueue, hidden: readonly MaintenanceCategory[]): MaintenanceLine[] {
  const lines = [...queue.owners, ...queue.drawings]
  if (!hidden.length) return lines
  return lines.map(line => ({ ...line, reasons: line.reasons.filter(reason => !hidden.includes(reason.category)) }))
    .filter(line => line.reasons.length > 0)
}
