import { aboutValueOf, resolveAbout } from '../model/about.ts'
import { diffDesigns } from './compare.ts'
import type { Model, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { mergeFindings, questionKey, runRules } from '../rules/engine.ts'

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
}

/** What the snapshot keeps of a drawing. Sorted everywhere, so equal meanings give equal text. */
type Projection = {
  version: 1
  level?: string
  nodes: BlockProjection[]
  edges: { id: string; from: string; to: string; props: Model['edges'][number]['props']; label?: string }[]
  dismissed: string[]
  dismissalNotes?: Record<string, string>
  enabledRules?: string[]
  packs: { id: string; version?: string }[]
}

/** The drawing reduced to what it means, ignoring layout and anything a reviewer would not act on. */
export function structuralSnapshot(modelLike: Model): string {
  const projection: Projection = {
    version: 1,
    ...(modelLike.level !== undefined ? { level: modelLike.level } : {}),
    nodes: modelLike.nodes
      .map((node): BlockProjection => {
        const out: BlockProjection = { id: node.id, type: node.type, name: node.name, props: node.props }
        if (node.parent !== undefined) out.parent = node.parent
        if (node.layer !== undefined) out.layer = node.layer
        if (node.opens !== undefined) out.opens = node.opens
        if (node.standIn !== undefined) out.standIn = node.standIn
        if (node.notes !== undefined && node.notes !== '') out.notes = node.notes
        if (node.about !== undefined) out.about = node.about
        return out
      })
      .sort((one, other) => one.id.localeCompare(other.id)),
    edges: modelLike.edges
      .map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, props: edge.props, ...(edge.label !== undefined ? { label: edge.label } : {}) }))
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
      const keys = new Set([...Object.keys(pair.before.props), ...Object.keys(pair.after.props)].filter((key) => pair.before.props[key] !== pair.after.props[key]))
      const label = pair.before.label !== pair.after.label ? (pair.after.label !== undefined ? ` now says “${pair.after.label}”` : ', its words taken away') : ''
      return `${from} → ${to} changed${keys.size > 0 ? ` (${[...keys].join(', ')})` : ''}${label}`
    }),
  ]

  // A change that only moves the owner is the ownership story; other retyped settings are property edits.
  const ownership = ownershipOf(before, after, diff.blocksChanged)
  const propertyEdits = diff.blocksChanged
    .filter((pair) => !sameOwnerStory(before, after, pair.before, pair.after) && !isRenamed(diff, pair.after.id))
    .map((pair) => {
      const keys = new Set([...Object.keys(pair.before.props ?? {}), ...Object.keys(pair.after.props ?? {})].filter((key) => (pair.before.props ?? {})[key] !== (pair.after.props ?? {})[key]))
      if ((pair.before.notes ?? '') !== (pair.after.notes ?? '')) keys.add('notes')
      if (pair.before.layer !== pair.after.layer) keys.add('layer')
      const words = [...keys]
      if (words.length === 0) return `${pair.after.name} was edited`
      return `${pair.after.name}: ${words.join(', ')} changed`
    })

  const askedBefore = new Set(mergeFindings(runRules(before, packs)).map(questionKey))
  const askedAfter = new Set(mergeFindings(runRules(after, packs)).map(questionKey))
  const questionOf = (modelLike: Model, key: string): string => {
    const found = mergeFindings(runRules(modelLike, packs)).find((question) => questionKey(question) === key)
    return found?.question ?? key
  }
  const questions = {
    new: [...askedAfter].filter((key) => !askedBefore.has(key)).map((key) => questionOf(after, key)),
    resolved: [...askedBefore].filter((key) => !askedAfter.has(key)).map((key) => questionOf(before, key)),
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
      })),
      edges: read.edges.map((one) => ({ id: one.id, from: one.from, to: one.to, props: one.props ?? {}, ...(one.label !== undefined ? { label: one.label } : {}) })),
      layout: Object.fromEntries(read.nodes.map((one) => [one.id, { x: 0, y: 0, w: 10, h: 10 }])),
      dismissed: read.dismissed ?? [],
      ...(read.dismissalNotes !== undefined ? { dismissalNotes: read.dismissalNotes } : {}),
      ...(read.enabledRules !== undefined ? { enabledRules: read.enabledRules } : {}),
      ...(read.level !== undefined ? { level: read.level as Model['level'] } : {}),
      packs: read.packs ?? [],
    }
  } catch {
    return undefined
  }
}

/** One ownership story for the whole change: the diagram's default once, a group's default once, or the blocks' own words. */
function ownershipOf(before: Model, after: Model, changed: { before: ModelNode; after: ModelNode }[]): string[] {
  const followers = (id: string) => after.nodes.filter((node) => node.type !== 'group' && node.parent === id && ownerOf(before, node.id) !== ownerOf(after, node.id)).length
  const lines: string[] = []
  // The diagram's default covers every group and block beneath it, so it is said once and the rest stand quiet.
  if ((before.about?.owner ?? '') !== (after.about?.owner ?? '')) {
    const count = after.nodes.filter((node) => node.type !== 'group' && ownerOf(before, node.id) !== ownerOf(after, node.id)).length
    lines.push(`the diagram’s default owner changed to "${after.about?.owner}", which ${count} block${count === 1 ? '' : 's'} follow`)
    return lines
  }
  const groupIds = new Set(after.nodes.filter((node) => node.type === 'group').map((node) => node.id))
  for (const id of groupIds) {
    const afterOwner = ownerOf(after, id)
    if (ownerOf(before, id) !== afterOwner && afterOwner !== undefined) {
      const count = followers(id)
      lines.push(`group "${after.nodes.find((node) => node.id === id)?.name}" changed owner to "${afterOwner}", which ${count} block${count === 1 ? '' : 's'} follow`)
    }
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

/** Whether this changed block's story is its owner alone, so it is said once in the ownership words. */
function sameOwnerStory(before: Model, after: Model, one: ModelNode, other: ModelNode): boolean {
  const keys = new Set([...Object.keys(one.props ?? {}), ...Object.keys(other.props ?? {})].filter((key) => (one.props ?? {})[key] !== (other.props ?? {})[key]))
  const notesMoved = (one.notes ?? '') !== (other.notes ?? '')
  const layerMoved = one.layer !== other.layer
  const aboutMoved = JSON.stringify(one.about ?? null) !== JSON.stringify(other.about ?? null)
  void before
  void after
  return keys.size === 0 && !notesMoved && !layerMoved && aboutMoved
}

function isRenamed(diff: ReturnType<typeof diffDesigns>, id: string): boolean {
  return diff.blocksRenamed.some((pair) => pair.after.id === id)
}

function emptyDelta(): ReviewDelta {
  return { additions: [], removals: [], renames: [], connections: [], propertyEdits: [], ownership: [], questions: { new: [], resolved: [] }, ruleChanges: [] }
}
