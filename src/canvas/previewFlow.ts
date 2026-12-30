import type { Layout, Model, ModelEdge, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { PreviewDelta } from './previewDelta.ts'
import { routesOf } from './routing.ts'
import type { Route } from './routing.ts'
import { toFlowEdges, toFlowNodes } from './toFlow.ts'
import type { DiagramFlowNode, LinkFlowEdge, PreviewMark } from './toFlow.ts'

/*
 * The drawing as the canvas shows it while a proposal is previewed: the diagram as it is, with the delta of the
 * checked draft drawn beside it. What Accept would add is a ghost, which takes no pointer; what it would take away
 * stays on the canvas, marked. A retargeted connection is drawn twice, its old route marked and its new one a ghost.
 * The ghosts are routed together with the real connections, so each takes a lane of its own.
 */

const NONE: ReadonlySet<string> = new Set()

/** What tells the ghost of a retargeted connection's new route from the old one, which keeps the connection's own id. */
const PROPOSED = '::proposed'

/** A ghost connection takes no pointer: it cannot be picked, focused or deleted, and the canvas library draws no line of its own to pick it by. */
const GHOST_EDGE = { selectable: false, focusable: false, deletable: false, interactionWidth: 0 } as const

/** Whether two routes run along the same line, corner for corner. */
function sameLine(one: Route, other: Route): boolean {
  return one.points.length === other.points.length && one.points.every((point, at) => point.x === other.points[at]?.x && point.y === other.points[at]?.y)
}

/** A connection as the diagram draws it, which always carries its data; the canvas library's type leaves it optional. */
type Carried = LinkFlowEdge & { data: NonNullable<LinkFlowEdge['data']> }
const carries = (edge: LinkFlowEdge): edge is Carried => edge.data !== undefined

/**
 * The node with the mark of the preview on it. A block carries it in its data, as it carries its questions, and its
 * component draws the class from there. A group or a note carries nothing of its own, so its mark is a class on the
 * node itself, as every other mark on a group or note is.
 */
function marked(node: DiagramFlowNode, preview: PreviewMark): DiagramFlowNode {
  if (node.type === 'block') return { ...node, data: { ...node.data, preview } }
  return { ...node, className: [node.className, `block--preview-${preview}`].filter(Boolean).join(' ') }
}

/**
 * The drawing with the delta of a previewed proposal drawn beside it. `nodes` and `edges` are the diagram as it is
 * drawn; `base` is the diagram they were made from, and `checked` the draft Accept would write, which says where the
 * added blocks go. A null delta returns what was handed over.
 */
export function withPreviewFlow(
  nodes: DiagramFlowNode[],
  edges: LinkFlowEdge[],
  delta: PreviewDelta | null,
  checked: Model,
  base: Model,
  packs: readonly PackManifest[],
): { nodes: DiagramFlowNode[]; edges: LinkFlowEdge[] } {
  if (delta === null) return { nodes, edges }

  const addedNodes = new Set(delta.addedNodes)
  const retargeted = new Set(delta.retargeted.map(({ id }) => id))
  // The connections drawn as ghosts: those the proposal adds, and the new route of each it retargets. A retargeted
  // one keeps the connection's words and questions, so it is drawn under an id of its own beside the old route.
  const ghostEdges: ModelEdge[] = [
    ...checked.edges.filter((edge) => delta.addedEdges.includes(edge.id)),
    ...delta.retargeted.map(({ id, after }) => ({ ...after, id: id + PROPOSED })),
  ]
  // Everything the router sees: the drawing's blocks and connections, the blocks the proposal adds where the checked
  // draft puts them, and the ghosts. A block the proposal takes away is still on the canvas, so it still stands in the way.
  const added = checked.nodes.flatMap((node): readonly [ModelNode, Layout][] => {
    const at = checked.layout[node.id]
    return addedNodes.has(node.id) && at ? [[node, at]] : []
  })
  const drawn: Model = {
    ...base,
    nodes: [...base.nodes, ...added.map(([node]) => node)],
    edges: [...base.edges, ...ghostEdges],
    layout: { ...base.layout, ...Object.fromEntries(added.map(([node, at]) => [node.id, at])) },
    edgeLayout: {
      ...base.edgeLayout,
      ...Object.fromEntries(delta.retargeted.flatMap(({ id }) => (checked.edgeLayout?.[id] ? [[id + PROPOSED, checked.edgeLayout[id]] as const] : []))),
    },
  }
  // Routed together, so a ghost leaves a shared side from a point of its own. The connections that carry questions keep their badges.
  const asked = new Set(edges.filter(carries).filter((edge) => edge.data.questions !== null).map((edge) => edge.id))
  const routes = routesOf(drawn, asked, packs)

  /** The connection with its line as the router drew it among the ghosts, where that moved it; one drawn without its words keeps them off its new line too. */
  const amongGhosts = (edge: Carried): Carried => {
    const before = edge.data.route
    const after = routes.get(edge.id)
    if (before === null || after === undefined || sameLine(before, after)) return edge
    return { ...edge, data: { ...edge.data, route: before.label === null && before.lines.length === 0 ? { ...after, label: null, lines: [] } : after } }
  }
  /** Whether the delta takes this connection away, as a removal or by retargeting it. */
  const taken = (id: string) => delta.removedEdges.includes(id) || retargeted.has(id)
  /** The connection as it stays: saying it would go, where the delta takes it, and drawn as the router has it now where a ghost moved it. */
  const kept = (edge: LinkFlowEdge): LinkFlowEdge => {
    if (!carries(edge)) return edge
    const now = amongGhosts(edge)
    return taken(edge.id) ? { ...now, data: { ...now.data, preview: 'removed' } } : now
  }

  const keptNodes = nodes.map((node) => (delta.removedNodes.includes(node.id) ? marked(node, 'removed') : node))
  const keptEdges = edges.map(kept)
  // A connection the delta takes away that was not handed over is drawn from the diagram itself, so the delta is whole.
  const missing = base.edges.filter((edge) => taken(edge.id) && !edges.some((handed) => handed.id === edge.id))
  const missingEdges = toFlowEdges({ ...drawn, edges: missing }, NONE, {}, routes).map(kept)

  const ghostNodes = toFlowNodes(drawn, NONE, [], {}, packs)
    .filter((node) => addedNodes.has(node.id))
    // The node itself takes no pointer, before anything in it is drawn, so a drag that begins on it moves the view.
    .map((node): DiagramFlowNode => ({ ...marked(node, 'added'), draggable: false, selectable: false, focusable: false, style: { ...node.style, pointerEvents: 'none' } }))
  const ghosts = toFlowEdges({ ...drawn, edges: ghostEdges }, NONE, {}, routes).flatMap((edge): LinkFlowEdge[] => {
    if (!carries(edge)) return []
    const existing = edges.find((candidate) => candidate.id + PROPOSED === edge.id)
    if (!existing || !carries(existing)) return [{ ...edge, ...GHOST_EDGE, data: { ...edge.data, preview: 'added' } }]
    // The new route of a retargeted connection is the connection itself, with its words and questions, joining the blocks the checked draft names.
    return [{
      ...existing,
      ...GHOST_EDGE,
      id: edge.id,
      source: edge.source,
      target: edge.target,
      selected: false,
      className: undefined,
      markerStart: edge.markerStart,
      markerEnd: edge.markerEnd,
      ariaLabel: edge.ariaLabel,
      data: { ...existing.data, route: edge.data.route, preview: 'added' },
    }]
  })

  return { nodes: [...keptNodes, ...ghostNodes], edges: [...keptEdges, ...missingEdges, ...ghosts] }
}
