import { callOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

const WHY = 'Each call waits for the next to answer, so nothing in the circle finishes until a timeout breaks it, and one request holds a worker at every block on the way round.'

/**
 * Calls that go round in a circle, each waiting for the next to answer. Nothing that does not wait can be in one, so a
 * message sent, a take and a stream are left out. Asked once for each knot of such calls, however many circles run through
 * it, and said of the first call in the drawing that is in the knot, so that a question put aside stays put aside.
 */
export const callLoop: Rule = {
  id: 'core-call-loop',
  severity: 'high',
  kind: 'advisory',
  question: 'What happens when these calls go round in a circle?',
  why: WHY,
  suggestion: 'Break the circle: let one of them send to a queue instead of waiting, or return at once and tell the caller later.',
  evaluate: ({ edges, nodes, raise }) => {
    // The calls that wait, by the block that makes each, in the order of the drawing.
    const waiting = new Map<string, ModelEdge[]>()
    for (const edge of edges) {
      if (callOf(edge) === 'sync') waiting.set(edge.from, [...(waiting.get(edge.from) ?? []), edge])
    }
    const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id

    return knots(nodes, waiting)
      .map((knot) => ({ knot, first: edges.find((edge) => knot.has(edge.from) && knot.has(edge.to))! }))
      .toSorted((a, b) => edges.indexOf(a.first) - edges.indexOf(b.first))
      .flatMap(({ knot, first }) => raise([first], { why: `${inWords(wayRound(first.from, knot, waiting), nameOf)}. ${WHY}` }))
  },
}

/**
 * The knots of calls that wait: each a group of blocks in which every one is reached from every other by such calls, so
 * that calls can go round. A block on its own is a knot only if it calls itself. Every knot has a call in it, since it takes
 * one to go round.
 */
function knots(nodes: readonly ModelNode[], waiting: ReadonlyMap<string, readonly ModelEdge[]>): Set<string>[] {
  const order = new Map<string, number>()
  const lowest = new Map<string, number>()
  const open: string[] = []
  // Whether a block is still open, so a call back up the way is known without searching the whole stack.
  const onOpen = new Set<string>()
  const found: Set<string>[] = []

  // Depth first from a block, the walk kept on a stack of its own: a drawing thousands of calls
  // deep is deeper than the call stack can take, and each block is entered once either way.
  type Frame = { id: string; out: readonly ModelEdge[]; at: number }
  const enter = (stack: Frame[], id: string): void => {
    order.set(id, order.size)
    lowest.set(id, order.get(id)!)
    open.push(id)
    onOpen.add(id)
    stack.push({ id, out: waiting.get(id) ?? [], at: 0 })
  }

  for (const { id: root } of nodes) {
    if (order.has(root)) continue
    const stack: Frame[] = []
    enter(stack, root)
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!
      if (frame.at < frame.out.length) {
        const to = frame.out[frame.at]!.to
        frame.at++
        // A call into a knot found earlier says nothing about this one. A call back up the way says this block is in it.
        if (!order.has(to)) enter(stack, to)
        else if (onOpen.has(to)) lowest.set(frame.id, Math.min(lowest.get(frame.id)!, order.get(to)!))
        continue
      }
      stack.pop()
      const own = order.get(frame.id)!
      if (lowest.get(frame.id) === own) {
        const knot = new Set<string>()
        for (let last = open.pop()!; ; last = open.pop()!) {
          knot.add(last)
          onOpen.delete(last)
          if (last === frame.id) break
        }
        if (knot.size > 1 || (waiting.get(frame.id) ?? []).some((edge) => edge.to === frame.id)) found.push(knot)
      }
      // What the block it was reached from waits on includes what this one came to.
      const parent = stack[stack.length - 1]
      if (parent !== undefined) lowest.set(parent.id, Math.min(lowest.get(parent.id)!, lowest.get(frame.id)!))
    }
  }

  return found
}

/** One way round a knot of calls, starting from the block that makes the first of them: the first way found, block by block. */
function wayRound(start: string, knot: ReadonlySet<string>, waiting: ReadonlyMap<string, readonly ModelEdge[]>): string[] {
  // The walk is kept on a stack of its own, for the same reason the knot search is: a circle may
  // hold thousands of blocks.
  const path: string[] = [start]
  const seen = new Set<string>([start])
  const stack: { id: string; out: readonly ModelEdge[]; at: number }[] = [{ id: start, out: waiting.get(start) ?? [], at: 0 }]
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!
    if (frame.at >= frame.out.length) {
      stack.pop()
      path.pop()
      seen.delete(frame.id)
      continue
    }
    const to = frame.out[frame.at++]!.to
    if (to === start) return path
    // A block already on the way is not gone through twice, so the way grows shorter to walk each time.
    if (!knot.has(to) || seen.has(to)) continue
    seen.add(to)
    path.push(to)
    stack.push({ id: to, out: waiting.get(to) ?? [], at: 0 })
  }
  return [start]
}

/** A way round in words: "Orders calls Payments, which calls Orders again", or "Orders calls itself". */
function inWords(path: readonly string[], nameOf: (id: string) => string): string {
  const [start, ...rest] = path
  if (rest.length === 0) return `${nameOf(start!)} calls itself, and waits for its own answer`
  const on = rest.slice(1).map((id) => `, which calls ${nameOf(id)}`).join('')
  return `${nameOf(start!)} calls ${nameOf(rest[0]!)}${on}, which calls ${nameOf(start!)} again`
}
