import { needsConfirmation } from '../model/evidence.ts'
import { isRecord } from '../model/guards.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import type { PackManifest } from '../packs/types.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { mergeFindings, presentationKey, runRules } from '../rules/engine.ts'
import { findingKey, retryBound, type Finding } from '../rules/types.ts'
import { compareDesigns } from './compare.ts'
import { shapeProblems } from './drawingLimits.ts'
import { decisionLaterTargetOf, lostRetryEvidenceTest } from './lostRetryEvidence.ts'
import type { EditScope } from './proposedChangeRequest.ts'
import { applyPatch } from './proposal.ts'
import { BLOCK_FIELDS, changedBetween, CONNECTION_FIELDS } from './proposalChange.ts'
import { markProposalEvidence } from './proposalEvidence.ts'
import { withStructuralGroup } from './proposalGroups.ts'
import { placeAdditions } from './proposalPlacement.ts'

export type ProposalItem = {
  label: string
  detail: string
  unverified: boolean
  manual?: boolean
  optional?: boolean
  /** The items that must be taken or declined together, such as every part of one reroute. */
  group?: string
}

export type ProposedChange = {
  base: Model
  source: string
  items: ProposalItem[]
  /** Paired with `items` by index: the operation `build` applies for each item. */
  operations: readonly Record<string, unknown>[]
  /** Why the proposer asked for the change, when it said. */
  reason?: string
  build: (selected: ReadonlySet<number>) => Model
}

export const allItems = (plan: ProposedChange) => new Set(plan.items.map((_, index) => index))

/** Same bytes as the standalone file download. The CLI hashes the file including its final newline. */
export async function draftRevision(base: Model) {
  const bytes = new TextEncoder().encode(JSON.stringify(base, null, 2) + '\n')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return 'sha256:' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function checkKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Unsupported edit. Only block and connection fields can change.')
}

const unknown = (value: unknown): boolean => value == null ||
  (typeof value === 'string' && /^(?:unknown|\?|tbd|unspecified)?$/i.test(value.trim())) ||
  (Array.isArray(value) && value.some(unknown)) || (isRecord(value) && Object.values(value).some(unknown))

const labelOf = (value: unknown) => value === undefined ? 'missing' : JSON.stringify(value)
type Entity = ModelNode | ModelEdge
type Target = 'block' | 'connection'
const list = (m: Model, target: Target): Entity[] => target === 'block' ? m.nodes : m.edges
const title = (item: Entity) => 'name' in item ? item.name : item.label || item.from + ' → ' + item.to
const fieldsOf = (target: Target) => target === 'block' ? BLOCK_FIELDS : CONNECTION_FIELDS

