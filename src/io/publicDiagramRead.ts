// Checks an unknown value as the public copy of a diagram. The share service runs this before it
// stores or draws anything, and refuses whatever is outside the format. A refusal names the place
// and the fault, and never repeats text that came from the file, so a log cannot be poisoned: a
// key is named only when it is one of this format's own.
import { BLOCK_SHAPES, type BlockShape } from '../model/blockShapes.ts'
import { GROUP_KINDS } from '../model/groups.ts'
import type { PackRef, Props } from '../model/types.ts'
import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import { isKindOf, paletteEntry } from '../packs/resolve.ts'
import type { PackManifest, PropField } from '../packs/types.ts'
import { PUBLIC_EDGE_ID, PUBLIC_FORMAT, PUBLIC_LAYER_ID, PUBLIC_LIMITS, PUBLIC_LINES, PUBLIC_LICENCES, PUBLIC_NODE_ID, PUBLIC_SIDES, PUBLIC_VERSION, PUBLIC_WAYPOINTS, publicBytes, publicText, publicValue, publicVersion } from './publicDiagramFormat.ts'
import type { PublicDiagram, PublicEdge, PublicLayer, PublicLicence, PublicNode, PublicRouting } from './publicDiagramFormat.ts'

export type PublicRead = { ok: true; diagram: PublicDiagram } | { ok: false; reason: string }

const TOP_KEYS = ['format', 'version', 'title', 'licence', 'packs', 'layers', 'nodes', 'edges']
const NODE_KEYS = ['id', 'type', 'name', 'outline', 'parent', 'layer', 'layout', 'props']
const EDGE_KEYS = ['id', 'from', 'to', 'line', 'label', 'props', 'routing']
const ROUTING_KEYS = ['from', 'to', 'waypoints', 'labelAt']
const LAYER_KEYS = ['id', 'name', 'order', 'orientation']
const PACK_KEYS = ['id', 'version']

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const unit = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
const place = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= PUBLIC_LIMITS.position

/** The reason `value` cannot be a key set of `allowed` at `where`, or null when every key is one of them. The key itself is not named, because it came from the file. */
function extraKey(value: Record<string, unknown>, allowed: readonly string[], where: string): string | null {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) return `${where}: a key that is not part of the format`
  return null
}

/** The reason `value` is not a place and size for a block at `where`, or null. Every number is finite and within the position limit, and the size is at least one. */
function layoutFault(value: unknown, where: string): string | null {
  if (!object(value)) return `${where}: not a place`
  const extra = extraKey(value, ['x', 'y', 'w', 'h'], where)
  if (extra) return extra
  for (const axis of ['x', 'y', 'w', 'h']) {
    const number = value[axis]
    if (!place(number)) return `${where}.${axis}: not a number within ${PUBLIC_LIMITS.position}`
  }
  return (value.w as number) < 1 || (value.h as number) < 1 ? `${where}: a size of nothing` : null
}

/** The reason `value` cannot be the settings of a block or a connection at `where`, or null. A group may also carry its kind. */
function propsFault(value: unknown, fields: readonly PropField[], where: string, group: boolean): string | null {
  if (!object(value)) return `${where}: not a set of settings`
  const byKey = new Map(fields.map((field) => [field.key, field]))
  for (const [key, setting] of Object.entries(value)) {
    if (setting === null || setting === undefined) return `${where}: a setting left empty`
    if (key === 'kind' && group) {
      if (typeof setting !== 'string' || !(GROUP_KINDS as readonly string[]).includes(setting)) return `${where}.kind: not a kind of group`
      continue
    }
    const field = byKey.get(key)
    if (field === undefined) return `${where}: a setting this kind does not have`
    if (field.type === 'text' || field.type === 'multienum') return `${where}.${key}: a setting that is not kept`
    if (!publicValue(field, setting)) return `${where}.${key}: not a value its field takes`
  }
  return null
}

