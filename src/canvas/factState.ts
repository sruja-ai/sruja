import { isNote } from '../model/notes.ts'
import { isGroup } from '../model/groups.ts'
import { isConfirmed, needsConfirmation } from '../model/evidence.ts'
import { isFromPartialSource, isUnknownSetting } from '../model/serviceSettings.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from '../model/types.ts'
import { fieldsOfNode } from '../packs/properties.ts'
import type { PackManifest } from '../packs/types.ts'

export type FactState = 'confirmed' | 'assumed' | 'unknown' | 'none'

export type ItemFact = {
  state: FactState
  assumed: boolean
  unknown: boolean
  assumedKeys: string[]
  unknownKeys: string[]
}

export const NO_FACT: ItemFact = {
  state: 'none',
  assumed: false,
  unknown: false,
  assumedKeys: [],
  unknownKeys: [],
}

function classifyEvidence(evidence: EvidenceRecord | undefined): {
  hasEntries: boolean
  allConfirmed: boolean
  assumedKeys: string[]
  unknownKeys: string[]
} {
  if (!evidence) return { hasEntries: false, allConfirmed: false, assumedKeys: [], unknownKeys: [] }
  const entries = Object.entries(evidence)
  if (entries.length === 0) return { hasEntries: false, allConfirmed: false, assumedKeys: [], unknownKeys: [] }

  const assumedKeys: string[] = []
  const unknownKeys: string[] = []
  let allConfirmed = true
  for (const [key, entry] of entries) {
    if (!isConfirmed(entry)) allConfirmed = false
    if (entry.certainty === 'unknown') unknownKeys.push(key)
    else if (needsConfirmation(entry)) assumedKeys.push(key)
  }
  return { hasEntries: true, allConfirmed, assumedKeys, unknownKeys }
}

/**
 * Derives canvas fact state for a block using only the existing evidence model.
 * Confirmation is never inferred from value presence or human origin alone.
 */
export function nodeFactState(node: ModelNode, packs: readonly PackManifest[]): ItemFact {
  const { hasEntries, allConfirmed, assumedKeys, unknownKeys } = classifyEvidence(node.evidence)
  const missing = fieldsOfNode(packs, node.type)
    .filter((field) => isUnknownSetting(packs, node, field.key))
    .map((field) => field.key)

  unknownKeys.push(...missing)
  const assumed = assumedKeys.length > 0
  const unknown = unknownKeys.length > 0
  const state: FactState = assumed
    ? 'assumed'
    : unknown
      ? 'unknown'
      : hasEntries && allConfirmed
        ? 'confirmed'
        : 'none'

  return { state, assumed, unknown, assumedKeys, unknownKeys }
}

/**
 * Derives canvas fact state for a connection using only the existing evidence model.
 * Confirmation is never inferred from value presence or human origin alone.
 */
export function edgeFactState(edge: ModelEdge): ItemFact {
  const { hasEntries, allConfirmed, assumedKeys, unknownKeys } = classifyEvidence(edge.evidence)
  const assumed = assumedKeys.length > 0
  if (!allConfirmed && isFromPartialSource(edge.evidence) && !unknownKeys.includes('')) unknownKeys.push('')
  const unknown = unknownKeys.length > 0
  const state: FactState = assumed
    ? 'assumed'
    : unknown
      ? 'unknown'
      : hasEntries && allConfirmed
        ? 'confirmed'
        : 'none'

  return {
    state,
    assumed,
    unknown,
    assumedKeys,
    unknownKeys,
  }
}

/** Count each block or connection once, even when several settings need a check. */
export function assumptionCount(model: Model, labelsOnly = false): number {
  let count = 0
  for (const item of [...model.nodes, ...model.edges]) {
    if ('type' in item && (isNote(item) || (labelsOnly && isGroup(item)))) continue
    if (classifyEvidence(item.evidence).assumedKeys.length) count++
  }
  return count
}
