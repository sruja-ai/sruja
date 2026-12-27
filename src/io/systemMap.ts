import { reviewCards, type ReviewCounts } from './reviewCounts.ts'
import { runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from './storage.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { isCheckedStale } from '../model/checked.ts'
import { freshnessOf, freshnessWords, type Freshness } from './freshness.ts'
import { diagramFacetsOf, type DiagramFacets } from './mapFacets.ts'
import { reviewBaselineOf, reviewStampOf } from './reviewDelta.ts'
import { childrenOf, hangOfBlock } from './systems.ts'
import type { DiagramChecked, Model } from '../model/types.ts'

/*
 * The system map (spec 19, N.2, reworked by the systems change). A system is a stored tree: one
 * diagram with no parent at the top, and every other diagram in it the inside of exactly one block
 * of exactly one other diagram. The tree is read from the parent each diagram keeps. Diagrams that
 * belong to no system on show are listed after the tree, under "Not linked".
 */

/** One row of the map: a diagram, with the diagrams beneath it. */
export type MapRow = {
  id: string
  name: string
  level: DiagramLevel | undefined
  /** How many open questions this diagram asks, counting those not put aside. */
  questions: number
  /** The same diagram, under another parent: shown under both, and marked. */
  shared: boolean
  /** How many levels lie below this one, following `opens`. Named views hang beside but are not depth (roadmap #199). */
  depthBelow: number
  /** The label the parent block gave this diagram as a named view; absent when it is the inside (roadmap #199). */
  view?: string
  /** When the diagram was last marked as checked, if recorded. */
  checked?: DiagramChecked
  /** True when the diagram has a checked record older than 90 days (spec 19, N.5). */
  stale?: boolean
  /** The freshness in words (roadmap #174): never reviewed, or reviewed by whom and what changed since. */
  freshness?: string[]
  /** Structured tri-state facets derived from shared facts (`unknown` kept distinct from `false`). */
  facets?: DiagramFacets
  children: MapRow[]
}

export type SystemMap = {
  /** The system of the diagram on show: its top, and everything below it. Nothing when there is no diagram. */
  root: MapRow | null
  /** Diagrams kept here that are not in that system. */
  unlinked: MapRow[]
}

/** What a map row needs of a diagram: its name, its C4 level, how many open questions it asks, and its checked status. */
export type RowFacts = { counts?: ReviewCounts; facets?: DiagramFacets; name: string; level: DiagramLevel | undefined; questions: number; checked?: DiagramChecked; stale?: boolean; freshness?: string[] }

/**
 * Builds the map around the diagram on show. `facts` says what each diagram is called, its C4
 * level and how many open questions it asks. The tree follows `opens` alone; nothing new is stored.
 */
export function systemMapOf(diagrams: readonly StoredDiagram[], focusId: string | null, facts: (diagram: StoredDiagram) => RowFacts): SystemMap {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  if (focusId === null || !byId.has(focusId)) {
    return { root: null, unlinked: diagrams.map((diagram) => leafRow(diagram, facts(diagram))) }
  }

  const top = topOf(diagrams, focusId)
  const root = branch(top, byId, facts, new Set(), 0, false)
  markShared(root)
  const inSystem = new Set(collectIds(root))
  const unlinked = diagrams.filter((diagram) => !inSystem.has(diagram.id)).map((diagram) => leafRow(diagram, facts(diagram)))
  return { root, unlinked }
}

/**
 * The top of the tree the diagram hangs in: the one with no parent, reached by walking up the
 * parents each diagram keeps. A diagram with no parent is its own top. A circle that cannot happen
 * in a kept tree is broken at the diagram asked for, so the map never runs in a circle.
 */
export function topOf(diagrams: readonly StoredDiagram[], id: string): string {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const seen = new Set<string>([id])
  let at = id
  for (;;) {
    const current = byId.get(at)
    const parent = current?.parent ?? null
    if (parent === null) return at
    // A parent that is not here, or one seen already, ends the walk where it stands.
    if (!byId.has(parent.diagramId) || seen.has(parent.diagramId)) return at
    seen.add(parent.diagramId)
    at = parent.diagramId
  }
}

/**
 * Every diagram in the tree that `focusId` hangs in, starting from its top, each diagram once.
 * Nothing when `focusId` is not among `diagrams`.
 */
export function systemDiagrams(diagrams: readonly StoredDiagram[], focusId: string): StoredDiagram[] {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  if (!byId.has(focusId)) return []
  return membersFrom(byId, topOf(diagrams, focusId))
}

/**
 * The same diagrams grouped by the system they belong to, each group with its top first. Used by
 * the diagrams list at the top.
 */
export function systemsOf(diagrams: readonly StoredDiagram[]): { top: StoredDiagram; members: StoredDiagram[] }[] {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  // One group per tree: every diagram walks up to the same root. Members are claimed so a diagram
  // is listed once.
  const claimed = new Set<string>()
  const groups: { top: StoredDiagram; members: StoredDiagram[] }[] = []
  for (const diagram of diagrams) {
    if (claimed.has(diagram.id)) continue
    const topId = topOf(diagrams, diagram.id)
    const top = byId.get(topId)
    if (!top) continue
    const members = membersFrom(byId, topId)
    // A group whose diagrams are already listed is left out, so nothing appears twice.
    if (members.every((one) => claimed.has(one.id))) continue
    for (const one of members) claimed.add(one.id)
    groups.push({ top, members })
  }
  return groups
}

function membersFrom(byId: ReadonlyMap<string, StoredDiagram>, topId: string): StoredDiagram[] {
  const seen = new Set<string>()
  const members: StoredDiagram[] = []
  const walk = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    const one = byId.get(id)
    if (!one) return
    members.push(one)
    for (const child of byId.values()) if (child.parent?.diagramId === id) walk(child.id)
  }
  walk(topId)
  return members
}

