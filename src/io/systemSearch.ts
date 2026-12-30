import type { StoredDiagram } from './storage.ts'
import { viewsOfBlock } from './systems.ts'
import { ABOUT_FIELDS, resolveAbout } from '../model/about.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { isStandIn, standInRef } from '../model/standIn.ts'
import type { Model, ModelNode } from '../model/types.ts'

/*
 * Search the whole system (spec 19, N.3). The search box, or Ctrl/Cmd+K, finds blocks by name
 * across every diagram of the system on screen, not only this one — and by what they say about
 * themselves: owner, runbook, docs and the rest (roadmap #167), with the resolved values a block
 * inherits. Each result names its diagram and level. A block's inspector lists every diagram where
 * it appears: the original and every stand-in that follows it.
 */

/** One named view a block carries: its label, and the diagram it shows (roadmap #199). */
export type SearchView = { label: string; diagramId: string; diagramName: string }

/** One hit: a block by name, in the diagram that holds it. */
export type SearchHit = {
  diagramId: string
  diagramName: string
  level: (typeof LEVEL_LABEL)[keyof typeof LEVEL_LABEL] | undefined
  blockId: string
  name: string
  /** How the block stands there: drawn in full, or as a stand-in for one elsewhere. */
  kind: 'original' | 'stand-in'
  /** Which About field matched and what it says, when the name did not. Absent for a name match. */
  why?: string
  /** The named views the block carries beside its inside (roadmap #199). */
  views?: SearchView[]
}

/** What searching the system gives back: up to `limit` hits, and how many blocks matched in all. */
export type SearchResults = {
  hits: SearchHit[]
  total: number
}

/** The text of an About value a query may match: the stored words, and the URL read out — percent-encoding decoded, punctuation as spaces. */
function readableWords(value: string): string {
  const lower = value.toLowerCase()
  let decoded = lower
  try {
    // Decoding can bring back uppercase letters (%43heckout is Checkout), so lowercase again.
    decoded = decodeURIComponent(lower).toLowerCase()
  } catch {
    // A value that is not valid percent-encoding is matched as it is stored.
  }
  return `${lower} ${decoded} ${decoded.split(/[^a-z0-9]+/).join(' ')}`
}

/** One field of a block's resolved About that all the query words appear in, the owner first. */
function aboutMatch(diagram: StoredDiagram, node: ModelNode, words: readonly string[]): string | undefined {
  const resolved = resolveAbout(diagram.model.nodes, diagram.model.about, node.id)
  for (const field of ABOUT_FIELDS) {
    const value = resolved[field.key]?.value
    if (value === undefined) continue
    const haystack = readableWords(value)
    if (words.every((word) => haystack.includes(word))) return `${field.key}: ${value}`
  }
  return undefined
}

/**
 * Finds blocks whose name contains the words asked for, then blocks whose About says them (roadmap
 * #167), across every diagram given. Matching is case-insensitive by the words as they appear; a
 * block matches once, the name before the About; results come in the order the diagrams are kept,
 * capped at `limit` while `total` counts every match.
 */
export function searchSystem(diagrams: readonly StoredDiagram[], query: string, limit = 50): SearchResults {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { hits: [], total: 0 }
  const hits: SearchHit[] = []
  let total = 0
  const take = (hit: SearchHit) => {
    total++
    if (hits.length < limit) hits.push(hit)
  }
  // The named views a block carries, read from the diagrams given: a reader follows one from the block.
  const viewsAt = (diagram: StoredDiagram, node: ModelNode): { views?: SearchView[] } => {
    const views = viewsOfBlock(diagram.id, node.id, diagrams).map((shown): SearchView => ({
      label: node.views?.find((view) => view.diagram === shown.id)?.label ?? shown.name,
      diagramId: shown.id,
      diagramName: shown.name,
    }))
    return views.length > 0 ? { views } : {}
  }
  for (const diagram of diagrams) {
    for (const node of diagram.model.nodes) {
      const name = node.name.toLowerCase()
      if (!words.every((word) => name.includes(word))) continue
      take({
        diagramId: diagram.id,
        diagramName: diagram.name,
        level: diagram.model.level === undefined ? undefined : LEVEL_LABEL[diagram.model.level],
        blockId: node.id,
        name: node.name,
        kind: isStandIn(node) ? 'stand-in' : 'original',
        ...viewsAt(diagram, node),
      })
    }
  }
  for (const diagram of diagrams) {
    for (const node of diagram.model.nodes) {
      const name = node.name.toLowerCase()
      if (words.every((word) => name.includes(word))) continue
      const why = aboutMatch(diagram, node, words)
      if (why === undefined) continue
      take({
        diagramId: diagram.id,
        diagramName: diagram.name,
        level: diagram.model.level === undefined ? undefined : LEVEL_LABEL[diagram.model.level],
        blockId: node.id,
        name: node.name,
        kind: isStandIn(node) ? 'stand-in' : 'original',
        why,
        ...viewsAt(diagram, node),
      })
    }
  }
  return { hits, total }
}

/** Everywhere a block is drawn: the original, and every stand-in that follows it (N.1). */
export function appearsIn(diagrams: readonly StoredDiagram[], at: { diagramId: string; blockId: string }): SearchHit[] {
  const here = diagrams.find((diagram) => diagram.id === at.diagramId)
  const node = here?.model.nodes.find((one) => one.id === at.blockId)
  if (!here || !node) return []

  // The original is the block itself, unless this one is a stand-in for another.
  const ref = standInRef(node)
  const origins: { diagramId: string; blockId: string }[] = ref
    ? [{ diagramId: ref.diagram, blockId: ref.block }]
    : [{ diagramId: at.diagramId, blockId: at.blockId }]

  const found: SearchHit[] = []
  for (const origin of origins) {
    const diagram = diagrams.find((one) => one.id === origin.diagramId)
    const original = diagram?.model.nodes.find((one) => one.id === origin.blockId)
    if (diagram && original) {
      found.push({
        diagramId: diagram.id,
        diagramName: diagram.name,
        level: diagram.model.level === undefined ? undefined : LEVEL_LABEL[diagram.model.level],
        blockId: original.id,
        name: original.name,
        kind: 'original',
      })
    }
  }

  // Every stand-in that points at the original, in any diagram.
  const origin = origins[0]!
  for (const diagram of diagrams) {
    for (const candidate of diagram.model.nodes) {
      const to = standInRef(candidate)
      if (!to || to.diagram !== origin.diagramId || to.block !== origin.blockId) continue
      if (diagram.id === origin.diagramId && candidate.id === origin.blockId) continue
      found.push({
        diagramId: diagram.id,
        diagramName: diagram.name,
        level: diagram.model.level === undefined ? undefined : LEVEL_LABEL[diagram.model.level],
        blockId: candidate.id,
        name: candidate.name,
        kind: 'stand-in',
      })
    }
  }
  return found
}

/** The block in a model that a search hit names, when that diagram is open. */
export function blockOf(model: Model, blockId: string): ModelNode | undefined {
  return model.nodes.find((node) => node.id === blockId)
}
