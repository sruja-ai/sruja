import { safeHref } from '../model/about.ts'
import type { Decision, Model } from '../model/types.ts'
import { diffDesigns, sameValue } from './compare.ts'
import type { DesignDiff, Landing } from './compare.ts'
import type { ImportResult } from './parseDrawing.ts'
import { comparisonUnavailableOf, readSnapshot, reviewBaselineOf } from './reviewDelta.ts'
import type { TeamVersionInfo } from './share.ts'

/** Where a milestone in the architecture timeline came from. */
export type TimelineSource = 'current' | 'review-baseline' | 'team-version'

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
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/
const OFFSET_WITHOUT_COLON = /([+-]\d{2})(\d{2})$/

/** Parses an ISO date or timestamp strictly, returning epoch ms or null for malformed values. */
export function parseTimelineDate(at: string | null | undefined): number | null {
  if (!at) return null
  const match = ISO_DATE.exec(at)
  if (!match) return null
  const [year, month, day] = match.slice(1, 4).map(Number) as [number, number, number]
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return null
  const parsed = Date.parse(at.replace(OFFSET_WITHOUT_COLON, '$1:$2'))
  return Number.isNaN(parsed) ? null : parsed
}

/** Formats a recorded ISO date/timestamp for human display without leaking raw ISO strings. */
export function formatTimelineDate(at: string | null | undefined): string {
  const ms = parseTimelineDate(at)
  if (ms === null || !at) return 'Date unavailable'
  const hasTime = at.includes('T')
  return hasTime
    ? new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** Human label for a revision's source. */
export function sourceLabelOf(source: TimelineSource): string {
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
    const aMs = parseTimelineDate(a.at)
    const bMs = parseTimelineDate(b.at)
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

function hasBlockSettingsChange(prev: Model['nodes'][number], next: Model['nodes'][number]): boolean {
  return (
    !sameValue(prev.props ?? {}, next.props ?? {}) ||
    (prev.notes ?? '') !== (next.notes ?? '') ||
    (prev.layer ?? '') !== (next.layer ?? '') ||
    !sameValue(prev.about ?? null, next.about ?? null)
  )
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

/**
 * Compares two revision models and links recorded decisions whose targets changed or apply to the
 * whole diagram. Pure; never infers architectural events that are not present in either revision.
 */
export function diffTimelineRevisions(
  before: Model,
  after: Model,
  currentModel: Model,
  recordedDecisions: readonly Decision[] = collectTimelineDecisions(before, after, currentModel),
): TimelineDiffResult {
  const diff = diffDesigns(before, after)
  const beforeNames = new Map(before.nodes.map((node) => [node.id, node.name]))
  const afterNames = new Map(after.nodes.map((node) => [node.id, node.name]))
  const beforeNodes = new Map(before.nodes.map((node) => [node.id, node]))
  const beforeEdges = new Map(before.edges.map((edge) => [edge.id, edge]))
  const edgeLabel = (names: ReadonlyMap<string, string>, from: string, to: string, label?: string) =>
    `${names.get(from) ?? from} → ${names.get(to) ?? to}${label ? ` (${label})` : ''}`

  // diffDesigns ignores block type changes, settings edits on renamed blocks, and connection endpoint moves.
  const changedBlockIds = new Set(diff.blocksChanged.map(({ after: next }) => next.id))
  const extraBlockChanges: TimelineChangeItem[] = []
  for (const next of after.nodes) {
    const prev = beforeNodes.get(next.id)
    if (!prev || changedBlockIds.has(next.id)) continue
    const typeChanged = prev.type !== next.type
    const settingsChanged = hasBlockSettingsChange(prev, next)
    if (!typeChanged && !settingsChanged) continue
    const detail = typeChanged && settingsChanged
      ? `${prev.type} → ${next.type}; settings changed`
      : typeChanged
        ? `${prev.type} → ${next.type}`
        : 'settings changed'
    extraBlockChanges.push({ id: next.id, targetType: 'block', kind: 'changed', name: next.name, detail })
  }

  const changedEdgeIds = new Set(diff.connectionsChanged.map(({ after: next }) => next.id))
  const changedConnectionItems: TimelineChangeItem[] = diff.connectionsChanged.map(({ before: prev, after: next }) => {
    const endpointsMoved = prev.from !== next.from || prev.to !== next.to
    return {
      id: next.id,
      targetType: 'connection',
      kind: 'changed',
      name: edgeLabel(afterNames, next.from, next.to, next.label),
      ...(endpointsMoved ? { detail: `${edgeLabel(beforeNames, prev.from, prev.to)} → ${edgeLabel(afterNames, next.from, next.to)}` } : {}),
    }
  })
  for (const next of after.edges) {
    const prev = beforeEdges.get(next.id)
    if (!prev || changedEdgeIds.has(next.id)) continue
    if (prev.from === next.from && prev.to === next.to) continue
    changedConnectionItems.push({
      id: next.id,
      targetType: 'connection',
      kind: 'changed',
      name: edgeLabel(afterNames, next.from, next.to, next.label),
      detail: `${edgeLabel(beforeNames, prev.from, prev.to)} → ${edgeLabel(afterNames, next.from, next.to)}`,
    })
  }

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
    ...diff.blocksChanged.map(({ after: next }) => ({
      id: next.id,
      targetType: 'block' as const,
      kind: 'changed' as const,
      name: next.name,
    })),
    ...extraBlockChanges,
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
    changed: diff.blocksChanged.length + extraBlockChanges.length + changedConnectionItems.length,
  }

  const parts: string[] = []
  if (counts.added > 0) parts.push(`${counts.added} added`)
  if (counts.removed > 0) parts.push(`${counts.removed} removed`)
  if (counts.renamed > 0) parts.push(`${counts.renamed} renamed`)
  if (counts.changed > 0) parts.push(`${counts.changed} changed`)
  const summaryText = parts.length === 0 ? 'No structural changes between these revisions.' : parts.join(', ')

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

  return { diff, items, counts, summaryText, decisions }
}
