/** One maturity dimension snapshot: its design state, evidence records and summary. */
export type MaturityRow = {
  /** Dimension name; rows are matched by name, never by position. */
  name: string
  /** Whether the drawing establishes the design of this dimension. */
  designed: boolean
  /** Self-reported evidence records, one per milestone stage. */
  records: string[]
  /** Summary line captured with the snapshot. */
  summary: string
}

/** How one dimension moved between two snapshots. */
export type MaturityChange = 'advanced' | 'lower' | 'updated' | 'unchanged' | 'added' | 'removed'

/** One dimension's movement between two snapshots. */
export type MaturityChangeRow = {
  /** Dimension name. */
  name: string
  /** How the dimension moved between the snapshots. */
  change: MaturityChange
}

/** A record counts as evidence only when it still carries text after trimming. */
function evidenceOf(row: MaturityRow): string[] {
  return row.records.map(record => record.trim()).filter(record => record.length > 0)
}

/** Concept is stage 0, Designed is 1 and each later milestone record adds one, up to three records. */
function stageOf(row: MaturityRow): number {
  if (!row.designed) return 0
  return Math.min(evidenceOf(row).length, 3) + 1
}

/** Two same-stage rows are settled when their evidence text and summary read the same. */
function settled(before: MaturityRow, after: MaturityRow): boolean {
  const beforeRecords = evidenceOf(before)
  const afterRecords = evidenceOf(after)
  return beforeRecords.length === afterRecords.length
    && beforeRecords.every((record, index) => record === afterRecords[index])
    && before.summary.trim() === after.summary.trim()
}

function classify(before: MaturityRow, after: MaturityRow): MaturityChange {
  const stageBefore = stageOf(before)
  const stageAfter = stageOf(after)
  if (stageAfter > stageBefore) return 'advanced'
  if (stageAfter < stageBefore) return 'lower'
  return settled(before, after) ? 'unchanged' : 'updated'
}

/** Compare two maturity snapshots by dimension name and report how each dimension moved. */
export function maturityProgress(before: readonly MaturityRow[], after: readonly MaturityRow[]): MaturityChangeRow[] {
  const beforeByName = new Map(before.map(row => [row.name, row]))
  const afterByName = new Map(after.map(row => [row.name, row]))
  const changes = new Map<string, MaturityChange>()
  for (const row of after) {
    const prior = beforeByName.get(row.name)
    changes.set(row.name, prior ? classify(prior, row) : 'added')
  }
  for (const row of before) {
    if (!afterByName.has(row.name)) changes.set(row.name, 'removed')
  }
  return [...changes.entries()]
    .map(([name, change]) => ({ name, change }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}
