import { addBlock, addConnection } from '../model/ops.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'

// Reuse the canvas placement and ID rules. This compact editor doesn't ask for
// settings, so leave them unknown instead of saving the palette's suggestions.
export function appendPlanBlock(model: Model, type: string) {
  const y = Object.values(model.layout).reduce((bottom, box) => Math.max(bottom, box.y + box.h + 48), 0)
  const next = addBlock(model, type, { x: 0, y }, packsOfModel(model))
  const ids = new Set(model.nodes.map(node => node.id))
  const added = next.nodes.find(node => !ids.has(node.id))!
  return {
    model: { ...next, nodes: next.nodes.map(node => node === added ? { ...node, props: {} } : node) },
    id: added.id,
  }
}

export function connectPlanBlocks(model: Model, from: string, to: string) {
  if (model.edges.some(edge => edge.from === from && edge.to === to)) return model
  const next = addConnection(model, from, to, packsOfModel(model))
  if (next === model) return model
  return { ...next, edges: [...model.edges, { ...next.edges[next.edges.length - 1]!, props: {} }] }
}