/** Project only editable entities, keeping the current diagram's policies, decisions and review records. */
export function diagramProposal(base: Model, other: Model, source: string, agent = false): ProposedChange {
  const items: ProposalItem[] = []
  const operations: Record<string, unknown>[] = []
  const changes = changedBetween(base, other)
  const byId = new Map<string, Entity>([...other.nodes, ...other.edges].map(entity => [entity.id, entity]))
  function imported(id: string, key: string) {
    const evidence = byId.get(id)?.evidence
    const entry = evidence?.[key] ?? evidence?.['']
    return { origin: entry && needsConfirmation(entry) ? 'inferred' as const : 'imported' as const, tool: 'compared diagram' }
  }
  function add(operation: Record<string, unknown>, item: ProposalItem) {
    operations.push(operation)
    items.push(item)
  }
  function collect(target: Target, added: string[], removed: string[], changed: { id: string; fields: string[] }[]) {
    const was = new Map(list(base, target).map(item => [item.id, item]))
    const now = new Map(list(other, target).map(item => [item.id, item]))
    for (const id of added) {
      const after = now.get(id)!
      const value = Object.fromEntries(Object.entries(after).filter(([key]) => ['id', 'props', ...fieldsOf(target)].includes(key)))
      add({ target, op: 'add', value }, {
        label: 'Add ' + title(after), detail: JSON.stringify(value),
        unverified: agent || unknown(value) || Object.values(after.evidence ?? {}).some(needsConfirmation),
        manual: true,
      })
    }
    for (const { id, fields } of changed) {
      const before = was.get(id)!
      const after = now.get(id)!
      for (const field of fields) {
        const prop = field.startsWith('props.')
        const key = prop ? field.slice(6) : field
        const get = (entity: Entity) => prop ? entity.props[key] : (entity as Record<string, unknown>)[key]
        const value = get(after)
        const evidence = after.evidence?.[prop ? key : ''] ?? after.evidence?.['']
        const edit = prop && value === undefined ? { removeProps: [key] } :
          { changes: prop ? { props: { [key]: value } } : { [key]: value } }
        add({ target, op: 'update', id, ...edit }, {
          label: title(before) + ' · ' + key,
          detail: labelOf(get(before)) + ' → ' + labelOf(value),
          unverified: agent || unknown(value) || !!(evidence && needsConfirmation(evidence)),
          manual: !prop && field !== 'name' && field !== 'label',
        })
      }
    }
    for (const id of removed) {
      add({ target, op: 'remove', id }, { label: 'Remove ' + title(was.get(id)!), detail: target + ' · ' + id, manual: true, unverified: agent })
    }
  }
  collect('block', changes.blocksAdded, changes.blocksRemoved, changes.blocksChanged)
  collect('connection', changes.connectionsAdded, changes.connectionsRemoved, changes.connectionsChanged)
  return withStructuralGroup({
    base, source, items, operations,
    build(selected) {
      const chosen = operations.filter((_, index) => selected.has(index))
      const next = applyPatch(base, { patchVersion: 1, operations: chosen })
      const marked = markProposalEvidence(base, next, agent ? undefined : imported) as Model
      // Keep uncertainty on individual added properties without trusting claims of confirmation.
      if (!agent) {
        const original = new Set([...base.nodes, ...base.edges].map(entity => entity.id))
        for (const entity of [...marked.nodes, ...marked.edges]) {
          if (original.has(entity.id)) continue
          for (const [key, entry] of Object.entries(byId.get(entity.id)?.evidence ?? {})) {
            if (key && Object.hasOwn(entity.props, key) && needsConfirmation(entry)) {
              entity.evidence = { ...entity.evidence, [key]: imported(entity.id, key) }
            }
          }
        }
      }
      return marked
    },
  })
}

/** A scoped request allows one update of one field of one target: anything else is refused, named by its operation. */
function checkScope(scope: EditScope, op: Record<string, unknown>, index: number): void {
  const propKey = scope.field.startsWith('props.') ? scope.field.slice('props.'.length) : undefined
  const key = propKey ?? scope.field
  const again = `Ask again for only an update of ${key} on the ${scope.target} "${scope.id}".`
  const at = `Operation ${index + 1}`
  if (op.op !== 'update' || op.target !== scope.target) throw new Error(`${at} is not an update of the ${scope.target} "${scope.id}". ${again}`)
  if (op.id !== scope.id) throw new Error(`${at} changes the ${scope.target} "${String(op.id)}" instead. ${again}`)
  if (op.changes !== undefined) {
    if (!isRecord(op.changes)) throw new Error(`${at} does not say its changes as an object. ${again}`)
    for (const changed of Object.keys(op.changes)) {
      if (propKey === undefined) {
        if (changed !== scope.field) throw new Error(`${at} changes "${changed}", outside the requested scope. ${again}`)
        continue
      }
      if (changed !== 'props') throw new Error(`${at} changes "${changed}", outside the requested scope. ${again}`)
      if (!isRecord(op.changes.props)) throw new Error(`${at} changes "props" without an object of values. ${again}`)
      for (const inner of Object.keys(op.changes.props)) {
        if (inner !== propKey) throw new Error(`${at} changes the property "${inner}", outside the requested scope. ${again}`)
      }
    }
  }
  if (op.removeProps !== undefined && (!Array.isArray(op.removeProps) || op.removeProps.length > 0)) {
    const removed = Array.isArray(op.removeProps) ? op.removeProps.map(String) : []
    if (propKey === undefined || !removed.every((one) => one === propKey)) {
      throw new Error(`${at} removes ${removed.length ? removed.map((one) => `"${one}"`).join(', ') : 'properties'} outside the requested scope. ${again}`)
    }
  }
}

