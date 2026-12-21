import { isGroup, regionLookup } from '../../../model/groups.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A block drawn under one name in two regions: one copy stands by for the other. What moves the work from one to the
 * other when a region is down is a decision a review has to hear, and the drawing has to show.
 */
export const regionStandby: Rule = {
  id: 'core-region-standby',
  severity: 'warn',
  kind: 'advisory',
  question: 'What moves traffic to the standby when this region fails?',
  why: 'This block is drawn in more than one region, so one copy stands by for another. The drawing does not say how work is moved from one to another when a region is down, nor how long that takes.',
  suggestion: 'Say what moves it and how long it may take: a load balancer that stops sending to a region that is down, a name that is looked up again, or a person.',
  evaluate: ({ model, nodes, raise }) => {
    const regionFor = regionLookup(model)
    const region = new Map(nodes.map((node) => [node.id, regionFor(node.id)?.id]))
    // Every region that a block of each name sits in. A block drawn in more than one of them is a copy with a standby.
    const drawnIn = new Map<string, Set<string>>()
    for (const node of nodes) {
      const inRegion = region.get(node.id)
      if (isGroup(node) || inRegion === undefined) continue
      drawnIn.set(node.name, new Set([...(drawnIn.get(node.name) ?? []), inRegion]))
    }
    const copies = nodes.filter((node) => {
      const inRegion = region.get(node.id)
      return !isGroup(node) && inRegion !== undefined && (drawnIn.get(node.name)?.size ?? 0) > 1
    })
    return raise(copies)
  },
}
