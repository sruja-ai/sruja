import { planIds } from '../io/planReferences.ts'
import { freshId } from '../model/defaults.ts'
import { addBlock, addConnection } from '../model/ops.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'

// Reuse the canvas placement and ID rules. This compact editor doesn't ask for
// settings, so leave them unknown instead of saving the palette's suggestions.
export function appendPlanBlock(model: Model, type: string, other?: Model) {
  const y = Object.values(model.layout).reduce((bottom, box) => Math.max(bottom, box.y + box.h + 48), 0)
  const next = addBlock(model, type, { x: 0, y }, packsOfModel(model))
  const ids = new Set(model.nodes.map(node => node.id))
  const added = next.nodes.find(node => !ids.has(node.id))!
  // A shared id on two related diagrams can mean a rename. Reserve both
  // diagrams' identifiers when creating a distinct block on just one side.
  const reserved = planIds(model)
  if (other) for (const id of planIds(other)) reserved.add(id)
  const id = reserved.has(added.id)
    ? freshId(reserved)(added.id.replace(/\d+$/, ''))
    : added.id
  const layout = { ...next.layout, [id]: next.layout[added.id]! }
  if (id !== added.id) delete layout[added.id]
  return {
    model: { ...next, layout, nodes: next.nodes.map(node => node === added ? { ...node, id, props: {} } : node) },
    id,
  }
}

export function connectPlanBlocks(model: Model, from: string, to: string) {
  if (model.edges.some(edge => edge.from === from && edge.to === to)) return model
  const next = addConnection(model, from, to, packsOfModel(model))
  if (next === model) return model
  const edge = next.edges.at(-1)!
  const reserved = planIds(model)
  const id = reserved.has(edge.id) ? freshId(reserved)('e') : edge.id
  return { ...next, edges: [...model.edges, { ...edge, id, props: {} }] }
}
