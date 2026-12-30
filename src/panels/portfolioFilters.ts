import { blockerWords, type ReviewCounts } from '../io/reviewCounts.ts'
import { plural } from '../model/summary.ts'

export const CAPACITY_FLAGS = new Set(['More instances needed', 'No recorded services', 'Unknown service load'])

export type FollowUpGroup = { label: string; options: string[] }

const REVIEW_GROUP = {
  label: 'Review & ownership',
  flags: [
    'Blocking findings',
    'Review due or changed',
    'No owner',
    'Deployment differences',
    'Missing or partial deployment',
    'Incomplete scan',
    'Set aside',
  ],
}

const POLICY_GROUP = {
  label: 'Policy & controls',
  flags: [
    'No applied policy',
    'Open policy findings',
    'Control review overdue',
    'Control owner missing',
    'Control review date missing',
    'Evidence request missing',
    'Policy definition conflict',
    'Multiple policy versions',
    'Active policy exception',
    'Expired policy exception',
    'Decision needs review',
    'Conflicting or stale evidence',
    'Detached or unreadable record',
  ],
}

const TASK_GROUP = {
  label: 'Discussion follow-ups',
  flags: ['Open follow-ups', 'Overdue follow-ups', 'Follow-ups unavailable'],
}

const VERSION_REVIEW_GROUP = {
  label: 'Version approvals',
  flags: [
    'Version review pending',
    'Version review requested changes',
    'Version review not requested',
    'Version review unavailable',
    'Version newer than approval',
    'Reviewer access missing',
  ],
}

const CAPACITY_GROUP = {
  label: 'Peak traffic',
  flags: ['More instances needed', 'No recorded services', 'Unknown service load'],
}

const ORDERED_GROUPS = [REVIEW_GROUP, POLICY_GROUP, TASK_GROUP, VERSION_REVIEW_GROUP, CAPACITY_GROUP]

/** Concise plain-language explanation shown when a specific follow-up filter is selected. */
export const FOLLOW_UP_NOTES: Readonly<Record<string, string>> = {
  'Blocking findings': 'Diagrams with proven or unverified invariant blockers (including answered or set-aside findings).',
  'Review due or changed': 'Last review is missing, invalid, over 90 days old, changed since review, or has no comparison baseline.',
  'No owner': 'System root does not name an owner.',
  'Deployment differences': 'Recorded deployment snapshot has unresolved differences from the diagram.',
  'Missing or partial deployment': 'No deployment snapshot is recorded, or the latest snapshot is partial.',
  'Incomplete scan': 'Some drawings had missing packs, unreadable records or warnings during the scan.',
  'Set aside': 'One or more findings were dismissed by a reviewer.',
  'No applied policy': 'At least one diagram has no applied policy.',
  'Open policy findings': 'Unanswered, non-dismissed findings from applied policies.',
  'Control review overdue': 'A policy check has a review date before today.',
  'Control owner missing': 'A policy check does not name an owner.',
  'Control review date missing': 'A policy check does not specify a review-by date.',
  'Evidence request missing': 'A policy check does not describe what evidence to collect.',
  'Policy definition conflict': 'Two diagrams reference the same policy ID and version with different definitions.',
  'Multiple policy versions': 'More than one version of the same policy appears across the scan.',
  'Active policy exception': 'A policy check has an exception that has not expired.',
  'Expired policy exception': 'A policy check exception is past its expiry date.',
  'Decision needs review': 'A policy decision is reopened, unclear or marked as needing changes.',
  'Conflicting or stale evidence': 'Recorded policy evidence is out of date or conflicts with another record.',
  'Detached or unreadable record': 'A saved policy record no longer matches a rule or could not be read.',
  'Open follow-ups': 'System has at least one open discussion task.',
  'Overdue follow-ups': 'System has an open discussion task past its due date.',
  'Follow-ups unavailable': 'Discussion tasks could not be read during this scan.',
  'Version review not requested': 'Published version has no approval request yet.',
  'Version review pending': 'Published version is waiting on reviewer decisions.',
  'Version review requested changes': 'A reviewer requested changes on the published version.',
  'Version review unavailable': 'Approval status could not be verified during this scan.',
  'Version newer than approval': 'Published version is newer than the last approved version.',
  'Reviewer access missing': 'An assigned reviewer no longer has access to the link.',
  'More instances needed': 'At least one service exceeds the target load per instance under the current scenario.',
  'No recorded services': 'System has no service blocks recorded for capacity sizing.',
  'Unknown service load': 'At least one service is missing confirmed load or instance counts.',
}

/** Group available portfolio flag keys into optgroups matching the active mode and loaded data. */
export function groupFollowUpOptions(
  keys: readonly string[],
  options: { planning: boolean; hasTasks: boolean; hasReviews: boolean },
): FollowUpGroup[] {
  const allowed = new Set(keys)
  const used = new Set<string>()
  const groups: FollowUpGroup[] = []
  for (const group of ORDERED_GROUPS) {
    if (group === TASK_GROUP && !options.hasTasks) continue
    if (group === VERSION_REVIEW_GROUP && !options.hasReviews) continue
    if (group === CAPACITY_GROUP && !options.planning) continue
    const optionsInGroup = group.flags.filter(flag => allowed.has(flag))
    if (optionsInGroup.length) {
      for (const flag of optionsInGroup) used.add(flag)
      groups.push({ label: group.label, options: optionsInGroup })
    }
  }
  const hidden = new Set([
    ...(!options.hasTasks ? TASK_GROUP.flags : []),
    ...(!options.hasReviews ? VERSION_REVIEW_GROUP.flags : []),
    ...(!options.planning ? CAPACITY_GROUP.flags : []),
  ])
  const rest = [...allowed].filter(flag => !used.has(flag) && !hidden.has(flag))
  if (rest.length) groups.push({ label: 'Other', options: rest })
  return groups
}

/** Return the CI blocker phrase only when at least one proven or unverified blocker exists. */
export function blockerSummary(counts: Pick<ReviewCounts, 'proven' | 'unverified'>): string {
  return counts.proven + counts.unverified > 0 ? `CI blockers · ${blockerWords(counts)}` : ''
}

export function reviewNeedLabel(count: number): string {
  return count === 1 ? 'needs review' : 'need review'
}

export function portfolioScopeLabel(workspace: boolean, total: number): string {
  return workspace ? (total === 1 ? 'link' : 'links') : (total === 1 ? 'system' : 'systems')
}

export function appliedPolicyOptionLabel(
  policy: { name: string; id: string; version: string; diagrams: number; conflict?: boolean },
  totalDiagrams: number,
): string {
  const conflict = policy.conflict ? ' · conflicting definitions' : ''
  return `${policy.name} · ${policy.id} v${policy.version} · ${policy.diagrams}/${plural(totalDiagrams, 'diagram')}${conflict}`
}

export function maintenanceScopeNote(workspace: boolean): string {
  return workspace
    ? 'Covers scanned workspace links, including blockers, policies, controls, approvals and missing or partial deployment records. Library → Needs attention covers local copies and expiring share links.'
    : 'Covers local systems, including blockers, policies, controls and missing or partial deployment records. Library → Needs attention also checks expiring share links.'
}

export function portfolioExportNote(
  planning: boolean,
  factor: number,
  lastTarget: number,
): string {
  const includePlan = planning || factor !== 1 || lastTarget !== 100
  const plan = includePlan ? ` and the last valid plan (${factor}×, target ${lastTarget} req/s per instance)` : ''
  return `JSON includes owner and service names${plan}. Blockers include answered and set-aside findings.`
}
