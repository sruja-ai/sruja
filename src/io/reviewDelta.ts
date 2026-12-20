import { aboutValueOf, resolveAbout } from '../model/about.ts'
import { diffDesigns, sameValue } from './compare.ts'
import type { EvidenceRecord, Model, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'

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
 * What the snapshot keeps of where a value came from: the origin the review reads, and whether a
 * person confirmed it. Never who, when, with what tool, or how sure: those are shown in the
 * diagram, and a baseline is not the place they travel from.
 */
type EvidenceProjection = Record<string, { origin: EvidenceRecord[string]['origin']; confirmed?: true }>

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
  nodes: BlockProjection[]
  edges: { id: string; from: string; to: string; props: Model['edges'][number]['props']; label?: string; evidence?: EvidenceProjection }[]
  dismissed: string[]
  dismissalNotes?: Record<string, string>
  enabledRules?: string[]
  packs: { id: string; version?: string }[]
}

/** Evidence as a snapshot keeps it: the origin, and whether it was confirmed, with nothing of who or when. */
function projectedEvidence(evidence: EvidenceRecord | undefined): EvidenceProjection | undefined {
  if (evidence === undefined) return undefined
  const out: EvidenceProjection = {}
  for (const key of Object.keys(evidence).sort()) {
    const entry = evidence[key]!
    out[key] = { origin: entry.origin, ...(entry.confirmedBy !== undefined || entry.confirmed === true ? { confirmed: true as const } : {}) }
  }
  return Object.keys(out).length === 0 ? undefined : out
}

/** The evidence a snapshot kept, read back as the rules read it: a confirmation is known, its name is not. */
function evidenceOf(projected: EvidenceProjection | undefined): EvidenceRecord | undefined {
  if (projected === undefined) return undefined
  return Object.fromEntries(
    Object.entries(projected).map(([key, entry]) => [key, { origin: entry.origin, ...(entry.confirmed === true ? { confirmed: true } : {}) }]),
  )
}

/** The drawing reduced to what it means, ignoring layout and anything a reviewer would not act on. */
export function structuralSnapshot(modelLike: Model): string {
  const projection: Projection = {
    version: 1,
    ...(modelLike.level !== undefined ? { level: modelLike.level } : {}),
    ...(modelLike.about !== undefined ? { about: modelLike.about } : {}),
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
    packs: modelLike.packs,
  }
  return JSON.stringify(projection)
}

/** The baseline marking-as-checked recorded, when this version kept one. */
export function reviewBaselineOf(modelLike: Model): ReviewBaseline | undefined {
  const raw = (modelLike as { reviewBaseline?: unknown }).reviewBaseline
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Record<string, unknown>
  if (typeof source.at !== 'string' || typeof source.by !== 'string' || typeof source.snapshot !== 'string') return undefined
  return { at: source.at, by: source.by, snapshot: source.snapshot }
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
  questions: { new: string[]; resolved: string[] }
  ruleChanges: string[]
}

const nameOf = (modelLike: Model, id: string): string => modelLike.nodes.find((node) => node.id === id)?.name ?? id

