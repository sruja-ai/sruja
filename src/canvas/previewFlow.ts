import { kindOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import type { Layout, Model, ModelEdge, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { PreviewDelta } from './previewDelta.ts'
import { badgeReachesOf, routesOf } from './routing.ts'
import type { BadgeReach, Route } from './routing.ts'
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
export const PROPOSED = '::proposed'

/** A ghost connection takes no pointer: it cannot be picked, focused or deleted, and the canvas library draws no line of its own to pick it by. */
const GHOST_EDGE = { selectable: false, focusable: false, deletable: false, interactionWidth: 0 } as const

/** Whether two label or badge boxes sit at the same place and size. */
function sameRect(one: Rect | null, other: Rect | null): boolean {
  if (one === other) return true
  if (one === null || other === null) return false
  return one.x === other.x && one.y === other.y && one.w === other.w && one.h === other.h
}

/** Whether two routes share the same geometry, label box and badge box. */
function sameRoute(one: Route, other: Route): boolean {
  if (one.d !== other.d) return false
  if (one.points.length !== other.points.length) return false
  if (!one.points.every((point, at) => point.x === other.points[at]?.x && point.y === other.points[at]?.y)) return false
  return sameRect(one.label, other.label) && sameRect(one.badge, other.badge)
}

/** Whether two badge reach lists cover the same horizontal spans in the same order. */
function sameReaches(one: readonly BadgeReach[] | undefined, other: readonly BadgeReach[] | undefined): boolean {
  const a = one ?? []
  const b = other ?? []
  return a.length === b.length && a.every((reach, at) => reach.left === b[at]?.left && reach.right === b[at]?.right)
}

/** Whether a proposal adds a group or a note, which cannot be previewed because only blocks carry ghost data. */
export function previewUnsupported(delta: PreviewDelta, checked: Model): boolean {
  const added = new Set(delta.addedNodes)
  return checked.nodes.some((node) => added.has(node.id) && kindOf(node) !== 'block')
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
 * added blocks go. `selected` names the rendered ids currently selected, so ghosts can show selection without becoming
 * selectable. `showEvidence` mirrors the canvas review-marks mode so unchanged real lines keep their evidence-aware
 * label and badge spacing. Returns the inputs unchanged when `delta` is null or the proposal is unsupported.
 */
export function withPreviewFlow(
  nodes: DiagramFlowNode[],
  edges: LinkFlowEdge[],
  delta: PreviewDelta | null,
  checked: Model,
  base: Model,
  packs: readonly PackManifest[],
  selected: ReadonlySet<string>,
  showEvidence = false,
): { nodes: DiagramFlowNode[]; edges: LinkFlowEdge[] } {
  if (delta === null || previewUnsupported(delta, checked)) return { nodes, edges }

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
  // Routed together with the active evidence mode so unchanged real lines keep their spacing and ghosts take their own lanes.
  const asked = new Set(edges.filter(carries).filter((edge) => edge.data.questions !== null).map((edge) => edge.id))
  const routes = routesOf(drawn, asked, packs, showEvidence)

  /** The connection with its line as the router drew it among the ghosts, where that moved it; one drawn without its words keeps them off its new line too. */
  const amongGhosts = (edge: Carried): Carried => {
    const before = edge.data.route
    const rawAfter = routes.get(edge.id)
    if (before === null || rawAfter === undefined) return edge
    const after = before.label === null && before.lines.length === 0 ? { ...rawAfter, label: null, lines: [] } : rawAfter
    if (sameRoute(before, after)) return edge
    return { ...edge, data: { ...edge.data, route: after } }
  }
  /** Whether the delta takes this connection away, as a removal or by retargeting it. */
  const taken = (id: string) => delta.removedEdges.includes(id) || retargeted.has(id)
  /** The connection as it stays: saying it would go, where the delta takes it, and drawn as the router has it now where a ghost moved it. */
  const kept = (edge: LinkFlowEdge): LinkFlowEdge => {
    if (!carries(edge)) return edge
    const now = amongGhosts(edge)
    return taken(edge.id) ? { ...now, data: { ...now.data, preview: 'removed' } } : now
  }

  const keptEdges = edges.map(kept)
  // A connection the delta takes away that was not handed over is drawn from the diagram itself, so the delta is whole.
  const missing = base.edges.filter((edge) => taken(edge.id) && !edges.some((handed) => handed.id === edge.id))
  const missingEdges = toFlowEdges({ ...drawn, edges: missing }, NONE, {}, routes).map(kept)
  // Recompute badge reaches from the combined routes so moved lines update and obsolete reaches are cleared.
  const keptRoutes = new Map<string, Route>()
  for (const edge of [...keptEdges, ...missingEdges]) {
    if (carries(edge) && edge.data.route) keptRoutes.set(edge.id, edge.data.route)
  }
  const reaches = badgeReachesOf(base, keptRoutes)
  const keptNodes = nodes.map((node): DiagramFlowNode => {
    let next = node
    if (node.type === 'block') {
      const updatedReaches = reaches.get(node.id)
      if (!sameReaches(node.data.reaches, updatedReaches)) {
        const data = { ...node.data }
        if (updatedReaches && updatedReaches.length > 0) data.reaches = updatedReaches
        else delete data.reaches
        next = { ...node, data }
      }
    }
    return delta.removedNodes.includes(node.id) ? marked(next, 'removed') : next
  })

  const addedById = new Map(added.map(([node, at]) => [node.id, [node, at] as const]))
  const ghostNodes = toFlowNodes(drawn, selected, [], {}, packs)
    .filter((node) => addedNodes.has(node.id))
    .map((node): DiagramFlowNode => {
      const entry = addedById.get(node.id)
      const withGhost: DiagramFlowNode = node.type === 'block' && entry
        ? { ...node, data: { ...node.data, preview: 'added', ghost: { node: entry[0], layout: entry[1] } } }
        : marked(node, 'added')
      // The node itself takes no pointer, before anything in it is drawn, so a drag that begins on it moves the view.
      return { ...withGhost, draggable: false, selectable: false, focusable: false, style: { ...node.style, pointerEvents: 'none' } }
    })
  // Build every ghost edge (including retarget `::proposed` clones) from the checked draft so no stale fields survive.
  const ghosts = toFlowEdges({ ...drawn, edges: ghostEdges }, selected, {}, routes).flatMap((edge): LinkFlowEdge[] => (
    carries(edge) ? [{ ...edge, ...GHOST_EDGE, data: { ...edge.data, preview: 'added' } }] : []
  ))

  return { nodes: [...keptNodes, ...ghostNodes], edges: [...keptEdges, ...missingEdges, ...ghosts] }
}
