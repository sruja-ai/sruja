import { reviewScene } from '../../src/io/reviewOrbit.ts'
import { readFileSync } from 'node:fs'
import { nodeRegistry } from '../../cli/src/packs.ts'
import { svgPicture } from '../../src/io/exportSvgPicture.ts'
import type { ExportColours } from '../../src/io/exports.ts'
import { GROUP_KINDS } from '../../src/model/groups.ts'
import type { Model, ModelEdge, ModelNode } from '../../src/model/types.ts'
import { packsFor } from '../../src/packs/registry.ts'

const registry = nodeRegistry()
await registry.whenLoaded()

// Use the editor's light tokens without a DOM or an external font request.
const css = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8')
function colour(key: string) {
  const value = css.match(new RegExp('--' + key + ':\\s*(#[a-fA-F0-9]{6});'))?.[1]
  if (!value) throw new Error('Missing light theme colour')
  return value
}
const colours: ExportColours = {
  canvas: colour('canvas'), panel: colour('panel'), ink: colour('ink-900'), inkSoft: colour('ink-500'),
  linkWords: colour('ink-700'), line: colour('line-strong'), link: colour('link'),
  accent: colour('accent'), accentSoft: colour('accent-soft'), font: 'DejaVu Sans',
  groups: Object.fromEntries(GROUP_KINDS.map(kind => [kind, colour('group-' + kind)])) as ExportColours['groups'],
}

// Project the pinned entry diagram onto visual fields only. Do not copy notes,
// property summaries, evidence, nested diagrams, comments or policy records.
function projected(json: string) {
  const stored = JSON.parse(json)
  const source: Model = Array.isArray(stored.diagrams) && !Array.isArray(stored.nodes) ? stored.diagrams[0].model : stored
  if (source.version !== 1 || !Array.isArray(source.nodes) || !Array.isArray(source.edges) ||
    source.nodes.length > 100 || source.edges.length > 200 || (source.blocks?.length ?? 0) > 20) return
  const nodes = new Map<string, ModelNode>()
  for (const node of source.nodes) {
    const { id, type, name, parent, outline, opens, locked } = node
    if (type === 'note') continue
    if (typeof type !== 'string' || typeof id !== 'string' || typeof name !== 'string' || name.length > 256 || nodes.has(id)) return
    const box = source.layout?.[id]
    if (!box) return
    const { x, y, w, h } = box
    if (![x, y, w, h].every(n => Number.isFinite(n) && Math.abs(n) <= 100000) || w < 20 || h < 16 || w > 2400 || h > 1800) return
    if (parent !== undefined && nodes.get(parent)?.type !== 'group') return
    const props: ModelNode['props'] = type === 'group' && typeof node.props?.kind === 'string' ? { kind: node.props.kind } : {}
    nodes.set(id, { id, type, name, parent, outline, opens, locked, props })
  }
  if (!nodes.size) return
  const edges: ModelEdge[] = []
  for (const edge of source.edges) {
    const { from, to, line, label } = edge
    if (!nodes.has(from) || !nodes.has(to)) continue
    if (label !== undefined && (typeof label !== 'string' || label.length > 256)) return
    const id = edge.id ?? String(edges.length)
    if (typeof id !== 'string') return
    const manual = source.edgeLayout?.[id]
    for (const anchor of [manual?.from, manual?.to]) {
      if (anchor && (!['top', 'right', 'bottom', 'left'].includes(anchor.side) ||
        (anchor.offset !== undefined && !Number.isFinite(anchor.offset)))) return
    }
    if (manual?.labelAt !== undefined && !Number.isFinite(manual.labelAt)) return
    if (manual?.waypoints && (manual.waypoints.length > 32 || manual.waypoints.some(p =>
      ![p.x, p.y].every(n => Number.isFinite(n) && Math.abs(n) < 100000)))) return
    const props: ModelEdge['props'] = {}
    for (const key of ['interaction', 'protocol', 'call']) {
      const value = edge.props?.[key]
      if (typeof value === 'string') props[key] = value
    }
    edges.push({ id, from, to, line, label, props })
  }
  const model: Model = {
    version: 1, nodes: [...nodes.values()], edges, layout: source.layout, edgeLayout: source.edgeLayout,
    dismissed: [], packs: source.packs ?? [], blockShapes: source.blockShapes,
    blocks: source.blocks?.map(({ type, label, icon, colour, category, extends: base }) => ({ type, label, icon, colour, category, extends: base })),
  }
  return model
}

export function previewScene(json: string) {
  const model = projected(json)
  return model && reviewScene(model)
}

export function previewPicture(json: string) {
  const model = projected(json)
  if (!model) return
  const picture = svgPicture(model, packsFor(model, registry), { look: 'light', scale: 1, statedOnly: true }, colours)
  if (!(picture.width > 0 && picture.width <= 2400 && picture.height > 0 && picture.height <= 1800)) return
  return picture
}
