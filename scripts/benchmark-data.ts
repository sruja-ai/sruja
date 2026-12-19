import { core } from '../src/packs/core/manifest.ts'
import type { Model, ModelEdge, ModelNode } from '../src/model/types.ts'

const CORE = { id: core.id, version: core.version }

/** One service block on a grid, as a saved diagram keeps one. */
function service(id: string): ModelNode {
  return { id, type: 'service', name: `Service ${id}`, props: { instances: 2 } }
}

/**
 * A drawing of `blocks` services in rows, joined in one chain with a back edge every third node
 * to a node 21 places earlier: enough shape for path rules to walk, without a fully connected graph.
 */
export function drawingOf(blocks: number, extraConnections = false): Model {
  const nodes = Array.from({ length: blocks }, (_, at) => service(`s${at + 1}`))
  const layout = Object.fromEntries(nodes.map((node, at) => [node.id, { x: (at % 20) * 240, y: Math.floor(at / 20) * 120, w: 200, h: 64 }]))
  const edges: ModelEdge[] = []
  for (let at = 1; at < nodes.length; at++) {
    const from = nodes[at - 1]!.id
    const to = nodes[at]!.id
    edges.push({ id: `e${at}`, from, to, props: { call: 'sync', timeoutMs: 1000, retries: at % 4 } })
    // A second path back to the row above, so the graph is not one line and the walks branch.
    if (at > 20 && at % 3 === 0) edges.push({ id: `c${at}`, from: to, to: nodes[at - 21]!.id, props: { call: 'sync', timeoutMs: 800 } })
  }
  // Keep the original graph and add the exact 1,000 / 1,500 case from #196 on request.
  if (blocks === 1000 && extraConnections) {
    for (let at = 20; edges.length < 1500; at += 5) {
      edges.push({ id: `v${at}`, from: nodes[at]!.id, to: nodes[at - 20]!.id, props: { call: 'sync', timeoutMs: 800 } })
    }
  }
  return { version: 1, nodes, edges, layout, dismissed: [], packs: [CORE] }
}

/** The median and the 95th percentile (nearest rank) of the samples, in milliseconds. */
export function summary(samples: readonly number[]): { median: number; p95: number } {
  const sorted = [...samples].sort((one, other) => one - other)
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))] ?? 0
  return { median: at(0.5), p95: at(0.95) }
}

export function benchmarkOptions(args: readonly string[]) {
  function argOf(name: string, fallback: string): string {
    const at = args.indexOf(name)
    return at === -1 ? fallback : (args[at + 1] ?? '')
  }

  const sizes = argOf('--sizes', '100,1000,5000').split(',').map(Number)
  const samples = Number(argOf('--samples', '10'))
  if (![...sizes, samples].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('Expected positive integer sizes and sample count')
  }
  const extraConnections = args.includes('--1500-edges')
  if (extraConnections && !sizes.includes(1000)) throw new Error('--1500-edges requires 1000 in --sizes')
  return { sizes, samples, extraConnections }
}
