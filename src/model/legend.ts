import { outlineOf } from './blockShapes.ts'
import type { BlockShape } from './blockShapes.ts'
import { callOf } from './connections.ts'
import { isNote } from './notes.ts'
import { GROUP_KINDS, groupKind, isGroup } from './groups.ts'
import type { GroupKind } from './groups.ts'
import type { Model } from './types.ts'
import { iconOf, paletteEntry, typeLabel } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'

/*
 * The key to a diagram: what each colour stands for, what the kinds of line mean, which kinds
 * of group there are. It is worked out from what is in the diagram and never stored, so it cannot
 * drift from what it explains. The panel on the canvas and an exported picture both draw from here.
 */

/** A kind of block in the diagram, and how it is drawn. */
export type LegendBlock = {
  type: string
  label: string
  /** The colour of its type, as on the canvas. Nothing for a type no active pack defines, which is drawn grey. */
  colour?: string
  icon?: string
  shape?: BlockShape
}

export type Legend = {
  /** Each kind of block once, in the order the blocks first come in the diagram. */
  blocks: LegendBlock[]
  /** Whether there are lines that wait for an answer, and lines that do not. */
  waits: boolean
  sends: boolean
  unspecified: boolean
  /** The kinds of group in the diagram. */
  groups: GroupKind[]
  /** Whether anything opens another diagram. */
  opens: boolean
}

/** What the kinds of line mean, in words. */
export const LINE_MEANING = { waits: 'Waits for an answer: a call, a read or a write', sends: 'Does not wait: sends, takes, streams or depends', unspecified: 'Interaction unspecified' } as const

export function legendLines(legend: Legend) {
  return (['waits', 'sends', 'unspecified'] as const).filter((kind) => legend[kind])
}

/** What the mark on a corner means, in words. */
export const OPENS_MEANING = 'Opens another diagram'

/** The key to a diagram, from what is in it. */
export function legendOf(model: Model, packs: readonly PackManifest[]): Legend {
  const blocks = new Map<string, LegendBlock>()
  for (const node of model.nodes) {
    // A group is in the key by its kind, not as a block, and a note stands for nothing but its words. Show each combination of type and outline once.
    if (isGroup(node) || isNote(node)) continue
    const entry = paletteEntry(packs, node.type)
    const shape = outlineOf(model, node)
    const key = JSON.stringify([node.type, shape])
    if (blocks.has(key)) continue
    blocks.set(key, { ...(shape === 'card' ? {} : { shape }), type: node.type, label: typeLabel(packs, node.type),
      ...(entry?.colour ? { colour: entry.colour } : {}), icon: iconOf(packs, node.type),
    })
  }
  return {
    blocks: [...blocks.values()],
    waits: model.edges.some((edge) => callOf(edge) === 'sync'),
    unspecified: model.edges.some((edge) => callOf(edge) === 'unspecified'),
    sends: model.edges.some((edge) => callOf(edge) === 'async'),
    groups: GROUP_KINDS.filter((kind) => model.nodes.some((node) => isGroup(node) && groupKind(node) === kind)),
    opens: model.nodes.some((node) => node.opens !== undefined),
  }
}