/** A task can propose facts, never its own confirmation, a policy change or a decision. */
export async function handoffProposal(base: Model, input: unknown, browserRevision?: { model: Model; value: string }, scope?: EditScope): Promise<ProposedChange> {
  if (!isRecord(input) || typeof input.baseRevision !== 'string' || !isRecord(input.proposal)) {
    throw new Error('Supply baseRevision and a version 1 proposal patch.')
  }
  if ((browserRevision?.model !== base || input.baseRevision !== browserRevision.value) && input.baseRevision !== await draftRevision(base)) {
    throw new Error('Stale base revision. Export this draft and ask for a fresh proposal, then re-check.')
  }
  if (input.version !== undefined && input.version !== 1) throw new Error('Use a version 1 handoff.')
  const patch = input.proposal
  checkKeys(patch, ['patchVersion', 'operations'])
  if (patch.patchVersion !== 1 || !Array.isArray(patch.operations) || !patch.operations.length || patch.operations.length > 100 ||
      shapeProblems(patch).length || JSON.stringify(patch).length > 100_000) throw new Error('Use a version 1 patch with 1–100 operations and at most 100,000 characters.')
  const touched = new Set<string>()
  for (const [index, op] of patch.operations.entries()) {
    if (!isRecord(op) || (op.target !== 'block' && op.target !== 'connection')) throw new Error('Invalid target at operation ' + (index + 1))
    checkKeys(op, op.op === 'add' ? ['op', 'target', 'value'] : op.op === 'remove' ? ['op', 'target', 'id'] : ['op', 'target', 'id', 'changes', 'removeProps'])
    // A scoped request says what it allows before the shape of it is checked, so its refusal names the operation.
    if (scope) checkScope(scope, op, index)
    const add = op.op === 'add'
    const data = add ? op.value : op.changes
    if (isRecord(data)) checkKeys(data, [...(add ? ['id'] : []), 'props', ...fieldsOf(op.target)])
    const id = add && isRecord(data) ? data.id : op.id
    if (typeof id !== 'string' || touched.has(id)) throw new Error('Use one operation per block or connection id.')
    touched.add(id)
  }
  const next = applyPatch(base, patch)
  return diagramProposal(base, next, 'Agent proposal', true)
}

/** Refuses a plan whose complete patch has shape or schema errors, while letting warnings (such as a recorded step on a removed connection) reach the review panel. */
export async function assertValidPatch(plan: ProposedChange, packs: readonly PackManifest[]): Promise<void> {
  const next = placeAdditions(plan.base, plan.build(allItems(plan)))
  const problems = shapeProblems(next)
  if (problems.length) throw new Error(problems[0])
  const read = await parseModel(next, packs)
  if (!read.ok) throw new Error(read.errors.join(' · '))
}

export async function checkedDraft(plan: ProposedChange, selected: ReadonlySet<number>, packs: readonly PackManifest[]) {
  // An added block gets its place before validation, which would otherwise stand it in a column at the right.
  const next = placeAdditions(plan.base, plan.build(selected))
  const problems = shapeProblems(next)
  if (problems.length) throw new Error(problems[0])
  const read = await parseModel(next, packs)
  if (!read.ok) throw new Error(read.errors.join(' · '))
  if (read.warnings.length) throw new Error(read.warnings.join(' · '))
  // Validation keeps the positions set above and completes the rest. Preserve unrelated records byte for byte.
  return { ...next, nodes: read.model.nodes, edges: read.model.edges, layout: read.model.layout }
}

export function worse(before: Finding, after: Finding) {
  const rank = { info: 0, warn: 1, high: 2 }
  return rank[after.severity] > rank[before.severity] ||
    // Only two invariants have an outcome to compare: an advisory has none, so a question that turns from one into the other is read by its severity alone.
    (before.kind === 'invariant' && after.kind === 'invariant' && after.outcome !== before.outcome) ||
    (after[retryBound]?.calls ?? 0) > (before[retryBound]?.calls ?? 0) ||
    (after[retryBound]?.unconfirmed === true && before[retryBound]?.unconfirmed !== true)
}

/** What a finding is matched by between two snapshots: the pack and rule that ask, the block or connection asked about, and the property. */
export function matchKeyOf(f: Finding, target: string | null): string {
  return JSON.stringify([f.packId, f.ruleId, target, f.propertyKey])
}

/** Match key that also pins a bound decision finding to its decision and database, so retargets and replacements compare consistently. */
export function decisionMatchKeyOf(f: Finding, target: string | null): string {
  if (f.decisionBinding === undefined) return matchKeyOf(f, target)
  return JSON.stringify([f.packId, f.ruleId, f.decisionBinding.decisionId, f.decisionBinding.databaseId, target, f.propertyKey])
}

