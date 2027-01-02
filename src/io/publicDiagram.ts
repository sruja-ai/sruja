// Builds the public copy of a diagram in the browser and says what it left out, so the author can
// read every word that will go out before anything is sent. The share service checks the copy
// again with readPublicDiagram before it stores or draws anything.
import { GROUP_KINDS } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import type { PackRef } from '../model/types.ts'
import type { JsonValue, Props } from '../model/types.ts'
import type { PropField } from '../packs/types.ts'
import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import { isKindOf, paletteEntry } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { PUBLIC_FORMAT, PUBLIC_LIMITS, PUBLIC_VERSION, publicBytes, publicText, publicValue } from './publicDiagramFormat.ts'
import type { PublicDiagram, PublicEdge, PublicLicence, PublicNode } from './publicDiagramFormat.ts'

/** What a public copy leaves out. A kind appears only when it counted something. */
export type LeftOutKind =
  | 'notes' | 'connections' | 'comments' | 'about' | 'externalLinks' | 'evidence' | 'responsibilities'
  | 'decisions' | 'policies' | 'scenarios' | 'dismissed' | 'properties' | 'layers'
export type LeftOut = Partial<Record<LeftOutKind, number>>

/** Why a diagram cannot be made public. `text` names the block, connection or layer whose words were refused. */
export type PublicRefusal =
  | { reason: 'empty' }
  | { reason: 'title' }
  | { reason: 'custom-type'; types: string[] }
  | { reason: 'limit'; limit: 'blocks' | 'connections' | 'position' | 'bytes' }
  | { reason: 'text'; id: string }

export type PublicCopy = { ok: true; diagram: PublicDiagram; leftOut: LeftOut } | { ok: false; refusal: PublicRefusal }

const LINES = ['smooth', 'straight', 'curved', 'angled']
const isSet = (value: JsonValue | undefined): boolean => value !== undefined && value !== null
const hasAny = (value: object | undefined): boolean => value !== undefined && Object.values(value).some(isSet)

/** The settings of one block or connection that a public copy may keep. Anything else it was given is counted. */
function keptProps(fields: readonly PropField[], props: Props, count: () => void): Props {
  const byKey = new Map(fields.map((field) => [field.key, field]))
  const kept: Props = {}
  for (const [key, value] of Object.entries(props)) {
    if (!isSet(value)) continue
    const field = byKey.get(key)
    if (field && (field.type === 'text' || field.type === 'multienum')) count()
    else if (field && publicValue(field, value)) kept[key] = value
    else if (key !== 'kind') count()
  }
  return kept
}

/**
 * Makes the public copy of `model` under `meta.title` and `meta.licence`, with the blocks the
 * built-in `packs` know. Returns the copy with a count of everything it left out, or a refusal
 * that names what stopped it: a blank title, nothing but notes, a block of a type no pack has, a
 * limit reached, or a block, connection or layer with words a public copy cannot carry.
 */
