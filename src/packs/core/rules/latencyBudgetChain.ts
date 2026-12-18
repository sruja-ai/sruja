import { callOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import type { Rule, Target } from '../../../rules/types.ts'

/** A whole number of milliseconds, said with its thousands: 1,250. */
const said = (ms: number) => ms.toLocaleString('en')

/**
 * A chain of latency targets (spec 14): a connection that promises a time, where a path of calls behind it — each waiting
 * for the next — already promises more in sum than it does. Only calls that wait are followed, and only the targets that
 * are given are added, so a path is asked about only when the numbers known already exceed: it cannot be asked by mistake.
 * Asked once for each connection with a target, naming the path that is longest. A block with several calls out of it
 * gives several paths, each followed on its own.
 */
export const latencyBudgetChain: Rule = {
  id: 'core-latency-budget-chain',
  severity: 'warn',
  kind: 'invariant',
  question: 'What happens if every call behind this takes as long as it promises?',
  why: 'While they keep their own targets, this connection cannot meet the one it makes: what it promises is less than what it waits for.',
  suggestion: 'Promise more here, or promise less on one of them, or stop waiting for one of them.',
  evaluate: ({ nodes, edges, propsOf, raise }) => {
    const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id
    const targetOf = (edge: ModelEdge): number | null => {
      const said = propsOf(edge).latencyTargetMs
      return typeof said === 'number' ? said : null
    }
    // The longest sum of given targets behind a call, and the amounts along it. A call without a target ends a path.
    const longestBehind = (id: string, seen: ReadonlySet<string>): { sum: number; path: number[] } => {
      let best = { sum: 0, path: [] as number[] }
      for (const edge of edges) {
        if (edge.from !== id || callOf(edge) !== 'sync' || seen.has(edge.to)) continue
        const target = targetOf(edge)
        if (target == null) continue
        const behind = longestBehind(edge.to, new Set([...seen, edge.to]))
        const candidate = { sum: behind.sum + target, path: [target, ...behind.path] }
        if (candidate.sum > best.sum) best = candidate
      }
      return best
    }

    const asked = new Set<string>()
    const broken: { target: Target; why: string }[] = []
    for (const edge of edges) {
      if (asked.has(edge.id) || callOf(edge) !== 'sync') continue
      const target = targetOf(edge)
      if (target == null) continue
      const behind = longestBehind(edge.to, new Set([edge.from, edge.to]))
      if (behind.sum <= target) continue
      asked.add(edge.id)
      broken.push({
        target: edge,
        why: `${nameOf(edge.from)} is meant to answer in ${said(target)} ms, and the calls behind it, one after the other, promise ${behind.path.map(said).join(', then ')}: ${said(behind.sum)} ms.`,
      })
    }
    return broken.flatMap(({ target, why }) => raise([target], { why }))
  },
}
