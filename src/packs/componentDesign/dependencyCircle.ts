import type { Rule } from '../../rules/types.ts'
import { isADependency, listed } from './inside.ts'

/**
 * The parts of the dependencies in which every block depends on every other, round a circle. Each is one way round:
 * the first block in the diagram's order, then what it depends on, and back to it.
 */
function circlesOf(ids: readonly string[], linesOf: ReadonlyMap<string, readonly string[]>): string[][] {
  const order = new Map<string, number>()
  const lowest = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const circles: string[][] = []
  let next = 0

  const visit = (id: string) => {
    order.set(id, next)
    lowest.set(id, next)
    next++
    stack.push(id)
    onStack.add(id)
    for (const to of linesOf.get(id) ?? []) {
      if (!order.has(to)) {
        visit(to)
        lowest.set(id, Math.min(lowest.get(id)!, lowest.get(to)!))
      } else if (onStack.has(to)) lowest.set(id, Math.min(lowest.get(id)!, order.get(to)!))
    }
    // The block that began the part is the last to come off the stack.
    if (lowest.get(id) === order.get(id)) {
      const part: string[] = []
      for (let at = stack.pop(); ; at = stack.pop()) {
        onStack.delete(at!)
        part.push(at!)
        if (at === id) break
      }
      if (part.length > 1) circles.push(part.toReversed())
    }
  }
  for (const id of ids) if (!order.has(id)) visit(id)
  return circles
}

/** One way round, from the block that comes first: a, b, c, which comes back to a. */
function wayRound(start: string, linesOf: ReadonlyMap<string, readonly string[]>, around: readonly string[]): string[] {
  const inside = new Set(around)
  const walk = (path: string[]): string[] | undefined => {
    for (const to of linesOf.get(path.at(-1)!) ?? []) {
      if (to === start) return path
      if (!inside.has(to) || path.includes(to)) continue
      const found = walk([...path, to])
      if (found) return found
    }
    return undefined
  }
  return walk([start]) ?? [start]
}

/** "a depends on b, b on c, and c back on a." */
function theWay(names: readonly string[]): string {
  if (names.length === 2) return `${names[0]} depends on ${names[1]}, and ${names[1]} back on ${names[0]}`
  const steps = names.map((name, at) => {
    if (at === 0) return `${name} depends on ${names[1]}`
    return at === names.length - 1 ? `and ${name} back on ${names[0]}` : `${name} on ${names[at + 1]}`
  })
  return steps.join(', ')
}

/** Blocks of a program that depend on each other round a circle. Nothing in it can be changed, understood or tested on its own. */
export const dependencyCircle: Rule = {
  id: 'cd-dependency-circle',
  severity: 'warn',
  inside: true,
  question: 'What breaks this circle?',
  why: 'These blocks depend on each other in a circle. A change in one comes back to it, and none of them can be understood or tested without the others.',
  suggestion: 'Break it at one line, usually by putting an interface between two of the blocks, so that one depends on what the other offers and not on the other.',
  evaluate: ({ nodes, edges, isTagged, raise }) => {
    const ofTheProgram = nodes.filter((node) => isTagged(node, 'in-process'))
    const inside = new Set(ofTheProgram.map((node) => node.id))
    const linesOf = new Map<string, string[]>()
    for (const edge of edges) {
      // A line from a block to itself is not a circle, and left in, the way round would end at the first step.
      if (edge.from !== edge.to && inside.has(edge.from) && inside.has(edge.to) && isADependency(edge)) linesOf.set(edge.from, [...(linesOf.get(edge.from) ?? []), edge.to])
    }
    const nameOf = new Map(ofTheProgram.map((node) => [node.id, node.name]))

    return circlesOf(ofTheProgram.map((node) => node.id), linesOf)
      .map((around) => {
        const way = wayRound(around[0]!, linesOf, around)
        const names = way.map((id) => nameOf.get(id) ?? id)
        return raise(
          ofTheProgram.filter((node) => around.includes(node.id)),
          {
            why: `${listed(names)} depend on each other in a circle: ${theWay(names)}. A change in one comes back to it, and none of them can be understood or tested without the others.`,
          },
        )
      })
      .flat()
  },
}