/** The reason `value` cannot be where a connection leaves or enters a block, or null. The place is kept in `out`. */
function anchorFault(value: unknown, where: string, out: { side: 'top' | 'right' | 'bottom' | 'left'; offset?: number }): string | null {
  if (!object(value)) return `${where}: not a side`
  const extra = extraKey(value, ['side', 'offset'], where)
  if (extra) return extra
  const side = value.side
  if (typeof side !== 'string' || !(PUBLIC_SIDES as readonly string[]).includes(side)) return `${where}.side: not a side of a block`
  out.side = side as typeof out.side
  if (value.offset !== undefined) {
    if (!unit(value.offset)) return `${where}.offset: not a share of the side`
    out.offset = value.offset
  }
  return null
}

/** The reason `value` cannot be the hand routing of a connection at `where`, or null. The route is kept in `out`. */
function routingFault(value: unknown, where: string, out: PublicRouting): string | null {
  if (!object(value)) return `${where}: not a route`
  const extra = extraKey(value, ROUTING_KEYS, where)
  if (extra) return extra
  for (const end of ['from', 'to'] as const) {
    const anchor = value[end]
    if (anchor === undefined) continue
    const made = {} as { side: 'top' | 'right' | 'bottom' | 'left'; offset?: number }
    const fault = anchorFault(anchor, `${where}.${end}`, made)
    if (fault) return fault
    out[end] = made
  }
  if (value.waypoints !== undefined) {
    const points = value.waypoints
    if (!Array.isArray(points) || points.length > PUBLIC_WAYPOINTS) return `${where}.waypoints: not a list of at most ${PUBLIC_WAYPOINTS} points`
    const kept: { x: number; y: number }[] = []
    for (const [i, point] of points.entries()) {
      if (!object(point) || !place(point.x) || !place(point.y) || Object.keys(point).length !== 2) return `${where}.waypoints[${i}]: not a place`
      kept.push({ x: point.x, y: point.y })
    }
    out.waypoints = kept
  }
  if (value.labelAt !== undefined) {
    if (!unit(value.labelAt)) return `${where}.labelAt: not a share of the line`
    out.labelAt = value.labelAt
  }
  return null
}

function packsFault(value: unknown, builtIn: Map<string, PackManifest>): string | null {
  if (!Array.isArray(value) || value.length === 0) return 'packs: not a list'
  const seen = new Set<string>()
  for (const [i, ref] of value.entries()) {
    const where = `packs[${i}]`
    if (!object(ref)) return `${where}: not a pack`
    const extra = extraKey(ref, PACK_KEYS, where)
    if (extra) return extra
    const id = ref.id
    if (typeof id !== 'string' || !builtIn.has(id)) return `${where}: not a built-in pack`
    if (seen.has(id)) return `${where}: named twice`
    if (ref.version !== undefined && !publicVersion(ref.version)) return `${where}.version: not shaped like a version`
    seen.add(id)
  }
  return (value[0] as Record<string, unknown>).id === 'core' ? null : 'packs[0]: core comes first'
}

/** Reads `value` as the layers of a public copy into `out`, or returns the reason it cannot be. */
function readLayers(value: unknown, out: PublicLayer[]): string | null {
  if (!Array.isArray(value)) return 'layers: not a list'
  const seen = new Set<string>()
  for (const [i, layer] of value.entries()) {
    const where = `layers[${i}]`
    if (!object(layer)) return `${where}: not a layer`
    const extra = extraKey(layer, LAYER_KEYS, where)
    if (extra) return extra
    const { id, name, order, orientation } = layer
    if (typeof id !== 'string' || !PUBLIC_LAYER_ID.test(id) || seen.has(id)) return `${where}.id`
    if (!publicText(name, PUBLIC_LIMITS.layer)) return `${where}.name`
    if (typeof order !== 'number' || !Number.isInteger(order) || order < 0) return `${where}.order`
    if (orientation !== 'column' && orientation !== 'row') return `${where}.orientation`
    seen.add(id)
    out.push({ id, name, order, orientation })
  }
  return null
}

