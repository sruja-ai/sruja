import { parseIsoDate } from '../model/isoDate.ts'
import { safeHref } from '../model/about.ts'
import type { Decision, Model } from '../model/types.ts'
import { changedKeysOfBlock, diffDesigns, endsMoved, sameValue } from './designDiff.ts'
import type { DesignDiff, Landing } from './designDiff.ts'
import type { ImportResult } from './parseDrawing.ts'
import { comparisonUnavailableOf, readSnapshot, reviewBaselineOf } from './reviewDelta.ts'
import type { TeamVersionInfo } from './share.ts'
import { policyChanges } from './policyBaseline.ts'
import { decisionHistory, type DecisionChange } from './decisionHistory.ts'

/** Where a milestone in the architecture timeline came from. */
export type TimelineSource = 'local' | 'current' | 'review-baseline' | 'team-version'

/** What the milestone covers: the single open diagram or the published team link. */
export type TimelineScope = 'diagram' | 'team-link'

/** One dated milestone on the architecture timeline, backed by an existing saved or published record. */
export type TimelineRevision = {
  id: string
  source: TimelineSource
  scope: TimelineScope
  label: string
  /** ISO date or timestamp when recorded; null when unavailable. */
  at: string | null
  /** Human author or publisher name when recorded. */
  by?: string
  /** Optional note from the publisher or check. */
  note?: string
  /** Pre-recorded summary lines from a published team version. */
  summaryLines: string[]
  /** Structural model when already loaded locally (current copy or review baseline). */
  model?: Model
  /** Team version metadata for fetching or opening a published revision. */
  teamVersion?: { n: number; share: string; landing?: Landing }
  /** In-memory kind for a local browser version (never alters saved format). */
  localKind?: 'named' | 'automatic' | 'backup'
  /** True when the revision can be opened directly on the canvas. */
  openable: boolean
}

export type TimelineChangeKind = 'added' | 'removed' | 'renamed' | 'changed'

export type TimelineChangeItem = {
  id: string
  targetType: 'block' | 'connection'
  kind: TimelineChangeKind
  name: string
  detail?: string
}

export type TimelineDecisionLink = {
  id: string
  target: string
  targetName: string
  statement: string
  status: Decision['status']
  date?: string
  href: string | null
  /** True when the decision's target exists in the open diagram so it can be selected on canvas. */
  selectable: boolean
}

export type TimelineDiffResult = {
  diff: DesignDiff
  items: TimelineChangeItem[]
  counts: {
    added: number
    removed: number
    renamed: number
    changed: number
  }
  summaryText: string
  decisions: TimelineDecisionLink[]
  decisionChanges: DecisionChange[] | null
  policyChanges: string[]
}

export { parseIsoDate as parseTimelineDate } from '../model/isoDate.ts'

