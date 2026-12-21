import { callOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import { originalReason, type Rule } from '../../../rules/types.ts'
import { elementUnconfirmed, restingOn, unconfirmedInputsOf, waitingGuessedOn } from './unconfirmedInputs.ts'

/** Past this many tries of one call along one path, the question is asked. */
const MOST_TRIES = 4

const WHY =
  'A call that is retried, to a block that retries its own calls, multiplies on the way down: one request from the top can reach the bottom many times over, and all of it lands on whatever is struggling.'

const DETAIL_LIMIT = 3

/** Share the prefix of the saved question key across downstream calls. */
type Arrival = { tries: number; retryCount: number; caller: string | null; details: string; guesses: string[] }
const INITIAL: Arrival = { tries: 1, retryCount: 0, caller: null, details: '', guesses: [] }

/**
 * Retries stacked on retries along a path of calls that wait. Each line multiplies what arrives at it by the number of times
 * it is tried, and a path is asked about where that comes to more than four: of the line that retries and takes it there,
 * and of any line below that retries again. A circuit breaker and a line safe to repeat each stop another question, not
 * this one. No path goes twice round a circle of calls, which is asked about by its own question. Where a
 * retry count on the path, or whether a line on it waits, was inferred or generated and nobody confirmed
 * it, the result is `unverified` rather than proven, and names every connection the doubt comes from.
 */
export const retryAmplification: Rule = {
  id: 'core-retry-amplification',
  severity: 'warn',
  kind: 'invariant',
  question: 'What happens when retries stack on retries?',
  why: WHY,
  suggestion: 'Retry at one level only: let the caller at the top decide, and have the blocks below return at once.',
  evaluate: ({ edges, nodes, propsOf, raise }) => {
    const names = new Map(nodes.map(node => [node.id, node.name]))
    const nameOf = (id: string) => names.get(id) ?? id
    const retries = (edge: ModelEdge) => Number(propsOf(edge).retries ?? 0)
    // How many times one call is made along a line: the first time, and each retry.
    const tries = (edge: ModelEdge) => retries(edge) + 1
    const describe = (edge: ModelEdge) => `${nameOf(edge.from)} retries ${nameOf(edge.to)} up to ${retries(edge)} ${retries(edge) === 1 ? 'time' : 'times'}`
    const { forwards, order } = straight(edges.filter((edge) => callOf(edge) === 'sync'), nodes)
    // Each block's own lines, so a block is walked once over what leaves it rather than once over every line.
    const leaving = new Map<string, ModelEdge[]>()
    for (const edge of forwards) {
      const out = leaving.get(edge.from)
      if (out === undefined) leaving.set(edge.from, [edge])
      else out.push(edge)
    }

    // What the count on one line is doubted by, named for the reason of an unverified result: the
    // line itself when a proposal marked it as a whole, or else its retry count, or its waiting, when
    // either was a guess.
    const guessedOn = (edge: ModelEdge): string[] =>
      elementUnconfirmed(edge)
        ? [`the connection from ${nameOf(edge.from)} to ${nameOf(edge.to)}`]
        : [
            ...unconfirmedInputsOf(edge, ['retries']).map(() => `the retries on ${nameOf(edge.from)} to ${nameOf(edge.to)}`),
            ...waitingGuessedOn(edge, nameOf),
          ]
    const arrived = new Map<string, Arrival>()
    const at = (id: string) => arrived.get(id) ?? INITIAL
    for (const id of order) {
      for (const edge of leaving.get(id) ?? []) {
        const before = at(id)
        const attempts = tries(edge)
        const reaching = before.tries * attempts
        if (reaching > at(edge.to).tries) {
          // A retry count nobody confirmed takes its doubt with it down the path — and so does a
          // connection a proposal marked as a whole. From the first retrying line on, the doubt
          // rides: a marked line that retries nothing itself still leaves every count below resting
          // on what it says. One ahead of the first retrying line carries none — no count passes
          // through it — and keeps the checked-by-a-person question of its own. The doubt rides in
          // the guesses alone, so the words the saved key keeps do not move when the mark is added
          // or confirmed.
          const own = guessedOn(edge)
          const guesses = own.length === 0 ? before.guesses : [...before.guesses, ...own]
          const arrival: Arrival =
            attempts === 1
              ? own.length === 0
                ? before
                : { ...before, guesses }
              : {
                  tries: reaching,
                  retryCount: before.retryCount + 1,
                  caller: before.caller ?? nameOf(id),
                  details: before.details ? `${before.details}, ${describe(edge)}` : describe(edge),
                  guesses,
                }
          arrived.set(edge.to, arrival)
        }
      }
    }

    // A line that retries nothing of its own does not add to what arrives, so it is not asked about however much does.
    const stacked = forwards.filter((edge) => tries(edge) > 1 && at(edge.from).tries * tries(edge) > MOST_TRIES)
    return stacked.flatMap((edge) => {
      const before = at(edge.from)
      const total = before.tries * tries(edge)
      const caller = before.caller ?? nameOf(edge.from)
      const target = nameOf(edge.to)
      const last = describe(edge)
      const details = before.details ? `${before.details}, and ${last}` : last
      const original = `${details}, so one call from ${caller} can reach ${target} ${total} times. ${WHY}`
      const count = before.retryCount + 1
      // The count is proven only when every retry count on its path was chosen and every line on it is
      // known to wait; one unconfirmed guess anywhere above leaves the whole result unverified, naming
      // where the doubt comes from.
      const own = guessedOn(edge)
      const guesses = own.length === 0 ? before.guesses : [...before.guesses, ...own]
      const rests = guesses.length > 0 ? ` ${restingOn(guesses)}` : ''
      const asked = guesses.length > 0 ? { outcome: 'unverified' as const } : {}
      if (count <= DETAIL_LIMIT && total <= Number.MAX_SAFE_INTEGER) {
        const findings = raise([edge], { why: `${original}${rests}`, ...asked })
        // The saved question key stays on the plain words, so a comment or note written before the
        // count is confirmed still finds the question after.
        return rests === '' ? findings : findings.map(finding => ({ ...finding, [originalReason]: original }))
      }

      // Keep distinct paths separate even if their summaries happen to read the same.
      const amount = total > Number.MAX_SAFE_INTEGER ? 'over 9 quadrillion' : String(total)
      const why = `With retries on ${count} ${count === 1 ? 'connection' : 'connections'}, one call from ${caller} can reach ${target} ${amount} times. ${last}.${rests}`
      return raise([edge], { why, ...asked }).map(finding => ({ ...finding, [originalReason]: original }))
    })
  },
}

/**
 * The lines that wait, less those that close a circle of calls, and the blocks in an order that no line left runs back
 * through. Each block is walked once, so this comes to an end however the calls are joined. The walk keeps its own
 * stack rather than the call stack, so a chain of thousands of calls is no deeper than one of three.
 */
function straight(waits: readonly ModelEdge[], nodes: readonly ModelNode[]): { forwards: ModelEdge[]; order: string[] } {
  const leaving = new Map<string, ModelEdge[]>()
  for (const edge of waits) {
    const out = leaving.get(edge.from)
    if (out === undefined) leaving.set(edge.from, [edge])
    else out.push(edge)
  }
  const down = new Set<string>()
  const done = new Set<string>()
  const order: string[] = []
  const back = new Set<ModelEdge>()

  const visit = (start: string) => {
    const stack: { id: string; edges: ModelEdge[]; at: number }[] = []
    const enter = (id: string) => {
      down.add(id)
      stack.push({ id, edges: leaving.get(id) ?? [], at: 0 })
    }
    enter(start)
    while (stack.length > 0) {
      const frame = stack.at(-1)!
      const edge = frame.edges[frame.at]
      if (edge === undefined) {
        down.delete(frame.id)
        done.add(frame.id)
        order.push(frame.id)
        stack.pop()
        continue
      }
      frame.at++
      // A line back to a block still being walked closes a circle.
      if (down.has(edge.to)) back.add(edge)
      else if (!done.has(edge.to)) enter(edge.to)
    }
  }
  for (const { id } of nodes) if (!done.has(id)) visit(id)

  return { forwards: waits.filter((edge) => !back.has(edge)), order: order.reverse() }
}