/** Returns the public copy in `value`, built again from what it checked, or the reason `value` is not one. */
export function readPublicDiagram(value: unknown, packs: readonly PackManifest[]): PublicRead {
  const fault = faultIn(value, packs)
  return fault === null ? { ok: true, diagram: copyOf(value as Record<string, unknown>) } : { ok: false, reason: fault }
}

function faultIn(value: unknown, packs: readonly PackManifest[]): string | null {
  if (!object(value)) return 'not a public copy'
  const extra = extraKey(value, TOP_KEYS, 'the copy')
  if (extra) return extra
  if (value.format !== PUBLIC_FORMAT) return 'format: not the public copy format'
  if (value.version !== PUBLIC_VERSION) return `version: not ${PUBLIC_VERSION}`
  if (!publicText(value.title, PUBLIC_LIMITS.title)) return value.title === undefined ? 'title is missing' : 'title'
  if (!(PUBLIC_LICENCES as readonly string[]).includes(value.licence as string)) return 'licence: not one of the two given'
  const builtIn = new Map(packs.map((pack) => [pack.id, pack]))
  const packsFaultHere = packsFault(value.packs, builtIn)
  if (packsFaultHere) return packsFaultHere
  // Only the packs a copy lists say what its blocks and settings may be, so a reopened copy draws what was drawn.
  const listedIds = new Set((value.packs as Record<string, unknown>[]).map((ref) => ref.id))
  const listed = packs.filter((pack) => listedIds.has(pack.id))
  const layers: PublicLayer[] = []
  if (value.layers !== undefined) {
    const layersFault = readLayers(value.layers, layers)
    if (layersFault) return layersFault
  }
  if (publicBytes(JSON.stringify(value)) > PUBLIC_LIMITS.bytes) return `the copy: more than ${PUBLIC_LIMITS.bytes} bytes`
  const nodesFaultHere = nodesFault(value.nodes, listed, new Set(layers.map((layer) => layer.id)))
  if (nodesFaultHere) return nodesFaultHere
  const nodeIds = new Set((value.nodes as Record<string, unknown>[]).map((node) => node.id as string))
  return edgesFault(value.edges, listed, nodeIds)
}

function nodesFault(value: unknown, packs: readonly PackManifest[], layerIds: Set<string>): string | null {
  if (!Array.isArray(value)) return 'nodes: not a list'
  if (value.length === 0) return 'nodes: nothing to show'
  if (value.length > PUBLIC_LIMITS.blocks) return `nodes: more than ${PUBLIC_LIMITS.blocks}`
  const ids = new Set<string>()
  const groups = new Set<string>()
  for (const [i, node] of value.entries()) {
    const where = `nodes[${i}]`
    if (!object(node)) return `${where}: not a block`
    const extra = extraKey(node, NODE_KEYS, where)
    if (extra) return extra
    for (const key of ['id', 'type', 'name', 'layout', 'props']) if (node[key] === undefined) return `${where}.${key} is missing`
    const { id, type, name } = node
    if (typeof id !== 'string' || !PUBLIC_NODE_ID.test(id) || ids.has(id)) return `${where}.id`
    if (typeof type !== 'string' || paletteEntry(packs, type) === undefined || isKindOf(packs, type, 'note')) return `${where}.type: not a block of a listed pack, or a note`
    if (!publicText(name, PUBLIC_LIMITS.name)) return `${where}.name`
    if (node.outline !== undefined && !BLOCK_SHAPES.includes(node.outline as BlockShape)) return `${where}.outline`
    const layout = layoutFault(node.layout, `${where}.layout`)
    if (layout) return layout
    const group = isKindOf(packs, type, 'group')
    const props = propsFault(node.props, fieldsOfNode(packs, type), `${where}.props`, group)
    if (props) return props
    ids.add(id)
    if (group) groups.add(id)
  }
  for (const [i, node] of (value as Record<string, unknown>[]).entries()) {
    const where = `nodes[${i}]`
    const parent = node.parent
    if (parent !== undefined && (typeof parent !== 'string' || !groups.has(parent) || parent === node.id)) return `${where}.parent: not a group of this copy`
    if (node.layer !== undefined && (typeof node.layer !== 'string' || !layerIds.has(node.layer))) return `${where}.layer: not a layer of this copy`
  }
  return null
}

