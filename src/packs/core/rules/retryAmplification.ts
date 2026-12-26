import { callOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import { originalReason, retryBound, type Finding, type RetryBound, type RetryRoute, type Rule } from '../../../rules/types.ts'
import { elementUnconfirmed, restingOn, unconfirmedInputsOf, waitingGuessedOn } from './unconfirmedInputs.ts'

/** Past this many tries of one call along one path, the question is asked. */
const MOST_TRIES = 4

const WHY =
  'A call that is retried, to a block that retries its own calls, multiplies on the way down: one request from the top can reach the bottom many times over, and all of it lands on whatever is struggling.'

const DETAIL_LIMIT = 3

/**
 * The doubts a path carries, from the first retrying line on. Each arrival keeps the list of the arrival
 * before it and adds its own names in front, so a long line of marked bridges costs the walk no more than
 * a short one; where copying the list at every line made it grow with the square of the length, for a
 * path that asks nothing. The names are read out only where a finding says them.
 */
type Doubts = { names: string[]; before: Doubts } | null

/** The names a path is doubted by, from the first line on it to the last. */
const doubtedBy = (doubts: Doubts): string[] => {
  const lines: string[][] = []
  for (let at = doubts; at !== null; at = at.before) lines.push(at.names)
  return lines.reverse().flat()
}

/** What one path brings to a block. `doubts` names every line on the path that its count is doubted by; a proven count carries none. `route` is null until a line retries. */
type Arrival = { tries: number; retryCount: number; caller: string | null; details: string; doubts: Doubts; route: RetryRoute | null }
const INITIAL: Arrival = { tries: 1, retryCount: 0, caller: null, details: '', doubts: null, route: null }
/** What has arrived at a block: the most of every path there, and the most of the paths that rest on no guess, so a proof is kept beside a larger doubt. */
type Reached = { any: Arrival; proven: Arrival }
const START: Reached = { any: INITIAL, proven: INITIAL }

/**
 * Retries stacked on retries along a path of calls that wait. Each line multiplies what arrives at it by the number of times
 * it is tried, and a path is asked about where that comes to more than four: of the line that retries and takes it there,
 * and of any line below that retries again. A circuit breaker and a line safe to repeat each stop another question, not
 * this one. No path goes twice round a circle of calls, which is asked about by its own question. Where a
 * retry count on the path, or whether a line on it waits, was inferred or generated and nobody confirmed
 * it, the result is `unverified` rather than proven, and names every connection the doubt comes from.
 * The question is known by the most of every path whichever count is named, so confirming a guess, which
 * changes what the card says, does not make it another question.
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
    const arrived = new Map<string, Reached>()
    const at = (id: string): Reached => arrived.get(id) ?? START
    for (const id of order) {
      for (const edge of leaving.get(id) ?? []) {
        const before = at(id)
        const attempts = tries(edge)
        const own = guessedOn(edge)
        // A doubt nobody confirmed takes its doubt with it down the path — a retry count that was a
        // guess, a line whose waiting was, or a connection a proposal marked as a whole. From the
        // first retrying line on, the doubt rides: a marked line that retries nothing itself still
        // leaves every count below resting on what it says. One ahead of the first retrying line
        // carries none — no count passes through it — and keeps the checked-by-a-person question of
        // its own. The doubt rides in the doubts alone, so the words the saved key keeps do not
        // move when the mark is added or confirmed.
        const carry = (arrival: Arrival): Arrival => {
          const doubts = own.length === 0 ? arrival.doubts : { names: own, before: arrival.doubts }
          // A line that retries nothing of its own does not add to what arrives.
          if (attempts === 1) {
            const route = arrival.route && { blockId: edge.to, before: arrival.route }
            return own.length === 0 && route === null ? arrival : { ...arrival, doubts, route }
          }
          return {
            tries: arrival.tries * attempts,
            retryCount: arrival.retryCount + 1,
            caller: arrival.caller ?? nameOf(id),
            details: arrival.details ? `${arrival.details}, ${describe(edge)}` : describe(edge),
            doubts,
            route: { blockId: edge.to, before: arrival.route ?? { blockId: id, before: null } },
          }
        }
        // The most of every path is kept whatever it rests on; the most that rests on no doubt is kept
        // beside it. Of two that try the same number of times, one proven and one doubted, the doubted
        // one does not displace the other from either place.
        const reached = at(edge.to)
        const most = carry(before.any)
        const sure = own.length === 0 ? carry(before.proven) : null
        const more = (arrival: Arrival, than: Arrival) => arrival.tries > than.tries
        const mostIsMore = more(most, reached.any)
        const sureIsMore = sure !== null && more(sure, reached.proven)
        if (mostIsMore || sureIsMore) {
          arrived.set(edge.to, { any: mostIsMore ? most : reached.any, proven: sureIsMore && sure !== null ? sure : reached.proven })
        }
      }
    }

    // A line that retries nothing of its own does not add to what arrives, so it is not asked about however much does.
    const stacked = forwards.filter((edge) => tries(edge) > 1 && at(edge.from).any.tries * tries(edge) > MOST_TRIES)
    return stacked.flatMap((edge) => {
      const reached = at(edge.from)
      const attempts = tries(edge)
      const own = guessedOn(edge)
      // Of the counts that go past four along this line, one that is proven is the one asked about, so a
      // guess on a path that multiplies more cannot hide the proof; the most of all is asked about, as
      // unverified, only when no proven count is past four. A count is proven only when every retry
      // count on its path was chosen and every line on it is known to wait: one unconfirmed guess
      // anywhere above leaves the whole result unverified, naming where the doubt comes from.
      const proven = own.length === 0 && reached.proven.tries * attempts > MOST_TRIES
      const before = proven ? reached.proven : reached.any
      const guesses = proven ? [] : [...own, ...doubtedBy(before.doubts)]
      const target = nameOf(edge.to)
      const last = describe(edge)
      /** What one arrival comes to along this line: how many tries, over how many lines that retry, and the words that count them. */
      const coming = (arrival: Arrival) => {
        const total = arrival.tries * attempts
        const caller = arrival.caller ?? nameOf(edge.from)
        const details = arrival.details ? `${arrival.details}, and ${last}` : last
        return {
          total,
          caller,
          count: arrival.retryCount + 1,
          words: `${details}, so one call from ${caller} can reach ${target} ${total} times. ${WHY}`,
        }
      }
      const shown = coming(before)
      // The question is known by the most of every path, whichever count is shown: confirming a larger
      // one changes what the card says, from the smaller proof to the larger, and must not make it
      // another question.
      const saved = coming(reached.any).words
      const bound: RetryBound = {
        calls: reached.any.tries * attempts,
        unconfirmed: own.length > 0 || reached.any.doubts !== null,
        route: { blockId: edge.to, before: reached.any.route ?? { blockId: edge.from, before: null } },
      }
      const rests = guesses.length > 0 ? ` ${restingOn(guesses)}` : ''
      const asked = guesses.length > 0 ? { outcome: 'unverified' as const } : {}
      // The reason carries the doubt and the count shown; the saved question key keeps the words of the
      // most of every path, so a comment or note written before still finds the question after.
      const keeping = (findings: Finding[]): Finding[] =>
        findings.map(finding => ({ ...finding, [retryBound]: bound, ...(rests === '' && shown.words === saved ? {} : { [originalReason]: saved }) }))
      if (shown.count <= DETAIL_LIMIT && shown.total <= Number.MAX_SAFE_INTEGER) return keeping(raise([edge], { why: `${shown.words}${rests}`, ...asked }))

      // Keep distinct paths separate even if their summaries happen to read the same.
      const amount = shown.total > Number.MAX_SAFE_INTEGER ? 'over 9 quadrillion' : String(shown.total)
      const why = `With retries on ${shown.count} ${shown.count === 1 ? 'connection' : 'connections'}, one call from ${shown.caller} can reach ${target} ${amount} times. ${last}.${rests}`
      return raise([edge], { why, ...asked }).map(finding => ({ ...finding, [originalReason]: saved, [retryBound]: bound }))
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
