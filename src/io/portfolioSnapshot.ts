import { capacitySnapshot, compareCapacity, type CapacitySnapshot } from './capacitySnapshot.ts'
import { readStanding, standingText } from './versionStanding.ts'
import { controlCoverage } from './controlCoverage.ts'
import { isRecord } from '../model/guards.ts'
import { parseIsoDate } from '../model/isoDate.ts'

const evidenceMetrics = {
  exceptions: 'Active exceptions',
  expired: 'Expired exceptions',
  reopen: 'Decisions to revisit',
  changeNeeded: 'Policy changes requested',
  disputed: 'Stale or conflicting evidence',
  detached: 'Detached records',
  unreadable: 'Unreadable records',
} as const
const evidenceKeys = Object.keys(evidenceMetrics) as (keyof typeof evidenceMetrics)[]
const metrics = {
  blockers: 'Blocking findings',
  unverified: 'Unverified checks',
  policyFindings: 'Open policy findings',
  setAside: 'Set aside',
  overdueControls: 'Overdue controls',
  controls: 'Recorded controls',
  missingOwner: 'Controls without owner',
  missingDate: 'Controls without review date',
  missingEvidence: 'Controls without evidence request',
  openFollowUps: 'Open follow-ups',
  overdueFollowUps: 'Overdue follow-ups',
} as const
type Metric = keyof typeof metrics
type TaskMetric = 'openFollowUps' | 'overdueFollowUps'
type SnapshotRow = Record<Exclude<Metric, TaskMetric>, number> & Record<TaskMetric, number | null> & {
  incompleteDrawing?: boolean; grouped?: boolean; name: string; owner: string; inventory: string; evidence?: Record<keyof typeof evidenceMetrics, number>; standing?: string; capacity?: CapacitySnapshot
}
export type PortfolioSnapshot = { scannedAt: string; scope: string; complete: boolean; total: number; systems: SnapshotRow[] }
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

function readSystem(value: unknown, scenario: unknown): SnapshotRow | null {
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.owner !== 'string' || !Array.isArray(value.diagrams)) return null
  const open = value.openFollowUps ?? null
  const overdue = value.overdueFollowUps ?? null
  if (!(open === null && overdue === null) && !(count(open) && count(overdue) && overdue <= open)) return null
  const coverage = controlCoverage(value)
  if (!coverage) return null
  const row: SnapshotRow = {
    name: value.name, owner: value.owner, inventory: '', blockers: 0, unverified: 0, policyFindings: 0, setAside: 0,
    controls: coverage.total, missingOwner: coverage.missingOwner, missingDate: coverage.missingDate,
    missingEvidence: coverage.missingEvidence, overdueControls: 0,
    openFollowUps: open as number | null, overdueFollowUps: overdue as number | null,
  }
  if (!value.diagrams.length) row.incompleteDrawing = true
  row.capacity = capacitySnapshot(scenario, value.diagrams)
  if (value.standing !== undefined) {
    const standing = readStanding(value.standing, value.version)
    if (value.standing !== null && !standing) return null
    row.standing = standing ? standingText(standing, Number(value.version)) : 'Unavailable'
  }
  const totals = { exceptions: 0, expired: 0, reopen: 0, changeNeeded: 0, disputed: 0, detached: 0, unreadable: 0 }
  let recorded = value.diagrams.length > 0
  const inventory: string[] = []
  for (const diagram of value.diagrams) {
    if (!isRecord(diagram) || typeof diagram.name !== 'string' || !Array.isArray(diagram.policies) || !Array.isArray(diagram.controls)) return null
    if (diagram.incomplete === true) row.incompleteDrawing = true
    for (const key of ['blockers', 'unverified', 'policyFindings', 'setAside'] as const) {
      if (!count(diagram[key])) return null
      const total = row[key] + diagram[key]
      if (!count(total)) return null
      row[key] = total
    }
    if (diagram.evidence === undefined) recorded = false
    else {
      if (!isRecord(diagram.evidence)) return null
      for (const key of evidenceKeys) {
        const n = diagram.evidence[key]
        if (!count(n) || !count(totals[key] + n)) return null
        totals[key] += n
      }
    }
    const entries: string[] = []
    for (const p of diagram.policies) {
      if (!isRecord(p) || typeof p.id !== 'string' || typeof p.version !== 'string') return null
      entries.push(JSON.stringify([p.id, p.version]))
    }
    for (const c of diagram.controls) {
      if (!isRecord(c) || typeof c.check !== 'string' || typeof c.overdue !== 'boolean') return null
      entries.push(JSON.stringify([c.check]))
      if (c.overdue) row.overdueControls++
    }
    inventory.push(JSON.stringify([diagram.name, entries.sort()]))
  }
  if (recorded) row.evidence = totals
  row.inventory = JSON.stringify(inventory.sort())
  return row
}

