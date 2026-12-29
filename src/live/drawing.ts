import { LIVE_LIMITS, type LiveChange, type LiveFrame } from '../io/liveSession.ts'
import { importDiagram } from '../io/importExport.ts'
import { outlineOf } from '../model/blockShapes.ts'
import { cleanEdgeLayout } from '../model/edgeLayout.ts'
import { sharedModel } from '../model/sharedModel.ts'
import type { Model } from '../model/types.ts'

// Start from the export policy, then restrict the stream to the current drawing.
// No comments, review decisions, other diagrams, ownership records or source metadata.
export function liveDrawing(source: Model): Model {
  const model = sharedModel(source, false, 'workspace')
  const edges = model.edges.map(({ id, from, to, props, label, line, evidence }) =>
    ({ id, from, to, props, label, line, evidence }))
  const edgeLayout = cleanEdgeLayout(model.edgeLayout, new Set(edges.map(edge => edge.id)))
  return {
    version: 1, packs: model.packs, dismissed: [], layout: model.layout,
    ...(edgeLayout && { edgeLayout }),
    ...(model.layers && { layers: model.layers }),
    nodes: model.nodes.map(node => {
      const { id, name, type, props, parent, layer, notes, locked, evidence } = node
      const outline = outlineOf(model, node)
      return { id, name, type, props, parent, layer, notes, locked, evidence, outline: outline === 'card' ? undefined : outline }
    }),
    edges,
  }
}

export const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

// Structural changes replace the whole drawing atomically. Frequent drag frames need only positions.
export function frameFor(n: number, previous: Model | null, next: Model): LiveFrame | null {
  const snapshot: LiveFrame = { type: 'frame', n, snapshot: next }
  if (!previous) return snapshot
  const { layout: before, ...a } = previous
  const { layout, ...b } = next
  if (JSON.stringify(a) !== JSON.stringify(b) || Object.keys(before).some(id => !Object.hasOwn(layout, id))) return snapshot
  const moved = Object.entries(layout).filter(([id, place]) => JSON.stringify(before[id]) !== JSON.stringify(place))
  if (!moved.length) return null
  const changes: LiveChange[] = [{ op: 'move', layout: Object.fromEntries(moved) }]
  return moved.length <= LIVE_LIMITS.changes && bytes(changes) <= LIVE_LIMITS.changesBytes ? { type: 'frame', n, changes } : snapshot
}

export async function readDrawing(value: unknown): Promise<Model> {
  const result = await importDiagram(JSON.stringify(value))
  if (!result.ok || result.others.length) throw new Error('Invalid live drawing')
  return liveDrawing(result.model)
}

export async function applyChanges(model: Model, changes: LiveChange[]): Promise<Model> {
  let { nodes, edges, layout } = model
  for (const change of changes) {
    switch (change.op) {
      case 'move': layout = { ...layout, ...change.layout }; break
      case 'add': nodes = [...nodes, { props: {}, ...change.node } as Model['nodes'][number]]; break
      case 'connect': edges = [...edges, { props: {}, ...change.edge } as Model['edges'][number]]; break
      case 'delete':
        nodes = nodes.filter(node => !change.nodes?.includes(node.id))
        edges = edges.filter(edge => !change.edges?.includes(edge.id) && !change.nodes?.includes(edge.from) && !change.nodes?.includes(edge.to))
        layout = Object.fromEntries(Object.entries(layout).filter(([id]) => !change.nodes?.includes(id)))
        break
      case 'edit':
        if (change.node) nodes = nodes.map(node => node.id === change.node?.id ? { ...node, ...change.node } as typeof node : node)
        if (change.edge) edges = edges.map(edge => edge.id === change.edge?.id ? { ...edge, ...change.edge } as typeof edge : edge)
        break
      default: throw new Error('Unknown change')
    }
  }
  return readDrawing({ ...model, nodes, edges, layout })
}
