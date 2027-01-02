import { cleanConcerns } from './concerns.ts'
import type { Concern } from './concerns.ts'
import { cleanDecisions } from './decisions.ts'
import { targetOf } from './defaults.ts'
import { flowsOf } from './flows.ts'
import { overviewOf } from './overview.ts'
import { cleanRequirementExcerpts } from './requirementExcerpts.ts'
import type { Comment, Decision, Model, RequirementExcerpt } from './types.ts'
import type { PackManifest } from '../packs/types.ts'
import { freshnessOf, freshnessWords } from '../io/freshness.ts'

/*
 * The review briefing (issue #1551): what a reviewer asks about a drawing, assembled from the
 * records the file already carries — what it is, what it must satisfy, what is settled, what is
 * open, and how it behaves. Read-only: nothing here writes the model or fetches anything.
 */

/** A decision and the block or connection it was about, by name where that thing still exists. */
export type BriefingDecision = {
  decision: Decision
  targetName: string | null
  /** The decision this one replaced, when it is still in the file; superseded ones stay beneath their successor. */
  supersedes?: BriefingDecision
}

export type BriefingJourney = { label: string; flowId: string; flowName: string | null }
export type BriefingPutAside = { key: string; target: string; targetName: string | null; note?: string }

export type ReviewBriefing = {
  purpose?: string
  journeys: BriefingJourney[]
  freshness: string[]
  requirements: RequirementExcerpt[]
  decisions: BriefingDecision[]
  putAside: BriefingPutAside[]
  unresolvedConcerns: Concern[]
  comments: Comment[]
  flows: { id: string; name: string }[]
}

/** The name of a block or connection, or the drawing itself left unnamed here, or null when the target is gone. */
function targetNameOf(model: Model, target: string): string | null {
  if (target === 'diagram') return null
  const nodes = Array.isArray(model.nodes) ? model.nodes : []
  const node = nodes.find((one) => one?.id === target)
  if (node) return typeof node.name === 'string' ? node.name : node.id
  const edges = Array.isArray(model.edges) ? model.edges : []
  const edge = edges.find((one) => one?.id === target)
  if (!edge) return null
  const from = nodes.find((one) => one?.id === edge.from)?.name ?? edge.from
  const to = nodes.find((one) => one?.id === edge.to)?.name ?? edge.to
  return `${from} → ${to}`
}

/**
 * Dismissal notes are kept by question key (`pack:rule:severity:why:suggestion`); a dismissed finding is `rule:target`.
 * Only the rule joins them, so where one rule's questions carry different reasons the file does not say which block each
 * belongs to: none is shown rather than the wrong one, and the row says no reason is shown here. A lone reason is shown on
 * each block the rule was put aside on, though it may have been recorded on a sibling question the file no longer names —
 * the key a dismissal is kept under cannot say, and hiding every reason for that would lose the ordinary single-question case.
 */
function putAsideOf(model: Model): BriefingPutAside[] {
  const stored = model.dismissalNotes
  const notes = stored !== null && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  const reasonsByRule = new Map<string, Set<string>>()
  for (const [key, value] of Object.entries(notes)) {
    if (typeof value !== 'string' || value.trim() === '') continue
    const parts = key.split(':')
    const ruleId = parts.length >= 3 ? parts[1] : undefined
    if (ruleId === undefined) continue
    const reasons = reasonsByRule.get(ruleId) ?? new Set<string>()
    reasons.add(value.trim())
    reasonsByRule.set(ruleId, reasons)
  }
  const noteByRule = new Map<string, string>()
  for (const [ruleId, reasons] of reasonsByRule) if (reasons.size === 1) noteByRule.set(ruleId, [...reasons][0]!)
  const dismissed = Array.isArray(model.dismissed) ? model.dismissed.filter((one): one is string => typeof one === 'string') : []
  return dismissed.map((key) => {
    const ruleId = key.includes(':') ? key.slice(0, key.indexOf(':')) : key
    const target = targetOf(key)
    const note = noteByRule.get(ruleId)
    const entry: BriefingPutAside = { key, target, targetName: targetNameOf(model, target) }
    if (note !== undefined) entry.note = note
    return entry
  })
}

function briefingDecisionsOf(model: Model): BriefingDecision[] {
  const all = cleanDecisions(model.decisions) ?? []
  const accepted = all.filter((one) => one.status !== 'superseded')
  const superseded = all.filter((one) => one.status === 'superseded')
  const byId = new Map(superseded.map((one) => [one.id, one]))
  const nested = new Set<string>()
  const build = (decision: Decision, seen: Set<string>): BriefingDecision => {
    const entry: BriefingDecision = { decision, targetName: targetNameOf(model, decision.target) }
    const oldId = decision.supersedes
    if (oldId !== undefined && !seen.has(oldId)) {
      const old = byId.get(oldId)
      if (old !== undefined) {
        nested.add(old.id)
        entry.supersedes = build(old, new Set(seen).add(old.id))
      }
    }
    return entry
  }
  const decisions = accepted.map((one) => build(one, new Set([one.id])))
  for (const old of superseded) if (!nested.has(old.id)) decisions.push(build(old, new Set([old.id])))
  return decisions
}

function requirementsOf(model: Model): RequirementExcerpt[] {
  const existing = new Set<string>(['diagram'])
  for (const node of Array.isArray(model.nodes) ? model.nodes : []) if (typeof node?.id === 'string') existing.add(node.id)
  const seen = new Set<string>()
  const out: RequirementExcerpt[] = []
  for (const one of cleanRequirementExcerpts(model.requirements) ?? []) {
    if (seen.has(one.id) || !one.targets.some((target) => existing.has(target))) continue
    seen.add(one.id)
    out.push(one)
  }
  return out
}

/** The whole briefing of one drawing, from the records it carries. Freshness asks the packs so change counts are the review's own. */
export function reviewBriefingOf(model: Model, packs: readonly PackManifest[] = []): ReviewBriefing {
  const meta = overviewOf(model)
  const flows = flowsOf(model)
  const fresh = freshnessOf(model, packs)
  const freshness = fresh.reviewed === 'never' && fresh.deployment === undefined && !fresh.comparisonUnavailable && !fresh.baselineUnreadable
    ? []
    : freshnessWords(fresh)
  const comments = (Array.isArray(model.comments) ? model.comments : [])
    .filter((one): one is Comment => one !== null && typeof one === 'object' && typeof one.at === 'string')
    .toSorted((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  return {
    purpose: meta?.purpose,
    journeys: (meta?.journeys ?? []).map((ref) => {
      const flow = flows.find((one) => one.id === ref.flow)
      return { label: flow?.name ?? ref.flow, flowId: ref.flow, flowName: flow?.name ?? null }
    }),
    freshness,
    requirements: requirementsOf(model),
    decisions: briefingDecisionsOf(model),
    putAside: putAsideOf(model),
    unresolvedConcerns: (cleanConcerns(model.concerns, []) ?? []).filter((one) => one.status !== 'Resolved'),
    comments,
    flows: flows.map((flow) => ({ id: flow.id, name: flow.name })),
  }
}