function edgesFault(value: unknown, packs: readonly PackManifest[], nodeIds: Set<string>): string | null {
  if (!Array.isArray(value)) return 'edges: not a list'
  if (value.length > PUBLIC_LIMITS.connections) return `edges: more than ${PUBLIC_LIMITS.connections}`
  const ids = new Set<string>()
  for (const [i, edge] of value.entries()) {
    const where = `edges[${i}]`
    if (!object(edge)) return `${where}: not a connection`
    const extra = extraKey(edge, EDGE_KEYS, where)
    if (extra) return extra
    for (const key of ['id', 'from', 'to', 'props']) if (edge[key] === undefined) return `${where}.${key} is missing`
    const { id, from, to } = edge
    if (typeof id !== 'string' || !PUBLIC_EDGE_ID.test(id) || ids.has(id)) return `${where}.id`
    if (typeof from !== 'string' || !nodeIds.has(from)) return `${where}.from: not a block of this copy`
    if (typeof to !== 'string' || !nodeIds.has(to)) return `${where}.to: not a block of this copy`
    if (edge.line !== undefined && !(PUBLIC_LINES as readonly unknown[]).includes(edge.line)) return `${where}.line`
    if (edge.label !== undefined && !publicText(edge.label, PUBLIC_LIMITS.label)) return `${where}.label`
    const props = propsFault(edge.props, fieldsOfEdge(packs), `${where}.props`, false)
    if (props) return props
    if (edge.routing !== undefined) {
      const routing = routingFault(edge.routing, `${where}.routing`, {})
      if (routing) return routing
    }
    ids.add(id)
  }
  return null
}

/** Builds the copy again from a value that came through every check, so nothing that was not looked at can be carried along. */
function copyOf(value: Record<string, unknown>): PublicDiagram {
  const layers: PublicLayer[] | undefined = value.layers === undefined ? undefined : (value.layers as PublicLayer[]).map((layer) => ({ id: layer.id, name: layer.name, order: layer.order, orientation: layer.orientation }))
  const nodes = (value.nodes as Record<string, unknown>[]).map((node): PublicNode => {
    const made: PublicNode = { id: node.id as string, type: node.type as string, name: node.name as string, layout: { ...(node.layout as PublicNode['layout']) }, props: { ...(node.props as Props) } }
    if (node.outline !== undefined) made.outline = node.outline as BlockShape
    if (node.parent !== undefined) made.parent = node.parent as string
    if (node.layer !== undefined) made.layer = node.layer as string
    return made
  })
  const edges = (value.edges as Record<string, unknown>[]).map((edge): PublicEdge => {
    const made: PublicEdge = { id: edge.id as string, from: edge.from as string, to: edge.to as string, props: { ...(edge.props as Props) } }
    if (edge.line !== undefined) made.line = edge.line as PublicEdge['line']
    if (edge.label !== undefined) made.label = edge.label as string
    if (edge.routing !== undefined) {
      const routing: PublicRouting = {}
      routingFault(edge.routing, 'routing', routing)
      made.routing = routing
    }
    return made
  })
  const diagram: PublicDiagram = {
    format: PUBLIC_FORMAT, version: PUBLIC_VERSION, title: value.title as string, licence: value.licence as PublicLicence,
    packs: (value.packs as PackRef[]).map((ref) => (ref.version === undefined ? { id: ref.id } : { id: ref.id, version: ref.version })),
    nodes, edges,
  }
  if (layers !== undefined) diagram.layers = layers
  return diagram
}