/** What the resolved owner of a block is, for the ownership wording (roadmap #166 values). */
const ownerOf = (modelLike: Model, id: string): string | undefined => aboutValueOf(resolveAbout(modelLike.nodes, modelLike.about, id), 'owner')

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
export function deltaBetween(before: Model, after: Model, packs: readonly PackManifest[]): ReviewDelta {
  const diff = diffDesigns(before, after)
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
      const label = pair.before.label !== pair.after.label ? (pair.after.label !== undefined ? ` now says “${pair.after.label}”` : ', its words taken away') : ''
      return `${from} → ${to} changed${keys.size > 0 ? ` (${[...keys].join(', ')})` : ''}${label}`
    }),
  ]

  // A change that only moves the owner is the ownership story; every other retyped thing is a property edit.
  const ownership = ownershipOf(before, after, diff.blocksChanged)
  const propertyEdits = diff.blocksChanged
    .filter((pair) => !sameOwnerStory(pair.before, pair.after) && !isRenamed(diff, pair.after.id))
    .map((pair) => {
      const keys = new Set([...Object.keys(pair.before.props ?? {}), ...Object.keys(pair.after.props ?? {})].filter((key) => !sameValue((pair.before.props ?? {})[key], (pair.after.props ?? {})[key])))
      if ((pair.before.notes ?? '') !== (pair.after.notes ?? '')) keys.add('notes')
      if (pair.before.layer !== pair.after.layer) keys.add('layer')
      // An About link that moved is a change a reviewer acts on, even though no owner did.
      const aboutKeys = new Set([...Object.keys(pair.before.about ?? {}), ...Object.keys(pair.after.about ?? {})] as (keyof NonNullable<ModelNode['about']>)[])
      for (const key of aboutKeys) if ((pair.before.about ?? {})[key] !== (pair.after.about ?? {})[key] && key !== 'owner') keys.add(key)
      const words = [...keys]
      if (words.length === 0) return `${pair.after.name} was edited`
      return `${pair.after.name}: ${words.join(', ')} changed`
    })

  // A finding is known by what it is, not by the words it was said in: a snapshot sorts its blocks,
  // so a rule that names them as it walked may word the same question in another order (the first
  // review of #214 caught two such pairs, each counted as one resolved and one new).
  const identityOf = (finding: Finding): string =>
    [finding.packId, finding.ruleId, finding.targetId, finding.severity, finding.kind ?? '', finding.outcome ?? '', finding.propertyKey ?? ''].join(':')
  const beforeFindings = runRules(before, packs)
  const afterFindings = runRules(after, packs)
  const had = new Set(beforeFindings.map(identityOf))
  const has = new Set(afterFindings.map(identityOf))
  // The words are still what a person reads, once per distinct sentence.
  const questions = {
    new: [...new Set(afterFindings.filter((finding) => !had.has(identityOf(finding))).map((finding) => finding.question))],
    resolved: [...new Set(beforeFindings.filter((finding) => !has.has(identityOf(finding))).map((finding) => finding.question))],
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
  ]

  return { additions, removals, renames, connections, propertyEdits, ownership, questions, ruleChanges }
}

/** Whether the drawing was reviewed as it now stands: nothing to do when it matches its baseline. */
export function deltaSince(snapshot: string, live: Model, packs: readonly PackManifest[]): ReviewDelta {
  const before = readSnapshot(snapshot)
  if (!before) return emptyDelta()
  return deltaBetween(before, live, packs)
}

/** Reads a baseline snapshot back into a model to compare against; undefined when the text is not one of ours. */
export function readSnapshot(snapshot: string): Model | undefined {
  try {
    const read = JSON.parse(snapshot) as Projection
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
      ...(read.level !== undefined ? { level: read.level as Model['level'] } : {}),
      ...(read.about !== undefined ? { about: read.about } : {}),
      packs: read.packs ?? [],
    }
  } catch {
    return undefined
  }
}

/** Find the closest changed default, even when a block inherits through several groups. */
function changedAncestor(node: ModelNode, nodes: Map<string, ModelNode>, changed: Set<string>): string | undefined {
  const seen = new Set<string>()
  let id = node.parent
  while (id !== undefined && !seen.has(id)) {
    if (changed.has(id)) return id
    seen.add(id)
    const group = nodes.get(id)
    // An explicit owner stops inheritance, even if this group was just added.
    if (group?.about?.owner) break
    id = group?.parent
  }
  return undefined
}

function ownerGroup(owner: ReturnType<typeof resolveAbout>['owner']): string | undefined {
  return owner?.source.kind === 'group' ? owner.source.id : undefined
}

