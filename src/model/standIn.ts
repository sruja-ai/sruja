import type { Model, ModelNode, StandInRef } from './types.ts'

/*
 * A stand-in is a block in one diagram that only stands for one drawn in full in another. It
 * records which block that is, in which diagram, so its name and type can follow the original.
 * Its place, size and connections stay its own. An older file writes `"standIn": true` and is
 * upgraded when its diagram is opened, when the original can be named without doubt.
 */

/** A stand-in, whether it is the old `true` form or one that names its original. */
export function isStandIn(node: Pick<ModelNode, 'standIn'>): boolean {
  return node.standIn === true || isRef(node.standIn)
}

export function isRef(value: unknown): value is StandInRef {
  return typeof value === 'object' && value !== null && typeof (value as StandInRef).diagram === 'string' && typeof (value as StandInRef).block === 'string'
}

/** Where the original is drawn in full, when the stand-in names it. */
export function standInRef(node: Pick<ModelNode, 'standIn'>): StandInRef | undefined {
  return isRef(node.standIn) ? node.standIn : undefined
}

/** Name and type follow the original. When it is gone, the stand-in keeps the last ones it had. */
export function followingOriginal(node: ModelNode, original: ModelNode | undefined): ModelNode {
  if (!isRef(node.standIn) || !original) return node
  if (node.name === original.name && node.type === original.type) return node
  return { ...node, name: original.name, type: original.type }
}

/**
 * Upgrades an old `"standIn": true` to one that names its original: the block in the diagram it
 * opens, with the same name. There must be exactly one such block; anything else is left as it is.
 * A stand-in that already names its original, or one that opens nothing, is left as it is.
 */
export function upgradedStandIn(node: ModelNode, parent: Model | undefined): ModelNode {
  if (node.standIn !== true || !parent) return node
  const opened = node.opens
  if (opened === undefined) return node
  const matches = parent.nodes.filter((candidate) => candidate.name === node.name)
  if (matches.length !== 1) return node
  const original = matches[0]
  if (!original) return node
  return { ...node, standIn: { diagram: opened, block: original.id } }
}

/**
 * Brings a diagram's stand-ins up to date against the diagrams kept around it: each names its
 * original when it can, and takes that original's name and type. One whose original is gone keeps
 * its own name and type. `around` looks a diagram up by id.
 */
export function followingAll(model: Model, around: (diagramId: string) => Model | undefined): Model {
  let changed = false
  const nodes = model.nodes.map((node) => {
    if (!isStandIn(node)) return node
    const parent = node.opens === undefined ? undefined : around(node.opens)
    const upgraded = upgradedStandIn(node, parent)
    const next = followingOriginal(upgraded, originalOf(upgraded, around))
    if (next === node) return node
    changed = true
    return next
  })
  return changed ? { ...model, nodes } : model
}

/** The original a stand-in stands for, when that block is still in the diagrams around it. */
export function originalOf(node: ModelNode, around: (diagramId: string) => Model | undefined): ModelNode | undefined {
  const ref = standInRef(node)
  if (ref === undefined) return undefined
  return around(ref.diagram)?.nodes.find((candidate) => candidate.id === ref.block)
}
