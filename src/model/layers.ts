import { boundsOf, rectOf } from './groups.ts'
import type { Rect } from './groups.ts'
import { isNote } from './notes.ts'
import type { Point } from './ops.ts'
import type { Layer, Model, ModelNode } from './types.ts'

/*
 * Layers: the stages or concerns of the system, drawn as bands behind the diagram. A layer is a
 * lens, not a container: it crosses groups, and a block is in at most one. A band is not stored.
 * It is worked out from where the blocks of its layer are, so it always holds them.
 */

export const LAYER_ORIENTATIONS = ['column', 'row'] as const
type LayerOrientation = (typeof LAYER_ORIENTATIONS)[number]

/** What each direction is called, and which band it draws. */
export const ORIENTATION_LABEL: Record<LayerOrientation, string> = { column: 'Runs down', row: 'Runs across' }

/** Space left between the edge of a band and the blocks it holds. */
const BAND_PADDING = 28

/** The layers of a diagram in the order their bands are drawn. Nothing when it has none. */
export function layersOf(model: Model): Layer[] {
  return sortedLayers(model.layers ?? [])
}

/** Layers with the smallest `order` first. Ones with the same order keep their places. */
export function sortedLayers(layers: readonly Layer[]): Layer[] {
  return layers.map((layer, index) => ({ layer, index })).toSorted((a, b) => a.layer.order - b.layer.order || a.index - b.index).map(({ layer }) => layer)
}

/** The name of a new layer, "Layer 1", "Layer 2", after the ones already taken. */
function freshName(layers: readonly Layer[]): string {
  const taken = new Set(layers.map((layer) => layer.name))
  let n = 1
  while (taken.has(`Layer ${n}`)) n++
  return `Layer ${n}`
}

/** A new layer at the end, drawn as a column. Its id says what it is, so it reads "layer1". */
export function addLayer(model: Model): Model {
  const layers = layersOf(model)
  let n = 1
  while (layers.some((layer) => layer.id === `layer${n}`)) n++
  const layer: Layer = { id: `layer${n}`, name: freshName(layers), order: layers.length, orientation: 'column' }
  return { ...model, layers: [...layers, layer] }
}

/**
 * Adds the layers given that the diagram does not have yet, after its own and in the order given.
 * One it already has, by id, is left as it is.
 */
export function addLayers(model: Model, offered: readonly Layer[]): Model {
  const own = layersOf(model)
  const have = new Set(own.map((layer) => layer.id))
  const last = own.reduce((largest, layer) => Math.max(largest, layer.order), -1)
  const fresh = offered.filter((layer) => !have.has(layer.id)).map((layer, index) => ({ id: layer.id, name: layer.name, order: last + 1 + index, orientation: layer.orientation }))
  if (fresh.length === 0) return model
  return { ...model, layers: [...own, ...fresh] }
}

/** What can be changed on a layer. Its order is changed with `moveLayer`. */
export type LayerPatch = { name?: string; orientation?: LayerOrientation }

export function updateLayer(model: Model, id: string, patch: LayerPatch): Model {
  const layers = layersOf(model)
  const layer = layers.find((candidate) => candidate.id === id)
  if (!layer) return model
  const next = { ...layer, ...patch }
  if (JSON.stringify(next) === JSON.stringify(layer)) return model
  return { ...model, layers: layers.map((candidate) => (candidate.id === id ? next : candidate)) }
}

/** Takes a layer away. The blocks that were in it are in no layer after that. */
export function removeLayer(model: Model, id: string): Model {
  const layers = layersOf(model)
  if (!layers.some((layer) => layer.id === id)) return model
  const rest = layers.filter((layer) => layer.id !== id)
  // The last layer gone, the list goes too, so the file is as it was before there were any.
  const without = rest.length === 0 ? withoutKey(model, 'layers') : { ...model, layers: rest }
  return { ...without, nodes: model.nodes.map((node) => (node.layer === id ? withoutKey(node, 'layer') : node)) }
}

/** Moves a layer one place along the order. Nothing happens at either end. */
export function moveLayer(model: Model, id: string, direction: -1 | 1): Model {
  const layers = layersOf(model)
  const index = layers.findIndex((layer) => layer.id === id)
  const other = layers[index + direction]
  if (index < 0 || !other) return model
  // Orders are renumbered along the list, so they stay whole numbers one apart.
  const moved = layers.filter((layer) => layer.id !== id)
  moved.splice(index + direction, 0, layers[index]!)
  return { ...model, layers: moved.map((layer, at) => (layer.order === at ? layer : { ...layer, order: at })) }
}

/**
 * Puts a block in a layer, or in none when the id is null. A layer that is not in the diagram
 * is refused, so no block ever names one that is not there.
 */
export function setLayer(model: Model, nodeId: string, layerId: string | null): Model {
  const node = model.nodes.find((candidate) => candidate.id === nodeId)
  if (!node) return model
  if (layerId === null) return node.layer === undefined ? model : { ...model, nodes: model.nodes.map((candidate) => (candidate.id === nodeId ? withoutKey(candidate, 'layer') : candidate)) }
  if (node.layer === layerId || !layersOf(model).some((layer) => layer.id === layerId)) return model
  return { ...model, nodes: model.nodes.map((candidate) => (candidate.id === nodeId ? { ...candidate, layer: layerId } : candidate)) }
}

