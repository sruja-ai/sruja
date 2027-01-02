// Builds the public copy of a diagram in the browser and says what it left out, so the author can
// read every word that will go out before anything is sent. The share service checks the copy
// again with readPublicDiagram before it stores or draws anything.
import { DEFAULT_INTERACTION, interactionOf } from '../model/connections.ts'
import { GROUP_KINDS } from '../model/groups.ts'
import type { EdgeAnchor, EdgeLayout, Layer, Model } from '../model/types.ts'
import type { PackRef, Props } from '../model/types.ts'
import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import { isKindOf, lineage, paletteEntry } from '../packs/resolve.ts'
import type { PackManifest, PropField } from '../packs/types.ts'
import { PUBLIC_FORMAT, PUBLIC_LIMITS, PUBLIC_LINES, PUBLIC_SIDES, PUBLIC_VERSION, PUBLIC_WAYPOINTS, publicBytes, publicText, publicValue } from './publicDiagramFormat.ts'
import type { PublicDiagram, PublicEdge, PublicLicence, PublicNode, PublicRouting } from './publicDiagramFormat.ts'

/** What a public copy leaves out. A kind appears only when it counted something. */
export type LeftOutKind =
  | 'notes' | 'connections' | 'markers' | 'comments' | 'about' | 'externalLinks' | 'evidence' | 'concerns' | 'responsibilities'
  | 'decisions' | 'policies' | 'scenarios' | 'dismissed' | 'deployed' | 'checked' | 'overview' | 'definitions' | 'routing'
  | 'properties' | 'layers' | 'other'
export type LeftOut = Partial<Record<LeftOutKind, number>>

/** Why a diagram cannot be made public. `text` names the block, connection or layer whose words were refused. */
export type PublicRefusal =
  | { reason: 'empty' }
  | { reason: 'title' }
  | { reason: 'custom-type'; types: string[] }
  | { reason: 'limit'; limit: 'blocks' | 'connections' | 'position' | 'bytes' }
  | { reason: 'text'; id: string }

export type PublicCopy = { ok: true; diagram: PublicDiagram; leftOut: LeftOut } | { ok: false; refusal: PublicRefusal }

type Counter = (kind: LeftOutKind, by?: number) => void

// Which left-out kind each field of a saved diagram belongs to. A field this version does not know counts as other.
const MODEL_LEFT: Readonly<Record<string, LeftOutKind>> = {
  comments: 'comments', about: 'about', decisions: 'decisions', decisionBindings: 'decisions', responsibilities: 'responsibilities',
  policies: 'policies', policyRecords: 'policies', enabledRules: 'policies', flows: 'scenarios', dismissed: 'dismissed', dismissalNotes: 'dismissed',
  deployed: 'deployed', resourceMatches: 'deployed', linkedSystems: 'deployed', checked: 'checked', reviewBaseline: 'checked', overview: 'overview',
  blocks: 'definitions', blockSources: 'definitions', blockShapes: 'definitions', concerns: 'concerns', externalLinks: 'externalLinks',
}
const NODE_LEFT: Readonly<Record<string, LeftOutKind>> = { notes: 'notes', opens: 'markers', views: 'markers', standIn: 'markers', concerns: 'concerns', about: 'about', externalLinks: 'externalLinks', evidence: 'evidence' }
const EDGE_LEFT: Readonly<Record<string, LeftOutKind>> = { evidence: 'evidence', externalLinks: 'externalLinks' }
const KEPT_MODEL_KEYS = ['version', 'nodes', 'edges', 'layout', 'packs', 'layers', 'edgeLayout']
const KEPT_NODE_KEYS = ['id', 'type', 'name', 'outline', 'parent', 'layer', 'layout', 'props']
const KEPT_EDGE_KEYS = ['id', 'from', 'to', 'line', 'label', 'props']

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isSet = (value: unknown): boolean => value !== undefined && value !== null
const unit = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
const place = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= PUBLIC_LIMITS.position

/** How many things a value holds, for the count of what was left out: a list by its length, an object by one when it has a key, and anything else by one when it is not empty. */
function sizeOf(value: unknown): number {
  if (Array.isArray(value)) return value.length
  if (object(value)) return Object.keys(value).length === 0 ? 0 : 1
  return isSet(value) && value !== '' ? 1 : 0
}

function countLeftOut(item: object, kept: readonly string[], table: Readonly<Record<string, LeftOutKind>>, count: Counter): void {
  for (const [key, value] of Object.entries(item)) {
    if (kept.includes(key)) continue
    count(table[key] ?? 'other', sizeOf(value))
  }
}

