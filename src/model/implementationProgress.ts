/** The statuses a transition plan can assign to one change, in the order the plan offers them. */
export const implementationStatuses = ['Built', 'In progress', 'Planned', 'Under consideration', 'Needs improvement', 'Deprecated'] as const

/** One implementation row captured with a snapshot. */
export type ImplementationItem = {
  /** Stable identity that survives label edits; rows are matched by key, never by label. */
  key: string
  /** Human label shown for the row, such as "Add Auth service". */
  item: string
  /** One of implementationStatuses, or '' when nothing was recorded for the row. */
  status: string
}

/** How one row moved between two snapshots. */
export type ImplementationChange = {
  /** The latest label known for the row. */
  item: string
  /** Status in the earlier snapshot as a human string. */
  before: string
  /** Status in the later snapshot as a human string. */
  after: string
}

/** Implementation progress between two snapshots: counts for the latest one and how rows moved. */
export type ImplementationProgress = {
  /** Latest rows recorded as Built. */
  built: number
  /** Latest rows recorded as In progress. */
  inProgress: number
  /** Latest rows with no status recorded. */
  unspecified: number
  /** All latest rows, whatever their status. */
  total: number
  /** Rows whose status moved, in label order. */
  changes: ImplementationChange[]
}

/** A row with no usable status reads as Unspecified; recorded statuses are echoed unchanged. */
function statusLabel(status: string): string {
  return status.trim() === '' ? 'Unspecified' : status
}

/** Compare two implementation snapshots by stable key and count the latest rows by status. */
export function implementationProgress(before: readonly ImplementationItem[], after: readonly ImplementationItem[]): ImplementationProgress {
  let built = 0
  let inProgress = 0
  let unspecified = 0
  for (const item of after) {
    if (item.status === 'Built') built++
    else if (item.status === 'In progress') inProgress++
    else if (item.status.trim() === '') unspecified++
  }

  const beforeByKey = new Map(before.map(item => [item.key, item]))
  const afterKeys = new Set(after.map(item => item.key))
  const changes: ImplementationChange[] = []
  for (const item of after) {
    const prior = beforeByKey.get(item.key)
    if (!prior) changes.push({ item: item.item, before: 'Not listed', after: statusLabel(item.status) })
    else if (statusLabel(prior.status) !== statusLabel(item.status)) changes.push({ item: item.item, before: statusLabel(prior.status), after: statusLabel(item.status) })
  }
  for (const item of before) {
    if (!afterKeys.has(item.key)) changes.push({ item: item.item, before: statusLabel(item.status), after: 'Not listed' })
  }
  changes.sort((a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0))
  return { built, inProgress, unspecified, total: after.length, changes }
}