// An undefined value would be written into the file, so the key is taken away instead.
function withoutKey<T extends object>(value: T, key: keyof T): T {
  const copy = { ...value }
  delete copy[key]
  return copy
}

/** Where a layer's band goes on the canvas. */
export type Band = { layer: Layer; x: number; y: number; w: number; h: number; blocks: number }

/** The nodes the bands are drawn around: every one but a note, which is beside the diagram rather than in a stage of it, and those in `except`, which are being dragged. */
export function nodesInBands(model: Model, except: ReadonlySet<string> = new Set()): ModelNode[] {
  return model.nodes.filter((node) => !except.has(node.id) && !isNote(node))
}

/**
 * The band of each layer: round the blocks in it along the way the band runs, and across the
 * whole diagram the other way, so the bands of a diagram cover it edge to edge. A layer with no
 * blocks has no band.
 *
 * Bands that run different ways do not lie on top of each other. A band that runs down stops
 * where one that runs across begins, when everything in its own layer is below that one, and the
 * same at its other end. So a band across the top, such as governance, has the top of the diagram
 * to itself, and the bands under it start beneath it. A band that runs across stops the same way
 * at the side of one that runs down, when everything in its own layer is clear of that one, unless
 * that band already stopped short of it: then the corner between them is its own, and not
 * nobody's.
 *
 * A band is never split. Where one that runs the other way lies among its blocks, it is left as
 * it was, across the whole diagram, and the two overlap there as they always did.
 */
export function bandsOf(model: Model, except: ReadonlySet<string> = new Set()): Band[] {
  const kept = nodesInBands(model, except)
  const everything = boundsOf(kept.map((node) => rectOf(model, node.id)))
  if (!everything) return []

  const bands: Band[] = []
  const blocksOf = new Map<string, Rect>()
  for (const layer of layersOf(model)) {
    const blocks = kept.filter((node) => node.layer === layer.id)
    const own = boundsOf(blocks.map((node) => rectOf(model, node.id)))
    if (!own) continue
    blocksOf.set(layer.id, own)
    bands.push(
      layer.orientation === 'column'
        ? { layer, x: own.x - BAND_PADDING, w: own.w + 2 * BAND_PADDING, y: everything.y - BAND_PADDING, h: everything.h + 2 * BAND_PADDING, blocks: blocks.length }
        : { layer, y: own.y - BAND_PADDING, h: own.h + 2 * BAND_PADDING, x: everything.x - BAND_PADDING, w: everything.w + 2 * BAND_PADDING, blocks: blocks.length },
    )
  }

  const columns = bands.filter((band) => band.layer.orientation === 'column')
  const rows = bands.filter((band) => band.layer.orientation === 'row')

  // The bands that run down stop short of the ones that run across, each as the others are before any is moved.
  const stopped = new Map<string, Set<string>>()
  for (const band of columns) {
    const own = blocksOf.get(band.layer.id)!
    const above = rows.filter((row) => row.y + row.h <= own.y)
    const below = rows.filter((row) => row.y >= own.y + own.h)
    if (above.length > 0 || below.length > 0) stopped.set(band.layer.id, new Set([...above, ...below].map((row) => row.layer.id)))
    const top = above.reduce((lowest, row) => Math.max(lowest, row.y + row.h), band.y)
    const bottom = below.reduce((highest, row) => Math.min(highest, row.y), band.y + band.h)
    band.y = top
    band.h = bottom - top
  }
  for (const band of rows) {
    const own = blocksOf.get(band.layer.id)!
    // A band that stopped short of this one gives it the corner between them, and is not in its way.
    const clearOf = (column: Band): boolean => !stopped.get(column.layer.id)?.has(band.layer.id)
    const left = columns.filter((column) => column.x + column.w <= own.x && clearOf(column)).reduce((furthest, column) => Math.max(furthest, column.x + column.w), band.x)
    const right = columns.filter((column) => column.x >= own.x + own.w && clearOf(column)).reduce((nearest, column) => Math.min(nearest, column.x), band.x + band.w)
    band.x = left
    band.w = right - left
  }
  return bands
}

/**
 * The band a point on the canvas is in. Where bands overlap, the smallest one wins, as the one
 * drawn round the fewest blocks. The blocks in `except` are left out of every band, so a block
 * being dragged does not bring its own band along with it.
 */
export function bandAt(model: Model, point: Point, except: ReadonlySet<string> = new Set()): Layer | undefined {
  let found: Band | undefined
  for (const band of bandsOf(model, except)) {
    if (point.x < band.x || point.y < band.y || point.x > band.x + band.w || point.y > band.y + band.h) continue
    if (!found || band.w * band.h < found.w * found.h) found = band
  }
  return found?.layer
}

/** The layer a block lands in when it is put where its middle is at a point on the canvas: the band there, or none. Its own band does not count, so it can leave its layer. */
export function layerAt(model: Model, id: string, at: Point): string | null {
  const { w, h } = rectOf(model, id)
  return bandAt(model, { x: at.x + w / 2, y: at.y + h / 2 }, new Set([id]))?.id ?? null
}