/** The settings of one block or connection that a public copy may keep. Anything else it was given is counted, except the keys in `derived`, which another setting stands for. */
function keptProps(fields: readonly PropField[], props: Props, count: Counter, derived: readonly string[] = []): Props {
  const byKey = new Map(fields.map((field) => [field.key, field]))
  const kept: Props = {}
  for (const [key, value] of Object.entries(props)) {
    if (!isSet(value) || derived.includes(key)) continue
    const field = byKey.get(key)
    if (field && (field.type === 'text' || field.type === 'multienum')) count('properties')
    else if (field && publicValue(field, value)) kept[key] = value
    else if (key !== 'kind') count('properties')
  }
  return kept
}

/** Where a connection was made to leave or enter a block, when that is a side and a place along it, or null when it is anything else. */
function keptAnchor(value: unknown): EdgeAnchor | null {
  if (!object(value) || Object.keys(value).some((key) => key !== 'side' && key !== 'offset')) return null
  const side = value.side
  if (typeof side !== 'string' || !(PUBLIC_SIDES as readonly string[]).includes(side)) return null
  if (value.offset === undefined) return { side: side as EdgeAnchor['side'] }
  return unit(value.offset) ? { side: side as EdgeAnchor['side'], offset: value.offset } : null
}

/** The hand routing of one connection as the public keeps it: 'bad' when any part of it is not a place or a side, so the whole route is left out. */
function keptRouting(layout: EdgeLayout | undefined): PublicRouting | 'bad' | undefined {
  if (layout === undefined || Object.keys(layout).length === 0) return undefined
  if (Object.keys(layout).some((key) => key !== 'from' && key !== 'to' && key !== 'waypoints' && key !== 'labelAt')) return 'bad'
  const from = layout.from === undefined ? undefined : keptAnchor(layout.from)
  const to = layout.to === undefined ? undefined : keptAnchor(layout.to)
  if (from === null || to === null) return 'bad'
  const made: PublicRouting = {}
  if (from !== undefined) made.from = from
  if (to !== undefined) made.to = to
  if (layout.waypoints !== undefined) {
    if (!Array.isArray(layout.waypoints) || layout.waypoints.length > PUBLIC_WAYPOINTS) return 'bad'
    const points: { x: number; y: number }[] = []
    for (const point of layout.waypoints) {
      if (!object(point) || Object.keys(point).length !== 2 || !place(point.x) || !place(point.y)) return 'bad'
      points.push({ x: point.x, y: point.y })
    }
    made.waypoints = points
  }
  if (layout.labelAt !== undefined) {
    if (!unit(layout.labelAt)) return 'bad'
    made.labelAt = layout.labelAt
  }
  return made
}

/**
 * Makes the public copy of `model` under `meta.title` and `meta.licence`, with the blocks the
 * built-in `packs` know. Returns the copy with a count of everything it left out, or a refusal
 * that names what stopped it: a blank title, nothing but notes, a block of a type no pack has, a
 * limit reached, or a block, connection or layer with words a public copy cannot carry.
 */