function ownershipOf(before: Model, after: Model, changed: { before: ModelNode; after: ModelNode }[]): string[] {
  const lines: string[] = []
  const previous = new Map(before.nodes.map((node) => [node.id, node]))
  const current = new Map(after.nodes.map((node) => [node.id, node]))
  const tally = (count: number) => `${count} block${count === 1 ? '' : 's'} changed owner`
  const ownerMoved = (id: string) => ownerOf(before, id) !== ownerOf(after, id)
  const owner = after.about?.owner
  const defaultChanged = (before.about?.owner ?? '') !== (owner ?? '')

  // A nested group that only inherits a change belongs in its parent's count.
  const hierarchyChanged = after.nodes.some((node) => node.type === 'group' && previous.get(node.id)?.parent !== node.parent)
  const groups = after.nodes.filter((node) => {
    if (node.type !== 'group') return false
    const old = previous.get(node.id)
    if (old?.type !== 'group') return false
    if (old.about?.owner !== node.about?.owner) return ownerMoved(node.id)
    if (old.parent === node.parent || node.about?.owner) return false
    // Reparenting inside the same default is not a separate change of ownership.
    const from = resolveAbout(before.nodes, before.about, node.id).owner
    const to = resolveAbout(after.nodes, after.about, node.id).owner
    return from?.value !== to?.value && ownerGroup(from) !== ownerGroup(to)
  })
  const removed = before.nodes.filter((node) => node.type === 'group' && !current.has(node.id))
  const changedIds = new Set(groups.map((group) => group.id))
  const removedIds = new Set(removed.map((group) => group.id))
  const counts = new Map<string, number>()
  let defaultCount = 0
  for (const node of after.nodes) {
    const old = previous.get(node.id)
    if (!old || node.type === 'group' || node.about?.owner || old.about?.owner) continue
    if (!defaultChanged && !hierarchyChanged && !groups.length && !removed.length && old.parent === node.parent) continue
    const from = resolveAbout(before.nodes, before.about, node.id).owner
    const to = resolveAbout(after.nodes, after.about, node.id).owner
    if (from?.value === to?.value) continue

    // Group membership alone does not establish where the owner came from.
    const priorGroup = ownerGroup(from)
    const nextGroup = ownerGroup(to)
    if (defaultChanged && !priorGroup && !nextGroup) {
      defaultCount++
      continue
    }

    const removedOwner = priorGroup && removedIds.has(priorGroup) && !nextGroup ? priorGroup : undefined
    const group = changedAncestor(node, current, changedIds) ?? removedOwner
    if (group) counts.set(group, (counts.get(group) ?? 0) + 1)
    else lines.push(to ? `${node.name} is now owned by "${to.value}"` : `${node.name} no longer has an owner`)
  }
  if (defaultChanged) {
    const change = owner ? `changed to "${owner}"` : 'was removed'
    lines.push(`the diagram’s default owner ${change}. ${tally(defaultCount)}`)
  }
  for (const group of groups) {
    const next = ownerOf(after, group.id)
    const change = next ? `changed owner to "${next}"` : 'no longer has an owner'
    lines.push(`group "${group.name}" ${change}. ${tally(counts.get(group.id) ?? 0)}`)
  }
  for (const group of removed) {
    const count = counts.get(group.id)
    if (count) lines.push(`group "${group.name}" was removed. ${tally(count)}`)
  }
  const ownChanged = changed
    .filter((pair) => pair.before.type !== 'group')
    .filter((pair) => (pair.before.about?.owner ?? '') !== (pair.after.about?.owner ?? ''))
  for (const pair of ownChanged) {
    const now = pair.after.about?.owner
    lines.push(now ? `${pair.after.name} is now owned by "${now}"` : `${pair.after.name} no longer names an owner of its own`)
  }
  return lines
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
  return !propsMoved && !notesMoved && !layerMoved && ownerMoved && !otherAboutMoved
}

function isRenamed(diff: ReturnType<typeof diffDesigns>, id: string): boolean {
  return diff.blocksRenamed.some((pair) => pair.after.id === id)
}

function emptyDelta(): ReviewDelta {
  return { additions: [], removals: [], renames: [], connections: [], propertyEdits: [], ownership: [], questions: { new: [], resolved: [] }, ruleChanges: [] }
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
    delta.ruleChanges.length
  )
}