/**
 * Open questions of a diagram: what the rules ask that has not been put aside. Cached by the
 * diagram's id and when it was saved, since every read of storage makes new model objects.
 */
type Cards = ReturnType<typeof reviewCards>
type CachedFreshness = Omit<Freshness, 'deployment'>
const asked = new Map<string, Cards>()
const LIVE_QUESTIONS = new WeakMap<Model, { key: string; questions: Cards }>()
const savedFreshness = new Map<string, CachedFreshness>()
const LIVE_FRESHNESS = new WeakMap<Model, { key: string; freshness: CachedFreshness }>()
/** How many counts are kept before the oldest are given up. */
const ASKED_LIMIT = 500

function hashText(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${text.length}:${(hash >>> 0).toString(36)}`
}

function packIdsOf(packs: readonly PackManifest[]): string {
  return JSON.stringify(packs.map(pack => [pack.id, pack.version]))
}

function reviewKeyOf(model: Model, ids: string): string {
  return JSON.stringify([ids, model.dismissed, model.comments?.map(comment => comment.target) ?? null, model.enabledRules ?? null])
}

/**
 * What the rules ask of one diagram, with the questions put aside left out by the engine, merged
 * into one question per thing asked. This is the one calculation the map's badges and the
 * whole-system review both read, so a diagram is asked its questions once wherever it is looked at.
 * Cached the way `openQuestionsOf` says: a live model on the object itself, a kept one by when it
 * was saved.
 */
export function reviewOf(model: Model, packs: readonly PackManifest[], cacheKey?: string): Cards {
  // What the packs resolved to is part of what a count is of: the bundled ones are fetched only when
  // a diagram lists one, so a diagram read before its pack arrived was read with the pack missing.
  // A count taken then must never be served for the pack once it is here, so what the packs resolved
  // to stands in the key, for the live model as well.
  const key = reviewKeyOf(model, packIdsOf(packs))
  // A live model (the diagram on screen) is read on the object itself: its savedAt lags behind
  // the edits until the next autosave, so a key of id@savedAt would answer with the last save's questions.
  if (cacheKey === undefined) {
    const was = LIVE_QUESTIONS.get(model)
    if (was !== undefined && was.key === key) return was.questions
    const now = reviewCards(model, runRules(model, packs, { includeDismissed: true }))
    LIVE_QUESTIONS.set(model, { key, questions: now })
    return now
  }
  const fullKey = `${cacheKey}@${key}`
  const was = asked.get(fullKey)
  if (was !== undefined) return was
  const now = reviewCards(model, runRules(model, packs, { includeDismissed: true }))
  if (asked.size >= ASKED_LIMIT) asked.clear()
  asked.set(fullKey, now)
  return now
}

function cachedFreshnessOf(model: Model, packs: readonly PackManifest[], ids: string, cacheKey?: string): Freshness {
  const baseline = reviewBaselineOf(model)
  const key = JSON.stringify([
    ids,
    model.checked?.by ?? null,
    model.checked?.at ?? null,
    baseline?.by ?? null,
    baseline?.at ?? null,
    baseline ? hashText(baseline.snapshot) : null,
    model.dismissed,
    model.enabledRules ?? null,
  ])
  let base: CachedFreshness
  if (cacheKey === undefined) {
    const was = LIVE_FRESHNESS.get(model)
    if (was !== undefined && was.key === key) {
      base = was.freshness
    } else {
      const { deployment: _deployment, ...rest } = freshnessOf(model, packs)
      base = rest
      LIVE_FRESHNESS.set(model, { key, freshness: base })
    }
  } else {
    const fullKey = `${cacheKey}@${key}`
    const was = savedFreshness.get(fullKey)
    if (was !== undefined) {
      base = was
    } else {
      const { deployment: _deployment, ...rest } = freshnessOf(model, packs)
      if (savedFreshness.size >= ASKED_LIMIT) savedFreshness.clear()
      savedFreshness.set(fullKey, rest)
      base = rest
    }
  }
  return {
    ...base,
    ...(model.deployed?.last !== undefined ? { deployment: model.deployed.last } : {}),
  }
}

export function openQuestions(model: Model, packs: readonly PackManifest[], cacheKey?: string): Question[] {
  return reviewOf(model, packs, cacheKey).active
}

export function openQuestionsOf(model: Model, packs: readonly PackManifest[], cacheKey?: string): number {
  return openQuestions(model, packs, cacheKey).length
}

/**
 * What one diagram asks, with the answered ones left out as the review leaves them out — the list
 * every question the review counts comes from. The put-aside ones the engine has already left out.
 */
export function askedQuestions(model: Model, packs: readonly PackManifest[], cacheKey?: string): Question[] {
  return reviewOf(model, packs, cacheKey).open
}

export function openCountOf(model: Model, packs: readonly PackManifest[], cacheKey?: string): number {
  return reviewOf(model, packs, cacheKey).counts.questions
}

/** The facts a map row shows, worked out from one diagram. */
export function factsOf(diagram: StoredDiagram, packsOf: (model: Model) => readonly PackManifest[], live = false, nowMs = Date.now()): RowFacts {
  const packs = packsOf(diagram.model)
  const cacheKey = live ? undefined : `${diagram.id}@${diagram.savedAt}`
  const { counts } = reviewOf(diagram.model, packs, cacheKey)
  const checked = reviewStampOf(diagram.model)
  const fresh = cachedFreshnessOf(diagram.model, packs, packIdsOf(packs), cacheKey)
  const facets = diagramFacetsOf({ model: diagram.model, packs, counts, freshness: fresh, checked, nowMs })
  return {
    name: diagram.name,
    level: diagram.model.level,
    counts, questions: counts.questions,
    facets,
    ...(checked ? { checked, stale: isCheckedStale(checked, nowMs) } : {}),
    freshness: freshnessWords(fresh),
  }
}

function leafRow(diagram: StoredDiagram, said: RowFacts): MapRow {
  return {
    id: diagram.id,
    name: said.name,
    level: said.level,
    questions: said.questions,
    shared: false,
    depthBelow: 0,
    ...(said.checked ? { checked: said.checked } : {}),
    ...(said.stale ? { stale: true } : {}),
    ...(said.freshness !== undefined ? { freshness: said.freshness } : {}),
    ...(said.facets !== undefined ? { facets: said.facets } : {}),
    children: [],
  }
}

function branch(id: string, byId: ReadonlyMap<string, StoredDiagram>, facts: (diagram: StoredDiagram) => RowFacts, seen: Set<string>, depth: number, shared: boolean): MapRow {
  const diagram = byId.get(id)
  if (!diagram) return { id, name: id, level: undefined, questions: 0, shared, depthBelow: 0, children: [] }
  const said = facts(diagram)
  // A loop comes back to a diagram already on this path: shown as a leaf, so the map does not hang.
  if (seen.has(id) || depth > 256) return { ...leafRow(diagram, said), shared: true }
  seen.add(id)
  // The diagrams beneath are the ones that hang from this one's blocks, in the order of the blocks they hang from.
  const children = childrenOf(id, [...byId.values()]).map((child) => {
    const blockId = child.parent!.blockId
    const row = branch(child.id, byId, facts, seen, depth + 1, false)
    const hang = hangOfBlock(id, blockId, child.id, [...byId.values()])
    return hang !== undefined && hang !== 'inside' ? { ...row, view: hang.view } : row
  })
  seen.delete(id)
  // A named view is not a level of the system: it hangs beside its block and adds no depth (roadmap #199).
  const levels = children.filter((child) => child.view === undefined)
  const depthBelow = levels.length === 0 ? 0 : 1 + Math.max(...levels.map((child) => child.depthBelow))
  return {
    id: diagram.id,
    name: said.name,
    level: said.level,
    questions: said.questions,
    shared,
    depthBelow,
    ...(said.checked ? { checked: said.checked } : {}),
    ...(said.stale ? { stale: true } : {}),
    ...(said.freshness !== undefined ? { freshness: said.freshness } : {}),
    ...(said.facets !== undefined ? { facets: said.facets } : {}),
    children,
  }
}

function collectIds(row: MapRow): string[] {
  return [row.id, ...row.children.flatMap(collectIds)]
}

/** A diagram two parents open stands under both, and is marked as the same diagram in each place. */
function markShared(root: MapRow): void {
  const counts = new Map<string, number>()
  const walk = (row: MapRow) => {
    counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
    for (const child of row.children) walk(child)
  }
  walk(root)
  const mark = (row: MapRow) => {
    if ((counts.get(row.id) ?? 0) > 1) row.shared = true
    for (const child of row.children) mark(child)
  }
  mark(root)
}
