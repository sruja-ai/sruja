import '../i18n/historyMessages.ts'
import type { MessageKey, Translate } from '../i18n/catalog.ts'
import { sameValue } from '../io/designDiff.ts'
import { NO_STRUCTURAL_CHANGES, diffTimelineRevisions, formatTimelineDate, parseTimelineDate, sourceLabelOf } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import type { TimelineRevision, TimelineTeamStatus } from '../io/timeline.ts'
import { viewOnlyChrome } from '../state/editingLock.ts'

export type RevisionDisplay = {
  /** Human label, numbered chronologically when another revision shares the same source and label. */
  label: string
  /** Formatted timestamp, including seconds when the revision shares a source and label with another. */
  date: string
  /** Label used in screen-reader names and comparisons; adds the timestamp when colliding. */
  accessibleName: string
  /** Label including date for restore confirmation and comparison details. */
  withDate: string
  /** Optional kind badge for automatic saves or backups. */
  kindBadge: string | null
  /** True when another revision shares the same source and label. */
  collides: boolean
}

function formatDateWithSeconds(at: string | null | undefined): string {
  const ms = parseTimelineDate(at)
  if (ms === null || !at) return 'Date unavailable'
  if (!at.includes('T')) return formatTimelineDate(at)
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/**
 * Computes deterministic, non-persistent display identifiers for timeline revisions.
 * Same-name or automatic saves get chronological numbers (#1 oldest .. #N newest) and seconds,
 * so even rapid saves within the same second remain distinct across rows, aria-labels, diffs and restore.
 */
export function buildRevisionDisplays(
  revisions: readonly TimelineRevision[],
  t: Translate,
): Map<string, RevisionDisplay> {
  const sourceLabelCounts = new Map<string, number>()
  const labelCounts = new Map<string, number>()
  for (const rev of revisions) {
    const trimmed = rev.label.trim()
    const key = `${rev.source}\0${trimmed}`
    sourceLabelCounts.set(key, (sourceLabelCounts.get(key) ?? 0) + 1)
    labelCounts.set(trimmed, (labelCounts.get(trimmed) ?? 0) + 1)
  }

  // Assign chronological numbers from oldest (end of newest-first list) to newest (start).
  const seen = new Map<string, number>()
  const numbers = new Map<string, number>()
  for (let i = revisions.length - 1; i >= 0; i--) {
    const rev = revisions[i]!
    const key = `${rev.source}\0${rev.label.trim()}`
    if ((sourceLabelCounts.get(key) ?? 0) <= 1) continue
    const next = (seen.get(key) ?? 0) + 1
    seen.set(key, next)
    numbers.set(rev.id, next)
  }

  const out = new Map<string, RevisionDisplay>()
  for (const rev of revisions) {
    const trimmed = rev.label.trim()
    const number = numbers.get(rev.id)
    const collides = number !== undefined
    const label = collides ? t('history.numberedLabel', { label: rev.label, number }) : rev.label
    const date = collides ? formatDateWithSeconds(rev.at) : formatTimelineDate(rev.at)
    const withDate = t('history.labelWithDate', { label, date })
    const sharesLabelAcrossSources = (labelCounts.get(trimmed) ?? 0) > (sourceLabelCounts.get(`${rev.source}\0${trimmed}`) ?? 0)
    const accessibleName = collides
      ? withDate
      : sharesLabelAcrossSources
        ? t('history.labelWithSource', { label, source: sourceLabelOf(rev.source) })
        : label
    const kindBadge = rev.localKind === 'automatic'
      ? t('history.badgeAutomatic')
      : rev.localKind === 'backup'
        ? t('history.badgeBackup')
        : null
    out.set(rev.id, { label, date, accessibleName, withDate, kindBadge, collides })
  }
  return out
}

/**
 * Returns the route-to-edit message key for the reader's current screen, or null when the reader
 * is not view-only or editing is unavailable (presenting or stale tab).
 */
export function editRouteMessageKey(state: {
  viewOnly: boolean
  presenting: boolean
  staleTab: boolean
  phone: boolean
  overviewOpen: boolean
}): MessageKey | null {
  if (!viewOnlyChrome(state) || state.presenting || state.staleTab) return null
  if (state.phone) return state.overviewOpen ? 'history.editRoute.phoneOverview' : 'history.editRoute.phoneCanvas'
  return state.overviewOpen ? 'history.editRoute.desktopOverview' : 'history.editRoute.desktopCanvas'
}

/**
 * Returns the message key explaining what to do when only one revision is shown.
 * Never instructs the reader to pick two versions when fewer than two exist.
 */
export function singleVersionHintKey(state: {
  teamStatus: TimelineTeamStatus
  editable: boolean
  awayFromPresent: boolean
  viewOnly: boolean
  presenting: boolean
  staleTab: boolean
}): MessageKey {
  if (state.teamStatus === 'loading') return 'history.single.loading'
  if (state.teamStatus === 'error' || state.teamStatus === 'signed-out') return 'history.single.publishedUnknown'
  if (state.editable && !state.awayFromPresent) return 'history.single.editable'
  if (viewOnlyChrome(state) && !state.presenting && !state.staleTab) return 'history.single.viewOnly'
  return 'history.single.unavailable'
}

/** The parts of a diagram that `restoreEffectText` names on their own, plus the file format version. */
const REPORTED: ReadonlySet<string> = new Set([
  'version', 'nodes', 'edges', 'layout', 'edgeLayout', 'comments', 'dismissed', 'dismissalNotes', 'checked',
  'reviewBaseline', 'enabledRules', 'decisionBindings', 'policyRecords', 'decisions', 'policies', 'flows',
])

/** What the comparison counts in a block and in a connection that both copies have. The rest is "other details". */
const COUNTED_IN_BLOCK: ReadonlySet<string> = new Set(['name', 'type', 'props', 'notes', 'layer', 'about'])
const COUNTED_IN_CONNECTION: ReadonlySet<string> = new Set(['from', 'to', 'label', 'props'])

/** A detail that was never set and one that is set to nothing are the same to a person. */
const settled = (value: unknown): unknown =>
  value === undefined || value === null || value === '' || (typeof value === 'object' && Object.keys(value).length === 0) ? null : value

/** Whether a block or connection in both lists differs in a detail that is not in `counted`. */
function uncountedDetailDiffers(before: readonly { id: string }[], after: readonly { id: string }[], counted: ReadonlySet<string>): boolean {
  const earlier = new Map(before.map((item) => [item.id, item]))
  const uncounted = (item: object) => Object.fromEntries(Object.entries(item).flatMap(([key, value]) => (counted.has(key) ? [] : [[key, settled(value)]])))
  return after.some((item) => {
    const was = earlier.get(item.id)
    if (was === undefined) return false
    const [one, other] = [uncounted(was), uncounted(item)]
    return [...new Set([...Object.keys(one), ...Object.keys(other)])].some((key) => !sameValue(one[key] ?? null, other[key] ?? null))
  })
}

/**
 * What restoring `snapshot` does to the current copy, in a few words. Compared from the current copy to the snapshot, so
 * a block added since counts as removed. A difference with no words of its own is reported as "other details".
 */
export function restoreEffectText(current: Model, snapshot: Model, t: Translate): string {
  const comparison = diffTimelineRevisions(current, snapshot, current)
  const differs = (key: keyof Model) => !sameValue(settled(current[key]), settled(snapshot[key]))
  const parts = comparison.summaryText === NO_STRUCTURAL_CHANGES ? [] : [comparison.summaryText]
  if (differs('flows')) parts.push(t('history.restore.flowsChanged'))
  if (differs('decisions')) parts.push(t('history.restore.decisionsChanged'))
  if (differs('policies')) parts.push(t('history.restore.policiesChanged'))
  const keys = [...new Set([...Object.keys(current), ...Object.keys(snapshot)])] as (keyof Model)[]
  const unnamed = keys.filter((key) => (parts.length === 0 || !REPORTED.has(String(key))) && differs(key))
  const detailDiffers = uncountedDetailDiffers(current.nodes, snapshot.nodes, COUNTED_IN_BLOCK) ||
    uncountedDetailDiffers(current.edges, snapshot.edges, COUNTED_IN_CONNECTION)
  if (unnamed.length > 0 || detailDiffers) parts.push(t('history.restore.otherChanged'))
  return parts.length > 0 ? parts.join(', ') : t('history.restore.nothingChanges')
}