export function publicCopyOf(model: Model, meta: { title: string; licence: PublicLicence }, packs: readonly PackManifest[]): PublicCopy {
  const leftOut: LeftOut = {}
  const count: Counter = (kind, by = 1) => { if (by > 0) leftOut[kind] = (leftOut[kind] ?? 0) + by }
  if (!publicText(meta.title, PUBLIC_LIMITS.title)) return { ok: false, refusal: { reason: 'title' } }

  const nodes = model.nodes.filter((node) => !isKindOf(packs, node.type, 'note'))
  count('notes', model.nodes.length - nodes.length)
  const kept = new Set(nodes.map((node) => node.id))
  const edges = model.edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to))
  count('connections', model.edges.length - edges.length)
  countLeftOut(model, KEPT_MODEL_KEYS, MODEL_LEFT, count)
  for (const node of nodes) countLeftOut(node, KEPT_NODE_KEYS, NODE_LEFT, count)
  for (const edge of edges) countLeftOut(edge, KEPT_EDGE_KEYS, EDGE_LEFT, count)

  if (!nodes.length) return { ok: false, refusal: { reason: 'empty' } }
  const unknown = [...new Set(nodes.filter((node) => paletteEntry(packs, node.type) === undefined).map((node) => node.type))]
  if (unknown.length) return { ok: false, refusal: { reason: 'custom-type', types: unknown } }
  if (nodes.length > PUBLIC_LIMITS.blocks) return { ok: false, refusal: { reason: 'limit', limit: 'blocks' } }
  if (edges.length > PUBLIC_LIMITS.connections) return { ok: false, refusal: { reason: 'limit', limit: 'connections' } }
  const inBounds = (value: number | undefined, least: number) => value !== undefined && Number.isFinite(value) && Math.abs(value) <= PUBLIC_LIMITS.position && value >= least
  if (nodes.some((node) => { const at = model.layout[node.id]; return at === undefined || !inBounds(at.x, -PUBLIC_LIMITS.position) || !inBounds(at.y, -PUBLIC_LIMITS.position) || !inBounds(at.w, 1) || !inBounds(at.h, 1) })) {
    return { ok: false, refusal: { reason: 'limit', limit: 'position' } }
  }
  for (const node of nodes) if (!publicText(node.name, PUBLIC_LIMITS.name)) return { ok: false, refusal: { reason: 'text', id: node.id } }
  for (const edge of edges) if (edge.label?.trim() && !publicText(edge.label, PUBLIC_LIMITS.label)) return { ok: false, refusal: { reason: 'text', id: edge.id } }
  for (const layer of model.layers ?? []) if (!publicText(layer.name, PUBLIC_LIMITS.layer)) return { ok: false, refusal: { reason: 'text', id: layer.id } }

  // The packs a copy needs: core, every pack a kept block or one of the blocks it extends comes from, and those the diagram lists. Versions are the installed ones.
  const builtIn = new Map(packs.map((pack) => [pack.id, pack]))
  const needed = new Set<string>()
  for (const node of nodes) {
    for (const entry of [{ type: node.type }, ...lineage(packs, node.type)]) {
      for (const pack of packs) if (pack.palette?.some((offered) => offered.type === entry.type)) needed.add(pack.id)
    }
  }
  for (const ref of model.packs) if (builtIn.has(ref.id)) needed.add(ref.id)
  const list: PackRef[] = [...needed].sort((one, other) => (one === 'core' ? -1 : other === 'core' ? 1 : one.localeCompare(other))).map((id) => ({ id, version: builtIn.get(id)!.version }))
  const listed = list.map((ref) => builtIn.get(ref.id)!)

  // Layers in the order the diagram gives them, each numbered by its place, drawn as a column unless it is a row.
  const orderOf = (layer: Layer) => (typeof layer.order === 'number' && Number.isFinite(layer.order) ? layer.order : Number.MAX_VALUE)
  const sortedLayers = (model.layers ?? []).map((layer, at) => ({ layer, at })).sort((one, other) => orderOf(one.layer) - orderOf(other.layer) || one.at - other.at)
  const layerId = new Map(sortedLayers.map((entry, i) => [entry.layer.id, `l${i + 1}`]))
  const publicLayers = sortedLayers.map(({ layer }, i) => ({ id: `l${i + 1}`, name: layer.name, order: i, orientation: layer.orientation === 'row' ? ('row' as const) : ('column' as const) }))

  const nodeId = new Map(nodes.map((node, i) => [node.id, `n${i + 1}`]))
  const publicNodes: PublicNode[] = nodes.map((node) => {
    const group = isKindOf(packs, node.type, 'group')
    const kind: Props = group && typeof node.props.kind === 'string' && (GROUP_KINDS as readonly string[]).includes(node.props.kind) ? { kind: node.props.kind } : {}
    const parentId = node.parent !== undefined && node.parent !== node.id && nodes.some((other) => other.id === node.parent && isKindOf(packs, other.type, 'group')) ? nodeId.get(node.parent) : undefined
    const layer = node.layer !== undefined && layerId.has(node.layer) ? layerId.get(node.layer) : undefined
    if (node.layer !== undefined && layer === undefined) count('layers')
    const made: PublicNode = {
      id: nodeId.get(node.id)!, type: node.type, name: node.name, layout: { ...model.layout[node.id]! },
      props: { ...kind, ...keptProps(fieldsOfNode(listed, node.type), node.props, count) },
    }
    if (node.outline !== undefined) made.outline = node.outline
    if (parentId !== undefined) made.parent = parentId
    if (layer !== undefined) made.layer = layer
    return made
  })
  const publicEdges: PublicEdge[] = edges.map((edge, i) => {
    const props = keptProps(fieldsOfEdge(listed), edge.props, count, ['call'])
    // An older connection said only whether the caller waits. What it meant is kept as what it does.
    const meant = interactionOf(edge)
    const made: PublicEdge = { id: `e${i + 1}`, from: nodeId.get(edge.from)!, to: nodeId.get(edge.to)!, props: edge.props.interaction === undefined && meant !== DEFAULT_INTERACTION ? { interaction: meant, ...props } : props }
    if (edge.line !== undefined && (PUBLIC_LINES as readonly string[]).includes(edge.line)) made.line = edge.line
    if (edge.label?.trim()) made.label = edge.label
    const routing = keptRouting(model.edgeLayout?.[edge.id])
    if (routing === 'bad') count('routing')
    else if (routing !== undefined) made.routing = routing
    return made
  })
  const diagram: PublicDiagram = { format: PUBLIC_FORMAT, version: PUBLIC_VERSION, title: meta.title, licence: meta.licence, packs: list, nodes: publicNodes, edges: publicEdges }
  if (model.layers !== undefined) diagram.layers = publicLayers
  if (publicBytes(JSON.stringify(diagram)) > PUBLIC_LIMITS.bytes) return { ok: false, refusal: { reason: 'limit', limit: 'bytes' } }
  return { ok: true, diagram, leftOut }
}
