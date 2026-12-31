import { kindOf } from '../model/groups.ts'
import type { Model, ModelEdge } from '../model/types.ts'
import { changedBetween } from '../io/proposalChange.ts'

/*
 * What the canvas draws as ghosts while a proposal is previewed: the difference between the
 * drawing and the draft that was checked for it, so what is drawn is what Accept would write.
 */

/** What tells the ghost of a retargeted connection's new route from the old one, which keeps the connection's own id. */
export const PROPOSED = '::proposed'

/** Whether a proposal adds a group or a note, which cannot be previewed because only blocks carry ghost data. */
export function previewUnsupported(delta: PreviewDelta, checked: Model): boolean {
  const added = new Set(delta.addedNodes)
  return checked.nodes.some((node) => added.has(node.id) && kindOf(node) !== 'block')
}

/**
 * The elements a checked draft adds, removes and retargets, by id. A retargeted connection keeps
 * its id, so it is listed once with both routes and is in neither the added nor the removed list.
 */
export type PreviewDelta = {
  addedNodes: string[]
  removedNodes: string[]
  addedEdges: string[]
  removedEdges: string[]
  retargeted: { id: string; before: ModelEdge; after: ModelEdge }[]
}

/**
 * The difference between a drawing and its checked draft, for the canvas to draw as ghosts. A
 * connection whose `from` or `to` changed is a retarget with both routes; one that only changed
 * its label or properties is in none of the lists, since nothing of it moves.
 */
export function previewDelta(base: Model, checked: Model): PreviewDelta {
  const changed = changedBetween(base, checked)
  const was = new Map(base.edges.map((edge) => [edge.id, edge]))
  const is = new Map(checked.edges.map((edge) => [edge.id, edge]))
  const retargeted = changed.connectionsChanged.flatMap(({ id, fields }) => {
    const before = was.get(id)
    const after = is.get(id)
    // A changed connection is in both drawings, so `changedBetween` lists it in neither added nor removed.
    return before && after && (fields.includes('from') || fields.includes('to')) ? [{ id, before, after }] : []
  })
  return {
    addedNodes: changed.blocksAdded,
    removedNodes: changed.blocksRemoved,
    addedEdges: changed.connectionsAdded,
    removedEdges: changed.connectionsRemoved,
    retargeted,
  }
}