export function publicCopyOf(model: Model, meta: { title: string; licence: PublicLicence }, packs: readonly PackManifest[]): PublicCopy {
  const leftOut: LeftOut = {}
  const count = (kind: LeftOutKind, by = 1) => { if (by > 0) leftOut[kind] = (leftOut[kind] ?? 0) + by }
  if (!publicText(meta.title, PUBLIC_LIMITS.title)) return { ok: false, refusal: { reason: 'title' } }

  const nodes = model.nodes.filter((node) => !isKindOf(packs, node.type, 'note'))
  count('notes', model.nodes.length - nodes.length)
  const kept = new Set(nodes.map((node) => node.id))
  const edges = model.edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to))
  count('connections', model.edges.length - edges.length)
  if (model.comments?.length) count('comments', model.comments.length)
  if (model.decisions?.length) count('decisions', model.decisions.length)
  if (model.responsibilities?.length) count('responsibilities', model.responsibilities.length)
  if (model.policies?.length) count('policies', model.policies.length)
  if (model.flows?.length) count('scenarios', model.flows.length)
  if (model.dismissed.length) count('dismissed', model.dismissed.length)
  for (const node of model.nodes) if (hasAny(node.about)) count('about')
  for (const item of [...model.nodes, ...model.edges]) {
    if (item.externalLinks?.length) count('externalLinks', item.externalLinks.length)
    if (item.evidence && hasAny(item.evidence)) count('evidence')
  }
  if (hasAny(model.about)) count('about')
  if (model.externalLinks?.length) count('externalLinks', model.externalLinks.length)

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
  for (const edge of edges) if (edge.label !== undefined && !publicText(edge.label, PUBLIC_LIMITS.label)) return { ok: false, refusal: { reason: 'text', id: edge.id } }
  for (const layer of model.layers ?? []) if (!publicText(layer.name, PUBLIC_LIMITS.layer)) return { ok: false, refusal: { reason: 'text', id: layer.id } }

  const nodeId = new Map(nodes.map((node, i) => [node.id, `n${i + 1}`]))
  const layerId = new Map((model.layers ?? []).map((layer, i) => [layer.id, `l${i + 1}`]))
  const publicNodes: PublicNode[] = nodes.map((node) => {
    const group = isKindOf(packs, node.type, 'group')
    const kind: Props = group && typeof node.props.kind === 'string' && (GROUP_KINDS as readonly string[]).includes(node.props.kind) ? { kind: node.props.kind } : {}
    const parentId = node.parent !== undefined && node.parent !== node.id && nodes.some((other) => other.id === node.parent && isKindOf(packs, other.type, 'group')) ? nodeId.get(node.parent) : undefined
    const layer = node.layer !== undefined && layerId.has(node.layer) ? layerId.get(node.layer) : undefined
    if (node.layer !== undefined && layer === undefined) count('layers')
    const made: PublicNode = {
      id: nodeId.get(node.id)!, type: node.type, name: node.name, layout: { ...model.layout[node.id]! },
      props: { ...kind, ...keptProps(fieldsOfNode(packs, node.type), node.props, () => count('properties')) },
    }
    if (node.outline !== undefined) made.outline = node.outline
    if (parentId !== undefined) made.parent = parentId
    if (layer !== undefined) made.layer = layer
    return made
  })
  const publicEdges: PublicEdge[] = edges.map((edge, i) => {
    const made: PublicEdge = { id: `e${i + 1}`, from: nodeId.get(edge.from)!, to: nodeId.get(edge.to)!, props: keptProps(fieldsOfEdge(packs), edge.props, () => count('properties')) }
    if (edge.line !== undefined && LINES.includes(edge.line)) made.line = edge.line
    if (edge.label !== undefined) made.label = edge.label
    return made
  })
  const known = new Map(packs.map((pack) => [pack.id, pack]))
  const seen = new Set<string>()
  const list: PackRef[] = model.packs.filter((ref) => known.has(ref.id) && !seen.has(ref.id) && seen.add(ref.id)).map((ref) => ({ id: ref.id, ...(ref.version ? { version: ref.version } : {}) }))
  const core = known.get('core')
  if (core && !list.some((ref) => ref.id === 'core')) list.unshift({ id: core.id, version: core.version })
  const diagram: PublicDiagram = { format: PUBLIC_FORMAT, version: PUBLIC_VERSION, title: meta.title, licence: meta.licence, packs: list, nodes: publicNodes, edges: publicEdges }
  if (model.layers !== undefined) diagram.layers = model.layers.map((layer, i) => ({ id: `l${i + 1}`, name: layer.name, order: layer.order, orientation: layer.orientation }))
  if (publicBytes(JSON.stringify(diagram)) > PUBLIC_LIMITS.bytes) return { ok: false, refusal: { reason: 'limit', limit: 'bytes' } }
  return { ok: true, diagram, leftOut }
}
