import { callOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** Past this many tries of one call along one path, the question is asked. */
const MOST_TRIES = 4

const WHY =
  'A call that is retried, to a block that retries its own calls, multiplies on the way down: one request from the top can reach the bottom many times over, and all of it lands on whatever is struggling.'

const DETAIL_LIMIT = 3

/** Keep enough detail for a short explanation even when the winning path is very long. */
type Arrival = { tries: number; retryCount: number; firstRetries: readonly ModelEdge[] }
const INITIAL: Arrival = { tries: 1, retryCount: 0, firstRetries: [] }

function follow(before: Arrival, edge: ModelEdge, attempts: number): Arrival {
  if (attempts === 1) return before
  const firstRetries = before.firstRetries
  return {
    tries: before.tries * attempts,
    retryCount: before.retryCount + 1,
    firstRetries: firstRetries.length < DETAIL_LIMIT ? [...firstRetries, edge] : firstRetries,
  }
}

/**
 * Retries stacked on retries along a path of calls that wait. Each line multiplies what arrives at it by the number of times
 * it is tried, and a path is asked about where that comes to more than four: of the line that retries and takes it there,
 * and of any line below that retries again. A circuit breaker and a line safe to repeat each stop another question, not
 * this one. No path goes twice round a circle of calls, which is asked about by its own question.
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
    const { forwards, order } = straight(edges.filter((edge) => callOf(edge) === 'sync'), nodes)
    // Each block's own lines, so a block is walked once over what leaves it rather than once over every line.
    const leaving = new Map<string, ModelEdge[]>()
    for (const edge of forwards) {
      const out = leaving.get(edge.from)
      if (out === undefined) leaving.set(edge.from, [edge])
      else out.push(edge)
    }

    const arrived = new Map<string, Arrival>()
    const at = (id: string) => arrived.get(id) ?? INITIAL
    for (const id of order) {
      for (const edge of leaving.get(id) ?? []) {
        const reaching = follow(at(id), edge, tries(edge))
        if (reaching.tries > at(edge.to).tries) arrived.set(edge.to, reaching)
      }
    }

    // A line that retries nothing of its own does not add to what arrives, so it is not asked about however much does.
    const stacked = forwards.filter((edge) => tries(edge) > 1 && at(edge.from).tries * tries(edge) > MOST_TRIES)
    return stacked.flatMap((edge) => {
      const path = follow(at(edge.from), edge, tries(edge))
      return raise([edge], { why: inWords(path, edge, nameOf, retries) })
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

function inWords(path: Arrival, last: ModelEdge, nameOf: (id: string) => string, retries: (edge: ModelEdge) => number): string {
  const first = nameOf(path.firstRetries[0]!.from)
  const target = nameOf(last.to)
  const describe = (edge: ModelEdge) => `${nameOf(edge.from)} retries ${nameOf(edge.to)} up to ${retries(edge)} ${retries(edge) === 1 ? 'time' : 'times'}`
  const total = path.tries > Number.MAX_SAFE_INTEGER ? 'over 9 quadrillion' : String(path.tries)
  if (path.retryCount > DETAIL_LIMIT) {
    return `With retries on ${path.retryCount} connections, one call from ${first} can reach ${target} ${total} times. ${describe(last)}.`
  }
  const each = path.firstRetries.map(describe)
  const counted = each.length === 1 ? each[0] : `${each.slice(0, -1).join(', ')}, and ${each.at(-1)}`
  return `${counted}, so one call from ${first} can reach ${target} ${total} times. ${WHY}`
}
