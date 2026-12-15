import type { StoredDiagram } from './storage.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { isStandIn, standInRef } from '../model/standIn.ts'
import type { Model, ModelNode } from '../model/types.ts'

/*
 * Search the whole system (spec 19, N.3). The search box, or Ctrl/Cmd+K, finds blocks by name
 * across every diagram of the system on screen, not only this one. Each result names its diagram
 * and level. A block's inspector lists every diagram where it appears: the original and every
 * stand-in that follows it.
 */

/** One hit: a block by name, in the diagram that holds it. */
export type SearchHit = {
  diagramId: string
  diagramName: string
  level: (typeof LEVEL_LABEL)[keyof typeof LEVEL_LABEL] | undefined
  blockId: string
  name: string
  /** How the block stands there: drawn in full, or as a stand-in for one elsewhere. */
  kind: 'original' | 'stand-in'
}

/**
 * Finds blocks whose name contains the words asked for, across every diagram given. Matching is
 * case-insensitive and by whole words as they appear in the name; results come in the order the
 * diagrams are kept, original before stand-in.
 */
export function searchSystem(diagrams: readonly StoredDiagram[], query: string, limit = 50): SearchHit[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const hits: SearchHit[] = []
  for (const diagram of diagrams) {
    for (const node of diagram.model.nodes) {
      const name = node.name.toLowerCase()
      if (!words.every((word) => name.includes(word))) continue
      hits.push({
        diagramId: diagram.id,
        diagramName: diagram.name,
        level: diagram.model.level === undefined ? undefined : LEVEL_LABEL[diagram.model.level],
        blockId: node.id,
        name: node.name,
        kind: isStandIn(node) ? 'stand-in' : 'original',
      })
      if (hits.length >= limit) return hits
    }
  }
  return hits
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