/** Project only the fields used by the comparison. Uploaded files never become part of a design. */
export function readPortfolioSnapshot(value: unknown): PortfolioSnapshot | null {
  if (!isRecord(value) || typeof value.scannedAt !== 'string' || !value.scannedAt.endsWith('Z') || parseIsoDate(value.scannedAt) === null ||
    (value.scope !== 'On this device' && value.scope !== 'Listed Workspace links') || typeof value.complete !== 'boolean' ||
    !count(value.total) || !Array.isArray(value.systems) || value.systems.length > value.total) return null
  if (value.blockerUnit !== undefined && value.blockerUnit !== 'card') return null
  const systems: SnapshotRow[] = []
  for (const system of value.systems) {
    const row = readSystem(system, value.scenario)
    if (!row) return null
    if (value.blockerUnit === 'card') row.grouped = true
    systems.push(row)
  }
  return { scannedAt: value.scannedAt, scope: value.scope, complete: value.complete, total: value.total, systems }
}

export function indexRows(rows: SnapshotRow[]) {
  const index = new Map<string, SnapshotRow | null>()
  for (const row of rows) index.set(row.name, !row.name.trim() || index.has(row.name) ? null : row)
  return index
}

// Count affected systems only when both reports cover the same inventory.
// An unscanned task list or missing policy record count contributes to neither side.
function trendCounters() {
  return { before: 0, after: 0, compared: 0 }
}

function recordTrend(counter: ReturnType<typeof trendCounters>, before?: number | null, after?: number | null) {
  if (before == null || after == null) return
  counter.compared++
  if (before > 0) counter.before++
  if (after > 0) counter.after++
}

export function comparePortfolio(before: PortfolioSnapshot, after: PortfolioSnapshot) {
  if (before.scope !== after.scope) return { error: 'Choose a report from the same source.' } as const
  if (Date.parse(before.scannedAt) >= Date.parse(after.scannedAt)) return { error: 'Choose a report scanned before the current one.' } as const
  const left = indexRows(before.systems)
  const right = indexRows(after.systems)
  const changes: { name: string; details: string[] }[] = []
  const ambiguous: string[] = [], earlierOnly: string[] = [], currentOnly: string[] = []
  const trend = {
    blockers: trendCounters(), overdueControls: trendCounters(), expired: trendCounters(), overdueFollowUps: trendCounters(),
  }
  let matched = 0
  for (const name of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const a = left.get(name)
    const b = right.get(name)
    if (a === null || b === null) { ambiguous.push(name.trim() ? name : '(unnamed)'); continue }
    if (!a) { currentOnly.push(name); continue }
    if (!b) { earlierOnly.push(name); continue }
    matched++
    if (a.inventory === b.inventory) {
      recordTrend(trend.blockers, a.blockers, b.blockers)
      recordTrend(trend.overdueControls, a.overdueControls, b.overdueControls)
      recordTrend(trend.expired, a.evidence?.expired, b.evidence?.expired)
      recordTrend(trend.overdueFollowUps, a.overdueFollowUps, b.overdueFollowUps)
    }
    const details: string[] = []
    if (a.owner !== b.owner) details.push('Owner · ' + (a.owner || 'Unassigned') + ' → ' + (b.owner || 'Unassigned'))
    if (a.standing !== b.standing) details.push('Version review · ' + (a.standing ?? 'Not scanned') + ' → ' + (b.standing ?? 'Not scanned'))
    details.push(...compareCapacity(a.capacity, b.capacity))
    if (a.inventory !== b.inventory) details.push('Diagram or policy coverage changed. Check scope before interpreting counts.')
    // Grouping preserves whether a system is affected.
    if (a.grouped !== b.grouped) details.push('Blocker totals use different units (places and cards).')
    for (const key of Object.keys(metrics) as Metric[]) {
      if (a.grouped !== b.grouped && (key === 'blockers' || key === 'unverified')) continue
      if (a[key] !== b[key]) details.push(metrics[key] + ' · ' + (a[key] ?? 'unknown') + ' → ' + (b[key] ?? 'unknown'))
    }
    if (a.evidence && b.evidence) {
      for (const key of evidenceKeys) {
        if (a.evidence[key] !== b.evidence[key]) details.push(evidenceMetrics[key] + ' · ' + a.evidence[key] + ' → ' + b.evidence[key])
      }
    } else if (a.evidence || b.evidence) {
      details.push('Policy record counts unavailable in the ' + (a.evidence ? 'current' : 'earlier') + ' report.')
    }
    if (details.length) changes.push({ name, details })
  }
  return { matched, trend, changes, ambiguous, earlierOnly, currentOnly, partial: !before.complete || !after.complete,
    filtered: before.total !== before.systems.length || after.total !== after.systems.length }
}
