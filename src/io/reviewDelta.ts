import { isPolicyPack } from '../model/appliedPolicies.ts'
import { bindingOfRecord, readDecisionBindings } from '../model/decisionBindings.ts'
import { withdrawnFindings, withdrawalLine } from './reviewCoverage.ts'
import { ownershipOf } from './reviewOwnership.ts'
import { reviewDiff, endsMoved, sameValue } from './designDiff.ts'
import type { Decision, DiagramChecked, EvidenceRecord, Model, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { laterTargetOf, lostRetryEvidenceTest } from './lostRetryEvidence.ts'
import { runRules } from '../rules/engine.ts'
import { keepPolicies, packsOfEachSide, policyChanges, readKeptPolicies } from './policyBaseline.ts'
import type { BaselineModel, KeptPolicies } from './policyBaseline.ts'
import type { Finding } from '../rules/types.ts'
import { typeLabel } from '../packs/resolve.ts'

/*
 * Changes since the last human review (roadmap #173). Marking a drawing as checked records a compact
 * baseline of what the drawing meant then; from then on, the live drawing is compared against that
 * baseline locally, and only what a reviewer would act on is said: what came, what went, what was
 * renamed, which connections moved, which settings were retyped, who owns what now, which questions
 * are new or answered. Layout is never a change, and a switch of the optional rules is kept apart
 * from a change of the drawing itself.
 */

/** The compact record marking a drawing as checked leaves: who checked it, when, and what it meant. */
export type ReviewBaseline = { at: string; by: string; snapshot: string }

/**
 * Keep the origin, certainty and confirmation flag the rules read. Names, times, confidence,
 * investigation history and sources stay out of the baseline.
 */
type EvidenceProjection = Record<string, { origin: EvidenceRecord[string]['origin']; certainty?: EvidenceRecord[string]['certainty']; confirmed?: true }>

/** What one block says, as the snapshot keeps it: what it is, not where it sits. */
type BlockProjection = {
  id: string
  type: string
  name: string
  parent?: string
  layer?: string
  opens?: string
  standIn?: ModelNode['standIn']
  props: ModelNode['props']
  notes?: string
  about?: ModelNode['about']
  evidence?: EvidenceProjection
}

/** What the snapshot keeps of a drawing. Sorted everywhere, so equal meanings give equal text. */
type Projection = {
  version: 1
  level?: string
  about?: Model['about']
  responsibilities?: Model['responsibilities']
  nodes: BlockProjection[]
  edges: { id: string; from: string; to: string; props: Model['edges'][number]['props']; label?: string; evidence?: EvidenceProjection }[]
  dismissed: string[]
  dismissalNotes?: Record<string, string>
  enabledRules?: string[]
  /** The decision bindings of a drawing that has them (#1124). Left out when there are none, so a snapshot of a drawing without them is as it always was. */
  decisionBindings?: unknown
  /** The id and status of each decision when a drawing has bindings (#1124), so the baseline evaluates them the same way the live drawing does. */
  decisions?: { id: string; status: Decision['status'] }[]
  /** The policies applied, each with a checksum, so a check changed under the same version is seen. */
  policies?: KeptPolicies
  packs: { id: string; version?: string }[]
}

/** Evidence as a snapshot keeps it: the origin, and whether it was confirmed, with nothing of who or when. */
function projectedEvidence(evidence: EvidenceRecord | undefined): EvidenceProjection | undefined {
  if (evidence === undefined) return undefined
  const out: EvidenceProjection = {}
  for (const key of Object.keys(evidence).sort()) {
    const entry = evidence[key]!
    out[key] = { origin: entry.origin, ...(entry.certainty && { certainty: entry.certainty }), ...(entry.confirmedBy !== undefined || entry.confirmed === true ? { confirmed: true as const } : {}) }
  }
  return Object.keys(out).length === 0 ? undefined : out
}

/** The evidence a snapshot kept, read back as the rules read it: a confirmation is known, its name is not. */
function evidenceOf(projected: EvidenceProjection | undefined): EvidenceRecord | undefined {
  if (projected === undefined) return undefined
  return Object.fromEntries(
    Object.entries(projected).map(([key, entry]) => [key, { origin: entry.origin, ...(entry.certainty && { certainty: entry.certainty }), ...(entry.confirmed === true ? { confirmed: true } : {}) }]),
  )
}

/** The drawing reduced to what it means, ignoring layout and anything a reviewer would not act on. */
export function structuralSnapshot(modelLike: Model): string {
  const projection: Projection = {
    version: 1,
    ...(modelLike.level !== undefined ? { level: modelLike.level } : {}),
    ...(modelLike.about !== undefined ? { about: modelLike.about } : {}),
    ...(modelLike.responsibilities !== undefined ? { responsibilities: modelLike.responsibilities } : {}),
    nodes: modelLike.nodes
      .map((node): BlockProjection => {
        const out: BlockProjection = { id: node.id, type: node.type, name: node.name, props: node.props }
        if (node.parent !== undefined) out.parent = node.parent
        if (node.layer !== undefined) out.layer = node.layer
        if (node.opens !== undefined) out.opens = node.opens
        if (node.standIn !== undefined) out.standIn = node.standIn
        if (node.notes !== undefined && node.notes !== '') out.notes = node.notes
        if (node.about !== undefined) out.about = node.about
        const evidence = projectedEvidence(node.evidence)
        if (evidence !== undefined) out.evidence = evidence
        return out
      })
      .sort((one, other) => one.id.localeCompare(other.id)),
    edges: modelLike.edges
      .map((edge) => {
        const evidence = projectedEvidence(edge.evidence)
        return {
          id: edge.id,
          from: edge.from,
          to: edge.to,
          props: edge.props,
          ...(edge.label !== undefined ? { label: edge.label } : {}),
          ...(evidence !== undefined ? { evidence } : {}),
        }
      })
      .sort((one, other) => one.id.localeCompare(other.id)),
    dismissed: [...modelLike.dismissed].sort(),
    ...(modelLike.dismissalNotes !== undefined ? { dismissalNotes: modelLike.dismissalNotes } : {}),
    ...(modelLike.enabledRules !== undefined ? { enabledRules: [...modelLike.enabledRules].sort() } : {}),
    ...(modelLike.decisionBindings !== undefined ? { decisionBindings: modelLike.decisionBindings } : {}),
    ...(modelLike.decisionBindings !== undefined && modelLike.decisions !== undefined
      ? { decisions: modelLike.decisions.map(({ id, status }) => ({ id, status })).sort((a, b) => a.id.localeCompare(b.id) || a.status.localeCompare(b.status)) }
      : {}),
    packs: modelLike.packs,
  }
  const policies = keepPolicies(modelLike, JSON.stringify(projection).length)
  return JSON.stringify(policies === undefined ? projection : { ...projection, policies })
}

/** The baseline marking-as-checked recorded, when this version kept one. */
export function reviewBaselineOf(modelLike: Model): ReviewBaseline | undefined {
  const raw = (modelLike as { reviewBaseline?: unknown }).reviewBaseline
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Record<string, unknown>
  if (typeof source.at !== 'string' || typeof source.by !== 'string' || typeof source.snapshot !== 'string') return undefined
  return { at: source.at, by: source.by, snapshot: source.snapshot }
}

/** Returns who last reviewed the diagram and when. A file can hold the saved review without the checked date, and that names both too. */
export function reviewStampOf(model: Model): DiagramChecked | undefined {
  const baseline = reviewBaselineOf(model)
  return model.checked ?? (baseline && { by: baseline.by, at: baseline.at })
}

/** True when the drawing says it was checked, but this version holds no baseline to compare against — an old checked date, from before baselines were kept. */
export function comparisonUnavailableOf(modelLike: Model): boolean {
  return modelLike.checked !== undefined && reviewBaselineOf(modelLike) === undefined
}

/** The grouped answer to "what has changed since the review", in the words a reviewer acts on. */
export type ReviewDelta = {
  additions: string[]
  removals: string[]
  renames: { from: string; to: string }[]
  connections: string[]
  propertyEdits: string[]
  ownership: string[]
  /** `unverified` holds the questions that are gone only because a retry count is no longer recorded. */
  questions: { new: string[]; resolved: string[]; unverified: string[] }
  ruleChanges: string[]
}

const nameOf = (modelLike: Model, id: string): string => modelLike.nodes.find((node) => node.id === id)?.name ?? id

/** The rules an enabledRules change turns on or off, by id. */
const ruleDiff = (before: readonly string[] | undefined, after: readonly string[] | undefined): { on: string[]; off: string[] } => {
  const was = new Set(before ?? [])
  const now = new Set(after ?? [])
  return {
    on: [...now].filter((rule) => !was.has(rule)),
    off: [...was].filter((rule) => !now.has(rule)),
  }
}

/** What changed between the baseline and the live drawing (roadmap #173). Pure; the words name blocks by name. */
export function deltaBetween(before: BaselineModel, after: Model, packs: readonly PackManifest[]): ReviewDelta {
  const diff = reviewDiff(before, after)
  const sides = packsOfEachSide(before, after, packs)
  const additions = diff.blocksAdded.map((node) => node.name)
  const removals = diff.blocksRemoved.map((node) => node.name)
  const renames = diff.blocksRenamed.map((pair) => ({ from: pair.before.name, to: pair.after.name }))

  const connections = [
    ...diff.connectionsAdded.map((edge) => `${nameOf(after, edge.from)} now reaches ${nameOf(after, edge.to)}`),
    ...diff.connectionsRemoved.map((edge) => `${nameOf(before, edge.from)} no longer reaches ${nameOf(before, edge.to)}`),
    ...diff.connectionsChanged.map((pair) => {
      const from = nameOf(after, pair.after.from)
      const to = nameOf(after, pair.after.to)
      const keys = new Set([...Object.keys(pair.before.props), ...Object.keys(pair.after.props)].filter((key) => !sameValue(pair.before.props[key], pair.after.props[key])))
      const id = pair.before.id === pair.after.id ? ' changed' : `: ID ${pair.before.id} → ${pair.after.id}`
      const label = pair.before.label !== pair.after.label ? (pair.after.label !== undefined ? ` now says “${pair.after.label}”` : ', its words taken away') : ''
      const was = endsMoved(pair) ? `, it was ${nameOf(before, pair.before.from)} → ${nameOf(before, pair.before.to)}` : ''
      return `${from} → ${to}${id}${was}${keys.size > 0 ? ` (${[...keys].join(', ')})` : ''}${label}`
    }),
  ]

  // A change that only moves the owner is the ownership story; every other retyped thing is a property edit.
  const ownership = ownershipOf(before, after)
  const propertyEdits = diff.blocksChanged
    .filter((pair) => !sameOwnerStory(pair.before, pair.after))
    .map((pair) => {
      const keys = new Set([...Object.keys(pair.before.props ?? {}), ...Object.keys(pair.after.props ?? {})].filter((key) => !sameValue((pair.before.props ?? {})[key], (pair.after.props ?? {})[key])))
      if ((pair.before.notes ?? '') !== (pair.after.notes ?? '')) keys.add('notes')
      if (pair.before.layer !== pair.after.layer) keys.add('layer')
      // An About link that moved is a change a reviewer acts on, even though no owner did.
      const aboutKeys = new Set([...Object.keys(pair.before.about ?? {}), ...Object.keys(pair.after.about ?? {})] as (keyof NonNullable<ModelNode['about']>)[])
      for (const key of aboutKeys) if ((pair.before.about ?? {})[key] !== (pair.after.about ?? {})[key] && key !== 'owner') keys.add(key)
      const words = [...(pair.before.type === pair.after.type ? [] : [`type (${typeLabel(sides.before, pair.before.type)} → ${typeLabel(sides.after, pair.after.type)})`]), ...keys]
      if (words.length === 0) return `${pair.after.name} was edited`
      return `${pair.after.name}: ${words.join(', ')} changed`
    })

  // A finding is known by what it is, not by the words it was said in: a snapshot sorts its blocks,
  // so a rule that names them as it walked may word the same question in another order (the first
  // review of #214 caught two such pairs, each counted as one resolved and one new). Nor by how it
  // came out: a confirmation proves the question the rule already asked, and the answer it settles
  // is the evidence question alone, so a question that only changed its outcome is neither new nor
  // no longer asked.
  const target = laterTargetOf(before, after)
  const identityOf = (finding: Finding, id: string | null): string =>
    JSON.stringify([finding.packId, finding.ruleId, id, isPolicyPack({ id: finding.packId }) ? null : finding.severity, finding.kind, finding.propertyKey, finding.decisionBinding?.decisionId])
  const earlierKey = (finding: Finding) => identityOf(finding, target(finding))
  const laterKey = (finding: Finding) => identityOf(finding, finding.targetId)
  const beforeFindings = runRules(before, sides.before)
  const afterFindings = runRules(after, sides.after)
  const had = new Set(beforeFindings.map(earlierKey))
  const has = new Set(afterFindings.map(laterKey))
  const gone = beforeFindings.filter((finding) => !has.has(earlierKey(finding)))
  const withdrawn = withdrawnFindings(before, after, beforeFindings, afterFindings, sides.before)
  const isUnverified = lostRetryEvidenceTest(before, after, sides.after, afterFindings)
  // The words are still what a person reads, once per distinct sentence.
  const questions = {
    new: [...new Set(afterFindings.filter((finding) => !had.has(laterKey(finding))).map((finding) => finding.question))],
    resolved: [...new Set(gone.filter((finding) => !isUnverified(finding) && !withdrawn.has(finding)).map((finding) => finding.question))],
    unverified: [...new Set(gone.filter(isUnverified).map((finding) => finding.question))],
  }

  const diagramDefaultsChanged = (Object.keys(before.about ?? {}) as (keyof NonNullable<Model['about']>)[])
    .some((key) => (before.about ?? {})[key] !== (after.about ?? {})[key])
    || (Object.keys(after.about ?? {}) as (keyof NonNullable<Model['about']>)[])
      .some((key) => (before.about ?? {})[key] !== (after.about ?? {})[key])
  if (diagramDefaultsChanged && (before.about?.owner ?? '') === (after.about?.owner ?? '')) {
    const keys = new Set([...Object.keys(before.about ?? {}), ...Object.keys(after.about ?? {})] as (keyof NonNullable<Model['about']>)[])
    const moved = [...keys].filter((key) => (before.about ?? {})[key] !== (after.about ?? {})[key])
    propertyEdits.push(`the diagram's defaults: ${moved.join(', ')} changed`)
  }

  const rules = ruleDiff(before.enabledRules, after.enabledRules)
  const ruleChanges = [
    ...rules.on.map((rule) => `${rule} switched on`),
    ...rules.off.map((rule) => `${rule} switched off`),
    ...policyChanges(before, after),
    ...[...withdrawn].filter(f => !isUnverified(f)).map(f => withdrawalLine(f, nameOf(after, f.targetId))),
  ]
  // A decision bound to the drawing, moved to another pair, or unbound (#1124) is a change a reviewer acts on, though no block moved.
  propertyEdits.push(...decisionBindingLines(before, after))

  return { additions, removals, renames, connections, propertyEdits, ownership, questions, ruleChanges }
}

/** What changed about the decisions bound to the drawing (#1124): one line per decision bound, bound anew, unbound, or unread record added, removed, or changed. */
function decisionBindingLines(before: Model, after: Model): string[] {
  if (before.decisionBindings === undefined && after.decisionBindings === undefined) return []
  const was = new Map(readDecisionBindings(before.decisionBindings).bindings.map((one) => [one.decisionId, JSON.stringify(one)]))
  const now = new Map(readDecisionBindings(after.decisionBindings).bindings.map((one) => [one.decisionId, JSON.stringify(one)]))
  // A binding may stop working without a conflict disappearing, even when every access was allowed.
  const statuses = (model: Model) => {
    const result = new Map<string, string>()
    for (const { id, status } of model.decisions ?? []) result.set(id, result.has(id) ? 'duplicated' : status)
    return result
  }
  const prior = statuses(before)
  const current = statuses(after)
  const wasUnread = unreadBindingRecords(before.decisionBindings)
  const nowUnread = unreadBindingRecords(after.decisionBindings)
  return [
    ...[...now].filter(([id, record]) => was.get(id) !== record).map(([id]) => `decision ${id} is now checked against the drawing`),
    ...[...now].filter(([id, record]) => was.get(id) === record && prior.get(id) !== current.get(id))
      .map(([id]) => `bound decision ${id} is now ${current.get(id) ?? 'missing'}`),
    ...[...was.keys()].filter((id) => !now.has(id)).map((id) => `decision ${id} is no longer checked against the drawing`),
    ...[...nowUnread].filter(([at]) => !wasUnread.has(at)).map(([at]) => `decision binding record ${at} could not be read and was added`),
    ...[...nowUnread].filter(([at, raw]) => wasUnread.has(at) && !sameValue(wasUnread.get(at), raw)).map(([at]) => `decision binding record ${at} changed`),
    ...[...wasUnread.keys()].filter((at) => !nowUnread.has(at)).map((at) => `decision binding record ${at} was removed`),
  ]
}

/** Every unread record keyed by its place in `decisionBindings`, so edits inside an unread record are detected. */
function unreadBindingRecords(raw: unknown): Map<number, unknown> {
  const out = new Map<number, unknown>()
  if (raw === undefined) return out
  if (!Array.isArray(raw)) {
    out.set(0, raw)
    return out
  }
  const parsed = raw.map((record) => bindingOfRecord(record))
  const counts = new Map<string, number>()
  for (const binding of parsed) if (binding !== undefined) counts.set(binding.decisionId, (counts.get(binding.decisionId) ?? 0) + 1)
  raw.forEach((record, at) => {
    const binding = parsed[at]
    if (binding === undefined || (counts.get(binding.decisionId) ?? 0) > 1) out.set(at, record)
  })
  return out
}

/** Whether the drawing was reviewed as it now stands: nothing to do when it matches its baseline. */
export function deltaSince(snapshot: string, live: Model, packs: readonly PackManifest[]): ReviewDelta {
  const before = readSnapshot(snapshot, live)
  if (!before) return emptyDelta()
  return deltaBetween(before, live, packs)
}

/** Reads a baseline snapshot back into a model to compare with the live drawing; undefined when the text is not one of ours. */
export function readSnapshot(snapshot: string, live?: Model): BaselineModel | undefined {
  try {
    const read = JSON.parse(snapshot) as Projection
    // A file is checked when it opens, and the text of its baseline is not.
    const kept = readKeptPolicies(read.policies, live, snapshot.length)
    if (kept === null) return undefined
    return {
      version: 1,
      nodes: read.nodes.map((one) => ({
        id: one.id,
        type: one.type,
        name: one.name,
        props: one.props ?? {},
        ...(one.parent !== undefined ? { parent: one.parent } : {}),
        ...(one.layer !== undefined ? { layer: one.layer } : {}),
        ...(one.opens !== undefined ? { opens: one.opens } : {}),
        ...(one.standIn !== undefined ? { standIn: one.standIn } : {}),
        ...(one.notes !== undefined ? { notes: one.notes } : {}),
        ...(one.about !== undefined ? { about: one.about } : {}),
        ...(one.evidence !== undefined ? { evidence: evidenceOf(one.evidence) } : {}),
      })),
      edges: read.edges.map((one) => ({
        id: one.id,
        from: one.from,
        to: one.to,
        props: one.props ?? {},
        ...(one.label !== undefined ? { label: one.label } : {}),
        ...(one.evidence !== undefined ? { evidence: evidenceOf(one.evidence) } : {}),
      })),
      layout: Object.fromEntries(read.nodes.map((one) => [one.id, { x: 0, y: 0, w: 10, h: 10 }])),
      dismissed: read.dismissed ?? [],
      ...(read.dismissalNotes !== undefined ? { dismissalNotes: read.dismissalNotes } : {}),
      ...(read.enabledRules !== undefined ? { enabledRules: read.enabledRules } : {}),
      ...(read.decisionBindings !== undefined ? { decisionBindings: read.decisionBindings } : {}),
      ...(read.decisions !== undefined ? { decisions: read.decisions.map(({ id, status }) => ({ id, status, statement: '', target: '' })) } : {}),
      ...kept,
      ...(read.level !== undefined ? { level: read.level as Model['level'] } : {}),
      ...(read.about !== undefined ? { about: read.about } : {}),
      ...(read.responsibilities !== undefined ? { responsibilities: read.responsibilities } : {}),
      packs: read.packs ?? [],
    }
  } catch {
    return undefined
  }
}

/** Whether this changed block's story is its owner alone, so it is said once in the ownership words.
    Any other About field — a docs or dashboard link — is a change of its own (the whole-branch review
    caught them vanishing into the ownership story and never being said). */
function sameOwnerStory(one: ModelNode, other: ModelNode): boolean {
  const propsMoved = [...Object.keys(one.props ?? {}), ...Object.keys(other.props ?? {})].some((key) => (one.props ?? {})[key] !== (other.props ?? {})[key])
  const notesMoved = (one.notes ?? '') !== (other.notes ?? '')
  const layerMoved = one.layer !== other.layer
  const ownerMoved = (one.about?.owner ?? '') !== (other.about?.owner ?? '')
  const otherAboutMoved = (Object.keys(one.about ?? {}) as (keyof NonNullable<ModelNode['about']>)[]).some((key) => key !== 'owner' && (one.about ?? {})[key] !== (other.about ?? {})[key])
    || (Object.keys(other.about ?? {}) as (keyof NonNullable<ModelNode['about']>)[]).some((key) => key !== 'owner' && (one.about ?? {})[key] !== (other.about ?? {})[key])
  return one.type === other.type && !propsMoved && !notesMoved && !layerMoved && ownerMoved && !otherAboutMoved
}

function emptyDelta(): ReviewDelta {
  return { additions: [], removals: [], renames: [], connections: [], propertyEdits: [], ownership: [], questions: { new: [], resolved: [], unverified: [] }, ruleChanges: [] }
}

/** The one count of a delta, for every reader that says "N changes since the review" (roadmap #173,
 * #174): the review panel, the map's freshness and the dossier all say the same number the same way. */
export function deltaCountOf(delta: ReviewDelta): number {
  return (
    delta.additions.length +
    delta.removals.length +
    delta.renames.length +
    delta.connections.length +
    delta.propertyEdits.length +
    delta.ownership.length +
    delta.questions.new.length +
    delta.questions.resolved.length +
    delta.questions.unverified.length +
    delta.ruleChanges.length
  )
}