/**
 * The findings of `nextFindings` that are added and those that are worse, matched against `baseFindings` by `keyOf`.
 * A finding of the base is keyed by the target `laterTarget` gives it in the later snapshot, so a connection an import
 * numbered afresh is still the same one; a finding of the next list by its own target. Each previous finding can
 * account for only one current finding.
 */
export function matchedFindings(
  baseFindings: readonly Finding[],
  nextFindings: readonly Finding[],
  keyOf: (finding: Finding, target: string | null) => string,
  laterTarget: (finding: Finding) => string | null,
): { settled: Finding[]; added: Finding[]; worsened: Finding[] } {
  const previous = new Map<string, Finding[]>()
  for (const f of baseFindings) {
    const id = keyOf(f, laterTarget(f))
    const bucket = previous.get(id) ?? []
    bucket.push(f)
    previous.set(id, bucket)
  }
  const settled: Finding[] = []
  const added: Finding[] = []
  const worsened: Finding[] = []
  for (const f of nextFindings) {
    const old = previous.get(keyOf(f, f.targetId))
    if (!old?.length) added.push(f)
    else {
      // Each previous finding can account for only one current finding.
      const same = old.findIndex(before => !worse(before, f) && !worse(f, before))
      const at = same >= 0 ? same : old.findIndex(before => !worse(before, f))
      if (at < 0) {
        worsened.push(f)
        old.splice(0, 1)
      } else {
        const [before] = old.splice(at, 1)
        if (same < 0 && before !== undefined && worse(f, before)) settled.push(before)
      }
    }
  }
  for (const remaining of previous.values()) settled.push(...remaining)
  return { settled, added, worsened }
}

/** Decision ids that are still unresolved or violated in `draft`, so a settled violation is not claimed as addressed. */
export function openDecisionIds(draft: Model, packs: readonly PackManifest[]): Set<string> {
  const check = decisionCheckOf(draft, '', packs)
  return new Set([
    ...check.violations.map((v) => v.decisionId),
    ...check.unresolved.flatMap((u) => (u.decisionId === undefined ? [] : [u.decisionId])),
  ])
}

/**
 * What a proposal costs, counted the way the review counts: findings of one rule that read the same are
 * one question, however many blocks and connections carry it, so a summary says what the review sidebar
 * will say after Apply. A question the base already asks that the proposal meets in a new place is an
 * occurrence: more places for an existing question, never another distinct blocker.
 */
export type ProposalRisk = {
  /** Distinct questions settled, grouped as the review groups them. */
  settled: number
  /** Distinct blocker questions the proposal introduces that the review does not ask yet. */
  added: number
  /** Where those new blockers sit: the findings that carry them. */
  addedPlaces: number
  /** New blockers that rest on values nobody has confirmed. */
  addedUnverified: number
  /** New findings of blocker questions the base already asks: new places, not new blockers. */
  occurrences: number
  /** Distinct blocker questions made worse. */
  worsened: number
  /** Checks that lost coverage of the draft. */
  unverified: number
}

export function consequences(base: Model, next: Model, packs: readonly PackManifest[]): ProposalRisk {
  const baseOpen = new Set(runRules(base, packs).map(findingKey))
  const baseAll = runRules(base, packs, { includeDismissed: true })
  const nextAll = runRules(next, packs, { includeDismissed: true })
  const laterTarget = decisionLaterTargetOf(base, next)
  const blockers = (list: readonly Finding[]) => list.filter(f => f.kind === 'invariant')
  const { added, worsened } = matchedFindings(blockers(baseAll), blockers(nextAll), decisionMatchKeyOf, laterTarget)
  const allMatched = matchedFindings(baseAll, nextAll, decisionMatchKeyOf, laterTarget)
  const isUnverified = lostRetryEvidenceTest(base, next, packs, nextAll, { includeDismissed: true })
  const openDecisions = openDecisionIds(next, packs)
  const settledFindings = allMatched.settled.filter(f => baseOpen.has(findingKey(f)) && !isUnverified(f) && !(f.decisionBinding && openDecisions.has(f.decisionBinding.decisionId)))
  const review = compareDesigns(base, next, packs, packs)
  // The review's grouping is by everything but the target, so a question is known by its presentation key:
  // a different outcome, strength or rule is another question, another place for the same words is not.
  const known = new Set(mergeFindings(blockers(baseAll)).map(presentationKey))
  const fresh = mergeFindings(added)
  const newQuestions = fresh.filter(question => !known.has(presentationKey(question)))
  const revisited = fresh.filter(question => known.has(presentationKey(question)))
  return {
    settled: mergeFindings(settledFindings).length,
    added: newQuestions.length,
    addedPlaces: newQuestions.reduce((sum, question) => sum + question.findings.length, 0),
    addedUnverified: newQuestions.filter(question => question.outcome === 'unverified').length,
    occurrences: revisited.reduce((sum, question) => sum + question.findings.length, 0),
    worsened: mergeFindings(worsened).length,
    unverified: review.unverified.length + (review.withdrawn?.length ?? 0),
  }
}

