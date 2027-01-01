import { sameValue } from './designDiff.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'

/*
 * What changed between the file and a previewed diagram, by entity and property: what the preview on the canvas, the
 * review of a proposed change and the timeline read. Kept apart from applying a patch (proposal.ts), so the chunk the
 * page starts with carries this and not the patch machinery.
 */

/** The fields of a block that are not its properties. */
export const BLOCK_FIELDS = ['name', 'type', 'notes', 'parent', 'layer', 'locked', 'opens', 'standIn', 'about'] as const

/** The same for a connection. */
export const CONNECTION_FIELDS = ['from', 'to', 'line', 'label'] as const

/** What a preview changed, by the ids it changed and the properties of each: what #196 and #194 read. */
export type ChangedEntities = {
  blocksAdded: string[]
  blocksRemoved: string[]
  blocksChanged: { id: string; fields: string[] }[]
  connectionsAdded: string[]
  connectionsRemoved: string[]
  connectionsChanged: { id: string; fields: string[] }[]
}

/** The fields of one element that differ, with a property written as `props.<key>`. */
function changedFields(before: ModelNode | ModelEdge, after: ModelNode | ModelEdge, fields: readonly string[]): string[] {
  const changed = fields.filter((field) => !sameValue(before[field as keyof typeof before], after[field as keyof typeof after]))
  const keys = new Set([...Object.keys(before.props), ...Object.keys(after.props)])
  for (const key of keys) if (!sameValue(before.props[key], after.props[key])) changed.push(`props.${key}`)
  return changed
}

function changedOf<T extends ModelNode | ModelEdge>(
  before: readonly T[],
  after: readonly T[],
  fields: readonly string[],
): { added: string[]; removed: string[]; changed: { id: string; fields: string[] }[] } {
  const was = new Map(before.map((one) => [one.id, one]))
  const is = new Map(after.map((one) => [one.id, one]))
  return {
    added: [...is.keys()].filter((id) => !was.has(id)).sort(),
    removed: [...was.keys()].filter((id) => !is.has(id)).sort(),
    changed: [...is].flatMap(([id, one]) => {
      const other = was.get(id)
      if (other === undefined) return []
      const changed = changedFields(other, one, fields)
      return changed.length === 0 ? [] : [{ id, fields: changed }]
    }),
  }
}

/** What changed between the file and the previewed diagram, by entity and property. */
export function changedBetween(before: Model, after: Model): ChangedEntities {
  const blocks = changedOf(before.nodes, after.nodes, BLOCK_FIELDS)
  const connections = changedOf(before.edges, after.edges, CONNECTION_FIELDS)
  return {
    blocksAdded: blocks.added,
    blocksRemoved: blocks.removed,
    blocksChanged: blocks.changed,
    connectionsAdded: connections.added,
    connectionsRemoved: connections.removed,
    connectionsChanged: connections.changed,
  }
}
