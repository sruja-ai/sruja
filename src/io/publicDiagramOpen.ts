// Opens a public copy of a diagram as a diagram again, in the editor, beside the ones kept in the
// browser. It takes a copy that came through readPublicDiagram, and does not check it again.
import type { Model, ModelEdge, ModelNode, PackRef } from '../model/types.ts'
import type { PublicDiagram } from './publicDiagramFormat.ts'

/** Returns the diagram a public copy draws: the copy's own ids, nothing put aside, and none of what the copy left out. */
export function modelFromPublicDiagram(diagram: PublicDiagram): Model {
  const nodes: ModelNode[] = diagram.nodes.map((node) => {
    const made: ModelNode = { id: node.id, type: node.type, name: node.name, props: { ...node.props } }
    if (node.outline !== undefined) made.outline = node.outline
    if (node.parent !== undefined) made.parent = node.parent
    if (node.layer !== undefined) made.layer = node.layer
    return made
  })
  const edgeLayout: Model['edgeLayout'] = {}
  const edges: ModelEdge[] = diagram.edges.map((edge) => {
    const made: ModelEdge = { id: edge.id, from: edge.from, to: edge.to, props: { ...edge.props } }
    if (edge.line !== undefined) made.line = edge.line
    if (edge.label !== undefined) made.label = edge.label
    if (edge.routing !== undefined) edgeLayout[edge.id] = { ...edge.routing, ...(edge.routing.waypoints ? { waypoints: edge.routing.waypoints.map((point) => ({ ...point })) } : {}) }
    return made
  })
  const layout = Object.fromEntries(diagram.nodes.map((node) => [node.id, { ...node.layout }]))
  const packs: PackRef[] = diagram.packs.map((ref) => (ref.version === undefined ? { id: ref.id } : { id: ref.id, version: ref.version }))
  const model: Model = { version: 1, nodes, edges, layout, dismissed: [], packs }
  if (diagram.layers !== undefined) model.layers = diagram.layers.map((layer) => ({ ...layer }))
  if (Object.keys(edgeLayout).length) model.edgeLayout = edgeLayout
  return model
}