/** The distinct blockers a proposal adds, with `thing` as the counted noun, how they came out and where they sit: "1 unverified blocking question in 3 places". With `fresh`, for a summary line with no verb of its own, it says how they came to be: "1 new unverified blocker in 3 places". Empty when it adds none. */
export function addedBlockerWords(risk: Pick<ProposalRisk, 'added' | 'addedPlaces' | 'addedUnverified'>, thing: 'blocker' | 'blocking question' = 'blocker', fresh = false): string {
  if (risk.added === 0) return ''
  const noun = risk.added === 1 ? thing : `${thing}s`
  const outcome = risk.addedUnverified === risk.added ? 'unverified ' : ''
  const aside = outcome === '' && risk.addedUnverified > 0 ? ` (${risk.addedUnverified} unverified)` : ''
  const places = risk.addedPlaces > risk.added ? ` in ${risk.addedPlaces} places` : ''
  return `${risk.added} ${fresh ? 'new ' : ''}${outcome}${noun}${aside}${places}`
}

/** The proposal's new blockers for a summary line, in the review's words, with new places on questions it already asks: "1 new unverified blocker in 3 places · 2 more places on existing blockers". Empty when it does neither. */
export function newBlockerWords(risk: Pick<ProposalRisk, 'added' | 'addedPlaces' | 'addedUnverified' | 'occurrences'>): string {
  const parts: string[] = []
  const added = addedBlockerWords(risk, 'blocker', true)
  if (added) parts.push(added)
  const occurrences = occurrenceWords(risk.occurrences)
  if (occurrences) parts.push(occurrences)
  return parts.join(' · ')
}

/** New places on blockers the review already asks about: more of an existing question, not another one. Empty when there are none. */
export function occurrenceWords(occurrences: number): string {
  if (occurrences === 0) return ''
  return occurrences === 1 ? '1 more place on an existing blocker' : `${occurrences} more places on existing blockers`
}

/** The counts that come after the blockers' words in a proposal's summary line: what was made worse, what the person assumed without confirmation, and what lost coverage, each said only when it is not zero: "2 worse · 1 unresolved assumption · 3 checks lost coverage". The hosted preview and the editor's panel both read it. Empty when there is nothing to say. */
export function riskWords(risk: Pick<ProposalRisk, 'worsened' | 'unverified'>, assumptions: number): string {
  const count = (n: number, thing: string) => `${n} ${n === 1 ? thing : `${thing}s`}`
  return [
    risk.worsened > 0 ? `${risk.worsened} worse` : '',
    assumptions > 0 ? count(assumptions, 'unresolved assumption') : '',
    risk.unverified > 0 ? `${count(risk.unverified, 'check')} lost coverage` : '',
  ].filter(Boolean).join(' · ')
}

/** Check the cumulative selection. Two individually harmless edits may interact; grouped (structural) items always wait for individual review. */
export async function acceptRest(plan: ProposedChange, accepted: ReadonlySet<number>, rejected: ReadonlySet<number>, packs: readonly PackManifest[]) {
  const selected = new Set(accepted)
  let current = await checkedDraft(plan, selected, packs)
  for (const [index, item] of plan.items.entries()) {
    if (item.group !== undefined || item.unverified || item.manual || selected.has(index) || rejected.has(index)) continue
    const attempt = new Set([...selected, index])
    try {
      const next = await checkedDraft(plan, attempt, packs)
      const risk = consequences(current, next, packs)
      // `occurrences` were counted in `added` before the grouping; a new place for an existing question still waits for a person.
      if (risk.added || risk.occurrences || risk.worsened || risk.unverified) continue
      current = next
      selected.add(index)
    } catch {
      // A dependent change waits for an explicit choice of its prerequisites.
    }
  }
  return selected
}
