import { callOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import type { Rule, RuleContext } from '../../../rules/types.ts'

type Asked = NonNullable<Parameters<RuleContext['raise']>[1]>

const GIVES_UP = 'gives up first, and every attempt after that is work nobody is waiting for.'

/**
 * A call that, with its retries, can take longer than a caller waits for the block that makes it. Nothing is asked where
 * either time is empty, since neither has been chosen, or is 0, which the question about hanging asks about. Only a service
 * or a job is read in the middle: they wait on the lines that come to them, as a load balancer does not.
 *
 * A block often has several callers that wait different lengths. A call that outlasts every one of them is asked plainly.
 * One that outlasts only the least patient is asked gently and names both, since nothing in a drawing says whose requests
 * reach it.
 */
export const timeoutBudget: Rule = {
  id: 'core-timeout-budget',
  severity: 'warn',
  kind: 'invariant',
  question: 'What happens if this call takes longer than its caller waits?',
  why: `With its retries, this call can take longer than its caller waits for an answer. The caller ${GIVES_UP}`,
  suggestion: 'Give this call a timeout that leaves room for its retries within what the caller waits, or have the caller wait longer.',
  evaluate: ({ edges, nodes, propsOf, isA, raise }) => {
    const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id
    const waits = (edge: ModelEdge) => callOf(edge) === 'sync'
    // A time chosen for a line. Empty and 0 are not one.
    const chosen = (edge: ModelEdge) => {
      const ms = propsOf(edge).timeoutMs
      return typeof ms === 'number' && ms > 0 ? ms : null
    }

    const outlasts: [edge: ModelEdge, asked: Asked][] = []
    for (const block of nodes) {
      if (!isA(block, 'service') && !isA(block, 'job')) continue
      // What each caller waits for this block, least patient first.
      const callers = edges
        .filter((edge) => edge.to === block.id && waits(edge))
        .map((edge) => ({ from: edge.from, ms: chosen(edge) }))
        .filter((caller): caller is { from: string; ms: number } => caller.ms !== null)
        .toSorted((a, b) => a.ms - b.ms)
      const hasty = callers[0]
      if (!hasty) continue
      // The caller that waits longest: the same one, where there is only one.
      const patient = callers.at(-1)!

      for (const edge of edges) {
        const ms = edge.from === block.id && waits(edge) ? chosen(edge) : null
        if (ms === null) continue
        const retries = Number(propsOf(edge).retries ?? 0)
        const longest = ms * (retries + 1)
        if (longest <= hasty.ms) continue
        const takes = retries > 0 ? `With its ${retries} retries, this call can take up to ${inTime(longest)}` : `This call can take up to ${inTime(longest)}`

        if (longest > patient.ms) {
          // With several callers it is said of all of them, so that the one named is not taken for the only one.
          const who =
            callers.length === 1
              ? `${nameOf(hasty.from)} waits only ${inTime(hasty.ms)} for ${nameOf(block.id)}`
              : `no caller of ${nameOf(block.id)} waits more than ${inTime(patient.ms)} for it`
          outlasts.push([edge, { severity: 'warn', why: `${takes}, and ${who}. The caller ${GIVES_UP}` }])
        } else {
          const impatient = nameOf(hasty.from)
          outlasts.push([
            edge,
            {
              severity: 'info',
              kind: 'advisory',
              why: `${takes}, and ${impatient} waits only ${inTime(hasty.ms)} for ${nameOf(block.id)}, though ${nameOf(patient.from)} waits ${inTime(patient.ms)}. Nothing in the drawing says whose requests come this far. If ${impatient}\u2019s do, ${impatient} ${GIVES_UP}`,
              suggestion: `Check whether ${impatient}\u2019s requests come this far. If they do, give this call a timeout that leaves room within what ${impatient} waits. If not, put this question aside.`,
            },
          ])
        }
      }
    }

    return outlasts.flatMap(([edge, asked]) => raise([edge], asked))
  },
}

/** A time in the largest unit it is round in: 4 min, 1 s, 600 ms. */
function inTime(ms: number): string {
  if (ms % 60000 === 0) return `${ms / 60000} min`
  if (ms % 1000 === 0) return `${ms / 1000} s`
  return `${ms} ms`
}