/** Formats a recorded ISO date/timestamp for human display without leaking raw ISO strings. */
export function formatTimelineDate(at: string | null | undefined): string {
  const ms = parseIsoDate(at)
  if (ms === null || !at) return 'Date unavailable'
  const hasTime = at.includes('T')
  return hasTime
    ? new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** Human label for a revision's source. */
export function sourceLabelOf(source: TimelineSource): string {
  if (source === 'local') return 'This browser'
  if (source === 'current') return 'Current copy'
  if (source === 'review-baseline') return 'Review baseline'
  return 'Team version'
}

/** Human label for a revision's scope. */
export function scopeLabelOf(scope: TimelineScope): string {
  return scope === 'team-link' ? 'Team link' : 'This diagram'
}

/** Builds local revisions from the open diagram and its review baseline when one exists. */
export function buildLocalRevisions(
  model: Model,
  diagramUpdatedAt?: string | null,
): { revisions: TimelineRevision[]; legacyCheckedWithoutBaseline: boolean; baselineSnapshotUnavailable: boolean } {
  const revisions: TimelineRevision[] = [
    {
      id: 'current',
      source: 'current',
      scope: 'diagram',
      label: 'Current working copy',
      at: diagramUpdatedAt ?? null,
      summaryLines: [],
      model,
      openable: true,
    },
  ]

  const baseline = reviewBaselineOf(model)
  const snapshotModel = baseline ? readSnapshot(baseline.snapshot, model) : undefined
  if (baseline && snapshotModel) {
    revisions.push({
      id: 'review-baseline',
      source: 'review-baseline',
      scope: 'diagram',
      label: 'Last reviewed baseline',
      at: baseline.at,
      by: baseline.by,
      summaryLines: [],
      model: snapshotModel,
      openable: false,
    })
  }

  return {
    revisions,
    legacyCheckedWithoutBaseline: comparisonUnavailableOf(model),
    baselineSnapshotUnavailable: baseline !== undefined && snapshotModel === undefined,
  }
}

/** Converts published team version metadata into timeline milestones without fabricating missing data. */
export function buildTeamRevisions(share: string, versions: readonly TeamVersionInfo[]): TimelineRevision[] {
  return versions.map((version) => ({
    id: `team:${version.n}`,
    source: 'team-version',
    scope: 'team-link',
    label: `Version ${version.n}`,
    at: version.publishedAt || null,
    by: version.publishedBy || undefined,
    note: version.note || undefined,
    summaryLines: version.summary.split('\n').filter((line) => line.trim() !== ''),
    teamVersion: { n: version.n, share, ...(version.landing ? { landing: version.landing } : {}) },
    openable: true,
  }))
}

/** Orders revisions newest-first: Current copy first, then dated milestones newest-first, undated last. */
export function mergeTimelineRevisions(
  local: readonly TimelineRevision[],
  team: readonly TimelineRevision[],
): TimelineRevision[] {
  const current = local.filter((one) => one.source === 'current')
  const past = [...local.filter((one) => one.source !== 'current'), ...team]
  past.sort((a, b) => {
    const aMs = parseIsoDate(a.at)
    const bMs = parseIsoDate(b.at)
    if (aMs !== null && bMs !== null && aMs !== bMs) return bMs - aMs
    if (aMs !== null && bMs === null) return -1
    if (aMs === null && bMs !== null) return 1
    const aNum = a.teamVersion?.n ?? -1
    const bNum = b.teamVersion?.n ?? -1
    return bNum - aNum
  })
  return [...current, ...past]
}

/** Extracts the matching diagram model from a parsed team version import. */
export function extractDiagramModel(result: Extract<ImportResult, { ok: true }>, openId: string): { model: Model; matchedId: boolean } {
  if (result.id === openId) return { model: result.model, matchedId: true }
  const match = result.others.find((other) => other.id === openId)
  if (match) return { model: match.model, matchedId: true }
  return { model: result.model, matchedId: false }
}

export type TimelineTeamStatus = 'idle' | 'loading' | 'signed-out' | 'ready' | 'error'

/**
 * Combines decisions from the compared revisions and the open diagram, deduplicated by id.
 * Prefers `after`, then `before`, then `current` so removals keep their recorded ADRs.
 */
export function collectTimelineDecisions(
  before: Model,
  after: Model,
  current: Model,
): Decision[] {
  const byId = new Map<string, Decision>()
  for (const list of [after.decisions, before.decisions, current.decisions]) {
    for (const decision of list ?? []) {
      if (!byId.has(decision.id)) byId.set(decision.id, decision)
    }
  }
  return [...byId.values()]
}

/** True only when there are no earlier revisions and no history source is pending, unavailable, or unreadable. */
export function isConfirmedEmptyHistory(
  revisionCount: number,
  state: {
    teamStatus: TimelineTeamStatus
    legacyCheckedWithoutBaseline: boolean
    baselineSnapshotUnavailable: boolean
  },
): boolean {
  if (revisionCount > 1) return false
  if (state.teamStatus !== 'idle' && state.teamStatus !== 'ready') return false
  return !state.legacyCheckedWithoutBaseline && !state.baselineSnapshotUnavailable
}

/** The summary of a comparison that found nothing it reports. */
export const NO_STRUCTURAL_CHANGES = 'No structural changes between these revisions.'

/**
 * Compares two revision models and links recorded decisions whose targets changed or apply to the
 * whole diagram. Pure; never infers architectural events that are not present in either revision.
 */
export function diffTimelineRevisions(
  before: Model,
  after: Model,
  currentModel: Model,
  recordedDecisions: readonly Decision[] = collectTimelineDecisions(before, after, currentModel),
  baseline: 'before' | 'after' | null = null,
): TimelineDiffResult {
  const diff = diffDesigns(before, after)
  const beforeNames = new Map(before.nodes.map((node) => [node.id, node.name]))
  const afterNames = new Map(after.nodes.map((node) => [node.id, node.name]))
  const edgeLabel = (names: ReadonlyMap<string, string>, from: string, to: string, label?: string) =>
    `${names.get(from) ?? from} → ${names.get(to) ?? to}${label ? ` (${label})` : ''}`

  const changedBlockItems: TimelineChangeItem[] = diff.blocksChanged.map(({ before: prev, after: next }) => {
    const type = prev.type === next.type ? [] : [`${prev.type} → ${next.type}`]
    const settings = changedKeysOfBlock(prev, next).length > 0 ? ['settings changed'] : []
    return { id: next.id, targetType: 'block', kind: 'changed', name: next.name, detail: [...type, ...settings].join('; ') }
  })
  const changedConnectionItems: TimelineChangeItem[] = diff.connectionsChanged.map((pair) => {
    const name = edgeLabel(afterNames, pair.after.from, pair.after.to, pair.after.label)
    const detail = `${edgeLabel(beforeNames, pair.before.from, pair.before.to)} → ${edgeLabel(afterNames, pair.after.from, pair.after.to)}`
    return { id: pair.after.id, targetType: 'connection', kind: 'changed', name, ...(endsMoved(pair) ? { detail } : {}) }
  })

  const items: TimelineChangeItem[] = [
    ...diff.blocksAdded.map((node) => ({
      id: node.id,
      targetType: 'block' as const,
      kind: 'added' as const,
      name: node.name,
      detail: node.type,
    })),
    ...diff.blocksRemoved.map((node) => ({
      id: node.id,
      targetType: 'block' as const,
      kind: 'removed' as const,
      name: node.name,
      detail: node.type,
    })),
    ...diff.blocksRenamed.map(({ before: prev, after: next }) => ({
      id: next.id,
      targetType: 'block' as const,
      kind: 'renamed' as const,
      name: `${prev.name} → ${next.name}`,
    })),
    ...changedBlockItems,
    ...diff.connectionsAdded.map((edge) => ({
      id: edge.id,
      targetType: 'connection' as const,
      kind: 'added' as const,
      name: edgeLabel(afterNames, edge.from, edge.to, edge.label),
    })),
    ...diff.connectionsRemoved.map((edge) => ({
      id: edge.id,
      targetType: 'connection' as const,
      kind: 'removed' as const,
      name: edgeLabel(beforeNames, edge.from, edge.to, edge.label),
    })),
    ...changedConnectionItems,
  ]

  const counts = {
    added: diff.blocksAdded.length + diff.connectionsAdded.length,
    removed: diff.blocksRemoved.length + diff.connectionsRemoved.length,
    renamed: diff.blocksRenamed.length,
    changed: changedBlockItems.length + changedConnectionItems.length,
  }

  const parts: string[] = []
  if (counts.added > 0) parts.push(`${counts.added} added`)
  if (counts.removed > 0) parts.push(`${counts.removed} removed`)
  if (counts.renamed > 0) parts.push(`${counts.renamed} renamed`)
  if (counts.changed > 0) parts.push(`${counts.changed} changed`)
  const layoutChanged = baseline === null && (
    before.nodes.some((node) => {
      if (!afterNames.has(node.id)) return false
      const previous = before.layout[node.id]
      const next = after.layout[node.id]
      return previous !== undefined && next !== undefined && (
        previous.x !== next.x || previous.y !== next.y || previous.w !== next.w || previous.h !== next.h
      )
    }) ||
    !sameValue(before.edgeLayout ?? {}, after.edgeLayout ?? {})
  )
  if (layoutChanged) parts.push('Layout changed')
  const commentsChanged = baseline === null && !sameValue(before.comments ?? [], after.comments ?? [])
  if (commentsChanged) parts.push('Comments changed')
  const reviewRecordsChanged = baseline === null && (
    !sameValue(before.dismissed ?? [], after.dismissed ?? []) ||
    !sameValue(before.dismissalNotes ?? {}, after.dismissalNotes ?? {}) ||
    !sameValue(before.checked ?? null, after.checked ?? null) ||
    !sameValue(before.reviewBaseline ?? null, after.reviewBaseline ?? null) ||
    !sameValue(before.enabledRules ?? [], after.enabledRules ?? []) ||
    !sameValue(before.decisionBindings ?? null, after.decisionBindings ?? null) ||
    !sameValue(before.policyRecords ?? null, after.policyRecords ?? null)
  )
  if (reviewRecordsChanged) parts.push('Review records changed')
  const summaryText = parts.length === 0 ? NO_STRUCTURAL_CHANGES : parts.join(', ')

  const changedIds = new Set(items.map((item) => item.id))
  const currentIds = new Set([
    ...currentModel.nodes.map((node) => node.id),
    ...currentModel.edges.map((edge) => edge.id),
  ])
  const decisions: TimelineDecisionLink[] = recordedDecisions
    .filter((decision) => decision.target === 'diagram' || changedIds.has(decision.target))
    .map((decision) => {
      const targetName = decision.target === 'diagram'
        ? 'Whole diagram'
        : afterNames.get(decision.target) ?? beforeNames.get(decision.target) ?? decision.target
      return {
        id: decision.id,
        target: decision.target,
        targetName,
        statement: decision.statement,
        status: decision.status,
        date: decision.date,
        href: decision.link ? safeHref(decision.link) : null,
        selectable: decision.target !== 'diagram' && currentIds.has(decision.target),
      }
    })

  const decisionChanges = baseline === null ? decisionHistory(before, after) : null
  const policies = baseline === 'after' ? policyChanges(after, before, true) : policyChanges(before, after)
  return { diff, items, counts, summaryText, decisions, decisionChanges, policyChanges: policies }
}
