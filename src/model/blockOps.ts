import { cleanAbout } from './about.ts'
import { without } from './connections.ts'
import { evidenceAfterChange } from './evidence.ts'
import type { BlockAbout, Model, ModelNode, Props, StandInRef } from './types.ts'

/**
 * What can be changed on a block. `props` is merged into the properties already there, and the
 * properties in `removeProps` are taken away, as if they had never been stored.
 */
export type BlockPatch = {
  name?: string
  notes?: string
  props?: Props
  removeProps?: readonly string[]
  locked?: boolean
  outline?: ModelNode['outline'] | null
  opens?: string | null
  standIn?: boolean | StandInRef
  about?: BlockAbout
}

export function updateBlock(model: Model, id: string, patch: BlockPatch): Model {
  return { ...model, nodes: model.nodes.map((node) => (node.id === id ? patched(node, patch) : node)) }
}

function patched(node: ModelNode, patch: BlockPatch): ModelNode {
  const next = { ...node }
  if (patch.name !== undefined) next.name = patch.name
  if (patch.props || patch.removeProps) {
    const removed = patch.removeProps ?? []
    const merged = { ...node.props, ...patch.props }
    // Only a value that really changed drops its confirmation, and only a property that went away drops its entry.
    const changed = Object.keys(patch.props ?? {}).filter((key) => JSON.stringify(node.props[key]) !== JSON.stringify(merged[key]))
    next.props = without(merged, removed)
    const evidence = evidenceAfterChange(node.evidence, changed, removed)
    if (evidence === undefined) delete next.evidence
    else next.evidence = evidence
  }
  if (patch.outline === null) delete next.outline
  else if (patch.outline !== undefined) next.outline = patch.outline
  if (patch.notes === '') delete next.notes
  else if (patch.notes !== undefined) next.notes = patch.notes
  // Unlocked is the usual state, so it is left out of the file rather than written as false.
  if (patch.locked === true) next.locked = true
  else if (patch.locked === false) delete next.locked
  // A block that opens no other diagram says nothing about it in the file.
  if (patch.opens) next.opens = patch.opens
  else if (patch.opens === null) delete next.opens
  if (patch.standIn === true) next.standIn = true
  else if (patch.standIn === false) delete next.standIn
  else if (typeof patch.standIn === 'object' && patch.standIn !== null) next.standIn = { ...patch.standIn }
  if (patch.about !== undefined) {
    const cleaned = cleanAbout({ ...node.about, ...patch.about })
    if (cleaned) next.about = cleaned
    else delete next.about
  }
  return next
}

/** Changes the blocks named, and only those. Several change together, so the caller makes one undo step of it. */
export function updateBlocks(model: Model, ids: readonly string[], patch: BlockPatch): Model {
  const chosen = new Set(ids)
  return { ...model, nodes: model.nodes.map((node) => (chosen.has(node.id) ? patched(node, patch) : node)) }
}
