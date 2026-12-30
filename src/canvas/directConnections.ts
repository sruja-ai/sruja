import type { ModelEdge, ModelNode } from '../model/types.ts'

export type DirectNeighbor = { id: string; name: string; count: number }

/** Returns named direct neighbors, grouping parallel edges and reporting self-loops once. */
export function directConnections(blockId: string, nodes: readonly ModelNode[], edges: readonly ModelEdge[]) {
  const names = new Map(nodes.map((node) => [node.id, node.name.trim() || 'Unnamed block']))
  const incoming = new Map<string, number>()
  const outgoing = new Map<string, number>()
  let selfLoops = 0

  for (const edge of edges) {
    if (edge.from === blockId && edge.to === blockId) {
      selfLoops += 1
    } else if (edge.to === blockId && names.has(edge.from)) {
      incoming.set(edge.from, (incoming.get(edge.from) ?? 0) + 1)
    } else if (edge.from === blockId && names.has(edge.to)) {
      outgoing.set(edge.to, (outgoing.get(edge.to) ?? 0) + 1)
    }
  }

  const list = (counts: Map<string, number>): DirectNeighbor[] => [...counts].map(([id, count]) => ({ id, name: names.get(id)!, count }))
  return { incoming: list(incoming), outgoing: list(outgoing), selfLoops }
}
