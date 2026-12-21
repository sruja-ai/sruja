import { regionLookup } from '../../../model/groups.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A line between two stores in two regions: what is written in one is in the other only after it is sent on. When a
 * region fails, what had not gone is lost, and how much that may be is a decision a review has to hear.
 */
export const regionDataLost: Rule = {
  id: 'core-region-data-lost',
  severity: 'warn',
  kind: 'advisory',
  question: 'How much data is lost when one region takes over from the other?',
  why: 'This store is joined to one in another region, so what is written here is in the other only after it is sent on. What has not gone when this region fails is not there.',
  suggestion: 'Say how much may be lost, and whether the other region must have each write before it is answered. Let only one of the two take writes at a time.',
  evaluate: ({ model, nodes, edges, isTagged, raise }) => {
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const regionFor = regionLookup(model)
    // A store whose data would be lost with it, sitting in a region. A cache is left out: what it holds is made again.
    const inARegion = (id: string) => regionFor(id)?.id
    const kept = (id: string) => {
      const node = byId.get(id)
      return node !== undefined && isTagged(node, 'stores-data') && !isTagged(node, 'short-lived') && inARegion(id) !== undefined
    }
    return raise(edges.filter((edge) => kept(edge.from) && kept(edge.to) && inARegion(edge.from) !== inARegion(edge.to)))
  },
}
