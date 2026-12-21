import { callOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import { originalReason, type Rule, type Target } from '../../../rules/types.ts'
import { elementUnconfirmed, restingOn, unconfirmedInputsOf, waitingGuessedOn } from './unconfirmedInputs.ts'

/** A whole number of milliseconds, said with its thousands: 1,250. */
const said = (ms: number) => ms.toLocaleString('en')

/**
 * A chain of latency targets (spec 14): a connection that promises a time, where a path of calls behind it — each waiting
 * for the next — already promises more in sum than it does. Only calls that wait are followed, and only the targets that
 * are given are added, so a path is asked about only when the numbers known already exceed: it cannot be asked by mistake.
 * Asked once for each connection with a target, naming the path that is longest. A block with several calls out of it
 * gives several paths, each followed on its own. Where the target here, a promise behind it, or whether a
 * line on the path waits, was inferred or generated and nobody confirmed it, the result is `unverified`
 * rather than proven, and names the connection to confirm.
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
    // The longest sum of given targets behind a call, and the promises along it. A call without a target ends a path.
    const longestBehind = (id: string, seen: ReadonlySet<string>): { sum: number; path: ModelEdge[] } => {
      let best = { sum: 0, path: [] as ModelEdge[] }
      for (const edge of edges) {
        if (edge.from !== id || callOf(edge) !== 'sync' || seen.has(edge.to)) continue
        const target = targetOf(edge)
        if (target == null) continue
        const behind = longestBehind(edge.to, new Set([...seen, edge.to]))
        const candidate = { sum: behind.sum + target, path: [edge, ...behind.path] }
        if (candidate.sum > best.sum) best = candidate
      }
      return best
    }

    const asked = new Set<string>()
    const broken: { target: Target; why: string; outcome?: 'unverified'; original?: string }[] = []
    for (const edge of edges) {
      if (asked.has(edge.id) || callOf(edge) !== 'sync') continue
      const target = targetOf(edge)
      if (target == null) continue
      const behind = longestBehind(edge.to, new Set([edge.from, edge.to]))
      if (behind.sum <= target) continue
      asked.add(edge.id)
      const plain = `${nameOf(edge.from)} is meant to answer in ${said(target)} ms, and the calls behind it, one after the other, promise ${behind.path.map((hop) => said(targetOf(hop)!)).join(', then ')}: ${said(behind.sum)} ms.`
      // The broken budget is proven only when the target here and every promise behind it was chosen,
      // and every line on the path is known to wait: one unconfirmed guess among them leaves the result
      // unverified, naming the connection to confirm. A proposal marks a connection as a whole, so
      // there the doubt is named as the connection itself.
      const guesses = [edge, ...behind.path].flatMap((hop) =>
        elementUnconfirmed(hop)
          ? [`the connection from ${nameOf(hop.from)} to ${nameOf(hop.to)}`]
          : [
              ...unconfirmedInputsOf(hop, ['latencyTargetMs']).map(() => `the promise on ${nameOf(hop.from)} to ${nameOf(hop.to)}`),
              ...waitingGuessedOn(hop, nameOf),
            ],
      )
      const rests = guesses.length > 0 ? ` ${restingOn(guesses)}` : ''
      // The reason carries the doubt, but the saved question key stays on the plain words, so a comment
      // or note written before the promise is confirmed still finds the question after.
      broken.push({
        target: edge,
        why: `${plain}${rests}`,
        ...(guesses.length > 0 ? { outcome: 'unverified' as const, original: plain } : {}),
      })
    }
    return broken.flatMap(({ target, why, outcome, original }) =>
      raise([target], { why, ...(outcome === undefined ? {} : { outcome }) }).map((finding) => (original === undefined ? finding : { ...finding, [originalReason]: original })),
    )
  },
}
