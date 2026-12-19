import { expect, it } from 'vitest'
import { type ContextLayoutEdge, contextLayoutOf, contextLayoutVerticalOf } from './overviewLayout.ts'
import type { ContextParticipant } from './systemOverview.ts'

function participant(id: string, role: ContextParticipant['role']): ContextParticipant {
  return { id, name: id, role, typeLabel: null, indirect: false, unconnected: false, target: null }
}
const people = [participant('a', 'person'), participant('b', 'person'), participant('x', 'client'), participant('y', 'client')]
const joins = [
  { id: 'ay', from: 'a', to: 'y', label: '' },
  { id: 'bx', from: 'b', to: 'x', label: '' },
]

for (const layout of [contextLayoutOf, contextLayoutVerticalOf]) {
  it(layout.name + ' orders neighbours together', () => {
    const ids = layout(people, joins, 320).nodes.map((node) => node.id)
    expect(ids.indexOf('a') < ids.indexOf('b')).toBe(ids.indexOf('y') < ids.indexOf('x'))
  })
  it(layout.name + ' bends opposite directions apart', () => {
    const { edges } = layout([people[0]!, people[3]!], [joins[0]!, { id: 'ya', from: 'y', to: 'a', label: '' }], 320)
    const [a, b] = edges.map((edge) => {
      const [start, end] = edge.points
      const control = edge.control!
      return { x: (start!.x + 2 * control.x + end!.x) / 4, y: (start!.y + 2 * control.y + end!.y) / 4 }
    })
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(32)
  })
  it(layout.name + ' gives every detour a stretch the reader can tap', () => {
    // The repro from the review of the first drawing: several pairs bend round one drawing at
    // once, and two of them took the same line through the channel, hiding one under the other.
    const cast = [participant('a', 'person'), participant('b', 'client'), participant('c', 'client'), participant('d', 'external'), participant('e', 'external')]
    const ways = [
      { id: 'ab', from: 'a', to: 'b', label: '' },
      { id: 'ac', from: 'a', to: 'c', label: '' },
      { id: 'ad', from: 'a', to: 'd', label: '' },
      { id: 'da', from: 'd', to: 'a', label: '' },
      { id: 'ae', from: 'a', to: 'e', label: '' },
      { id: 'ea', from: 'e', to: 'a', label: '' },
      { id: 'bd', from: 'b', to: 'd', label: '' },
      { id: 'db', from: 'd', to: 'b', label: '' },
    ]
    const { edges } = layout(cast, ways, 320)
    for (const edge of edges) {
      const free = reachable(edge, edges.filter((other) => other !== edge))
      expect(free, `${edge.id} keeps only ${free} points of its own`).toBeGreaterThanOrEqual(10)
    }
  })
  it(layout.name + ' keeps every detour tappable when one column bends four ways', () => {
    // The repro from the re-review: a system joined to five outside systems, four of which join
    // each other besides — four detours round one column, the fourth of which wrapped onto the
    // first line of the channel and hid B to D under D to A altogether.
    const cast = [participant('s', 'system'), participant('a', 'external'), participant('b', 'external'), participant('c', 'external'), participant('d', 'external'), participant('e', 'external')]
    const ways = [
      { id: 'sa', from: 's', to: 'a', label: '' },
      { id: 'sb', from: 's', to: 'b', label: '' },
      { id: 'sc', from: 's', to: 'c', label: '' },
      { id: 'sd', from: 's', to: 'd', label: '' },
      { id: 'se', from: 's', to: 'e', label: '' },
      { id: 'bd', from: 'b', to: 'd', label: '' },
      { id: 'db', from: 'd', to: 'b', label: '' },
      { id: 'eb', from: 'e', to: 'b', label: '' },
      { id: 'da', from: 'd', to: 'a', label: '' },
    ]
    const { edges } = layout(cast, ways, 320)
    for (const edge of edges) {
      const free = reachable(edge, edges.filter((other) => other !== edge))
      expect(free, `${edge.id} keeps only ${free} points of its own`).toBeGreaterThanOrEqual(10)
    }
  })
  it(layout.name + ' draws nothing outside its own bounds', () => {
    // The same repro stood as people, the leftmost column: the detour that fell through to the
    // channel below stepped into the gap left of the drawing, past the sheet's first pixel.
    const cast = [participant('s', 'system'), participant('a', 'person'), participant('b', 'person'), participant('c', 'person'), participant('d', 'person'), participant('e', 'person')]
    const ways = [
      { id: 'sa', from: 's', to: 'a', label: '' },
      { id: 'sb', from: 's', to: 'b', label: '' },
      { id: 'sc', from: 's', to: 'c', label: '' },
      { id: 'sd', from: 's', to: 'd', label: '' },
      { id: 'se', from: 's', to: 'e', label: '' },
      { id: 'bd', from: 'b', to: 'd', label: '' },
      { id: 'db', from: 'd', to: 'b', label: '' },
      { id: 'eb', from: 'e', to: 'b', label: '' },
      { id: 'da', from: 'd', to: 'a', label: '' },
    ]
    const { edges, width, height } = layout(cast, ways, 320)
    const within = (point: { x: number; y: number }) => point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height
    for (const edge of edges) {
      const routed = [...edge.points, ...edge.control ? [edge.control] : []]
      for (const point of routed) expect(within(point), `${edge.id} draws at ${point.x},${point.y}, past the sheet of ${width} by ${height}`).toBe(true)
    }
  })
}

/** Walks a join's drawn line — its curve when it bends, its stretches when it detours — and counts
    the points that stand clear of every other join's line by the half-width of a hit, eight pixels
    of the hit's sixteen, so a tap meant for this join can land on it and not on its neighbour. */
function reachable(edge: ContextLayoutEdge, others: ContextLayoutEdge[]): number {
  const steps: { x: number; y: number }[] = []
  if (edge.control) {
    const [a, b] = edge.points
    for (let at = 0; at <= 64; at++) {
      const t = at / 64
      steps.push({ x: (1 - t) ** 2 * a!.x + 2 * (1 - t) * t * edge.control.x + t * t * b!.x, y: (1 - t) ** 2 * a!.y + 2 * (1 - t) * t * edge.control.y + t * t * b!.y })
    }
  } else {
    for (let at = 1; at < edge.points.length; at++) {
      const [first, last] = [edge.points[at - 1]!, edge.points[at]!]
      const span = Math.hypot(last.x - first.x, last.y - first.y)
      for (let along = 0; along <= span; along += 3) {
        const part = span === 0 ? 0 : along / span
        steps.push({ x: first.x + (last.x - first.x) * part, y: first.y + (last.y - first.y) * part })
      }
    }
  }
  const covered = (point: Point) =>
    others.some((other) => {
      const lines: [Point, Point][] = other.control
        ? [[other.points[0]!, other.control], [other.control, other.points[1]!]]
        : pairsOf(other.points)
      return lines.some(([first, last]) => {
        const across = last.x - first.x
        const down = last.y - first.y
        const span2 = across * across + down * down
        const at = span2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - first.x) * across + (point.y - first.y) * down) / span2))
        return Math.hypot(point.x - (first.x + at * across), point.y - (first.y + at * down)) <= 8
      })
    })
  return steps.filter((point) => !covered(point)).length
}

type Point = { x: number; y: number }

function pairsOf(points: ContextLayoutEdge['points']): [Point, Point][] {
  const pairs: [Point, Point][] = []
  for (let at = 1; at < points.length; at++) pairs.push([points[at - 1]!, points[at]!])
  return pairs
}
