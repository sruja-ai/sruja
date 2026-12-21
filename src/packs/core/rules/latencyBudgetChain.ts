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
 * Asked once for each connection with a target, naming the path that breaks its budget that is longest among
 * those that are proven — so that a guess beside it cannot hide the proof — and the longest of all only when
 * every path that breaks it rests on a guess. The question is known by the longest path of all whichever is
 * named, so confirming a guess, which changes what the card says, does not make it another question.
 * A block with several calls out of it gives several paths, each followed on its own. Where the target here, a
 * promise behind it, or whether a line on the path waits, was inferred or generated and nobody confirmed it,
 * the result is `unverified` rather than proven, and names the connection to confirm.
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
    // What doubts the promise a line makes: the line itself when a proposal marked it as a whole, or
    // else its target, or its waiting, when either was a guess. Nothing when the promise was chosen.
    const doubtsOf = (hop: ModelEdge): string[] =>
      elementUnconfirmed(hop)
        ? [`the connection from ${nameOf(hop.from)} to ${nameOf(hop.to)}`]
        : [
            ...unconfirmedInputsOf(hop, ['latencyTargetMs']).map(() => `the promise on ${nameOf(hop.from)} to ${nameOf(hop.to)}`),
            ...waitingGuessedOn(hop, nameOf),
          ]
    /** A path of calls: the targets given on it, added, and the lines that carry them. */
    type Path = { sum: number; path: ModelEdge[] }
    /** The promises of one path, one after the other. */
    const promised = (path: Path): string => path.path.map((hop) => said(targetOf(hop)!)).join(', then ')
    /**
     * The paths of given targets behind a call, the longest of each: of every path, and of those that rest
     * on no guess, so that a proof is kept beside a longer doubt. A call without a target ends a path.
     * A path is proven only when each promise on it was chosen and each line on it is known to wait.
     */
    const longestBehind = (id: string, seen: ReadonlySet<string>): { any: Path | null; proven: Path | null } => {
      let any: Path | null = null
      let proven: Path | null = null
      for (const edge of edges) {
        if (edge.from !== id || callOf(edge) !== 'sync' || seen.has(edge.to)) continue
        const target = targetOf(edge)
        if (target == null) continue
        const behind = longestBehind(edge.to, new Set([...seen, edge.to]))
        const through = (path: Path | null): Path => ({ sum: target + (path?.sum ?? 0), path: path === null ? [edge] : [edge, ...path.path] })
        const most = through(behind.any)
        if (any === null || most.sum > any.sum) any = most
        if (doubtsOf(edge).length === 0) {
          const sure = through(behind.proven)
          if (proven === null || sure.sum > proven.sum) proven = sure
        }
      }
      return { any, proven }
    }

    const asked = new Set<string>()
    /**
     * One broken budget as it is asked about: its reason, the proof the card shows, the words its saved
     * key keeps, and whether it rests on a guess.
     */
    const broken: { target: Target; why: string; shown: string; saved: string; doubted: boolean }[] = []
    for (const edge of edges) {
      if (asked.has(edge.id) || callOf(edge) !== 'sync') continue
      const target = targetOf(edge)
      if (target == null) continue
      const behind = longestBehind(edge.to, new Set([edge.from, edge.to]))
      // Of the paths behind that break the budget, the longest proven one is the one asked about, so a
      // guess on a longer one cannot hide the proof. The longest of all stands only when every path that
      // breaks the budget rests on a guess.
      const over = behind.proven !== null && behind.proven.sum > target ? behind.proven : behind.any
      if (over === null || over.sum <= target) continue
      asked.add(edge.id)
      const words = (path: Path): string =>
        `${nameOf(edge.from)} is meant to answer in ${said(target)} ms, and the calls behind it, one after the other, promise ${promised(path)}: ${said(path.sum)} ms.`
      const shown = words(over)
      // The broken budget is proven only when the target here and every promise behind it was chosen,
      // and every line on the path is known to wait: one unconfirmed guess among them leaves the result
      // unverified, naming the connection to confirm. A proposal marks a connection as a whole, so
      // there the doubt is named as the connection itself.
      const guesses = [edge, ...over.path].flatMap(doubtsOf)
      const doubted = guesses.length > 0
      broken.push({
        target: edge,
        shown,
        why: `${shown}${doubted ? ` ${restingOn(guesses)}` : ''}`,
        // The question is known by the longest path of all, whichever path is shown: confirming the
        // longer one changes what the card says, from the shorter proof to the longer, and must not
        // make it another question. A comment or note written under the first still finds it.
        saved: words(behind.any ?? over),
        doubted,
      })
    }
    // The reason carries the doubt and the proof shown; the saved question key keeps the words of the
    // longest path, so a comment or note written before still finds the question after.
    return broken.flatMap(({ target, why, shown, saved, doubted }) => {
      const findings = raise([target], { why, ...(doubted ? { outcome: 'unverified' as const } : {}) })
      return doubted || shown !== saved ? findings.map((finding) => ({ ...finding, [originalReason]: saved })) : findings
    })
  },
}
