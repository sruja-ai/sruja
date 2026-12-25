import type { PaletteEntry } from '../packs/types.ts'
import { isRecord } from './guards.ts'
import type { JsonValue, Model } from './types.ts'

export const BLOCK_SHAPES = ['card', 'cylinder', 'hexagon', 'pill', 'document'] as const
export type BlockShape = typeof BLOCK_SHAPES[number]
export type BlockShapes = Record<string, JsonValue>

export function knownBlockShape(value: unknown): value is BlockShape {
  return BLOCK_SHAPES.some((shape) => value === shape)
}

export function blockShapeValue(shapes: BlockShapes | undefined, type: string): JsonValue | undefined {
  return shapes && Object.hasOwn(shapes, type) ? shapes[type] : undefined
}

export function outlineOf(model: Model, node: Model['nodes'][number]): BlockShape {
  return knownBlockShape(node.outline) ? node.outline : shapeOf(model, node.type)
}

/** An unset outline follows the custom type it extends. */
export function shapeOf({ blocks, blockShapes }: Pick<Model, 'blocks' | 'blockShapes'>, type: string): BlockShape {
  if (!blockShapes) return 'card'
  const seen = new Set<string>()
  for (let entry = blocks?.findLast((one) => one.type === type); entry && !seen.has(entry.type); entry = blocks?.findLast((one) => one.type === entry?.extends)) {
    const shape = blockShapeValue(blockShapes, entry.type)
    if (shape !== undefined) return knownBlockShape(shape) ? shape : 'card'
    seen.add(entry.type)
  }
  return 'card'
}

const SHAPES_INVALID_MSG = 'blockShapes: is not an object, so it is left out'

/** Leaves out shapes that are not a map, when a diagram is opened directly from browser storage. */
export function withReadableBlockShapes(model: Model, warnings: string[] = []): Model {
  if (model.blockShapes === undefined || isRecord(model.blockShapes)) return model
  warnings.push(SHAPES_INVALID_MSG)
  const { blockShapes: _shapes, ...rest } = model
  return rest
}

/** Keeps shapes for defined types, including values from newer versions. */
export function cleanBlockShapes(raw: unknown, blocks: readonly PaletteEntry[], warnings?: string[]): BlockShapes | undefined {
  if (raw === undefined) return
  if (!isRecord(raw)) {
    warnings?.push(SHAPES_INVALID_MSG)
    return
  }
  const kept = Object.entries(raw).filter((entry): entry is [string, JsonValue] => {
    const [type, shape] = entry
    if (shape === 'card' || !blocks.some((entry) => entry.type === type)) return false
    if (warnings && !knownBlockShape(shape)) warnings.push(`blockShapes.${type}: unknown shape, drawn as a card`)
    // The value came from JSON, and a deeply nested one would overflow the stack of a recursive check.
    return shape !== undefined
  })
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Applies an outline to a new model object. The default is represented by absence. */
export function setBlockShape(model: Model, type: string, shape: JsonValue | undefined): Model {
  if (shape === 'card') shape = undefined
  if (shape === blockShapeValue(model.blockShapes, type)) return model
  const shapes = { ...model.blockShapes, [type]: shape }
  if (shape === undefined) delete shapes[type]
  const next = { ...model }
  if (Object.keys(shapes).length) next.blockShapes = shapes as BlockShapes
  else delete next.blockShapes
  return next
}
