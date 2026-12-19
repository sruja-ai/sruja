import { callOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** Past this many tries of one call along one path, the question is asked. */
const MOST_TRIES = 4

const WHY =
  'A call that is retried, to a block that retries its own calls, multiplies on the way down: one request from the top can reach the bottom many times over, and all of it lands on whatever is struggling.'

/** What arrives at a block: how many calls one has become along the way that multiplies most, and the last line of that way. */
type Arrived = { tries: number; by: ModelEdge | null }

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
    const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id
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

    const arrived = new Map<string, Arrived>()
    const at = (id: string): Arrived => arrived.get(id) ?? { tries: 1, by: null }
    for (const id of order) {
      for (const edge of leaving.get(id) ?? []) {
        const reaching = at(id).tries * tries(edge)
        if (reaching > at(edge.to).tries) arrived.set(edge.to, { tries: reaching, by: edge })
      }
    }

    // A line that retries nothing of its own does not add to what arrives, so it is not asked about however much does.
    const stacked = forwards.filter((edge) => tries(edge) > 1 && at(edge.from).tries * tries(edge) > MOST_TRIES)
    return stacked.flatMap((edge) => {
      const way = [...theWayBack(edge, at), edge].filter((line) => tries(line) > 1)
      return raise([edge], { why: `${inWords(way, nameOf, retries, at(edge.from).tries * tries(edge))}. ${WHY}` })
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

/** The lines that bring the most calls to the block that makes this one, from where they start. */
function theWayBack(edge: ModelEdge, at: (id: string) => Arrived): ModelEdge[] {
  const way: ModelEdge[] = []
  for (let by = at(edge.from).by; by; by = at(by.from).by) way.unshift(by)
  return way
}

/** A way in words: "a retries b up to 3 times, and b retries c up to 3 times, so one call from a can reach c 16 times". */
function inWords(way: readonly ModelEdge[], nameOf: (id: string) => string, retries: (edge: ModelEdge) => number, reached: number): string {
  const each = way.map((edge) => `${nameOf(edge.from)} retries ${nameOf(edge.to)} up to ${retries(edge)} ${retries(edge) === 1 ? 'time' : 'times'}`)
  const counted = each.length === 1 ? each[0] : `${each.slice(0, -1).join(', ')}, and ${each.at(-1)}`
  return `${counted}, so one call from ${nameOf(way[0]!.from)} can reach ${nameOf(way.at(-1)!.to)} ${reached} times`
}
