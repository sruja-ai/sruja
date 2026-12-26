import { expect, it } from 'vitest'
import { type ContextLayoutEdge, contextLayoutOf, contextLayoutVerticalOf, fitOf } from './overviewLayout.ts'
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
  it(layout.name + ' keeps the routed joins of the flagship drawings inside their bounds', () => {
    // The shape of the examples the live review found clipping: a chain of pairs, one drawn alone,
    // and two joins of one pair whose curve bulges past the row it bends in.
    const cast = [participant('shopper', 'person'), participant('hermit', 'person'), participant('store', 'client'), participant('platform', 'system'), participant('network', 'external'), participant('issuer', 'external')]
    const ways = [
      { id: 'e1', from: 'shopper', to: 'store', label: '' },
      { id: 'e2', from: 'store', to: 'shopper', label: '' },
      { id: 'e3', from: 'store', to: 'platform', label: '' },
      { id: 'e4', from: 'platform', to: 'network', label: '' },
      { id: 'e5', from: 'platform', to: 'issuer', label: '' },
      { id: 'e6', from: 'network', to: 'issuer', label: '' },
      { id: 'e7', from: 'issuer', to: 'network', label: '' },
    ]
    for (const width of [1440, 766, 390, 360]) {
      const { edges, width: drawn, height } = layout(cast, ways, width)
      const within = (point: { x: number; y: number }) => point.x >= 0 && point.x <= drawn && point.y >= 0 && point.y <= height
      for (const edge of edges) {
        const routed = [...edge.points, ...edge.control ? [edge.control] : []]
        for (const point of routed) expect(within(point), `${edge.id} draws at ${point.x},${point.y}, past the sheet of ${drawn} by ${height} at width ${width}`).toBe(true)
      }
    }
  })
}

it('fitOf never scales a drawing up, and answers nothing without a room to fit in', () => {
  expect(fitOf({ width: 800, height: 500 }, { width: 1600, height: 500 })).toBe(0.5)
  expect(fitOf({ width: 766, height: 900 }, { width: 790, height: 900 })).toBeCloseTo(766 / 790)
  expect(fitOf({ width: 766, height: 540 }, { width: 790, height: 900 })).toBe(0.6)
  expect(fitOf({ width: 800, height: 500 }, { width: 400, height: 200 })).toBe(1)
  expect(fitOf({ width: 0, height: 500 }, { width: 1600, height: 500 })).toBe(1)
  expect(fitOf({ width: 800, height: 0 }, { width: 1600, height: 500 })).toBe(1)
})

it('uses bidirectional ordering sweeps to untangle upstream columns', () => {
  // Column 0 starts in [a, b], column 1 in [x, y], column 2 in [p, q].
  // A forward-only pass leaves column 0 as [a, b] and flips column 1/2 to follow it,
  // or with anchored targets on the right side fails to pull column 0 into alignment.
  // Here a connects to q via x, b connects to p via y, and p/q also connect to right-side anchors.
  const cast: ContextParticipant[] = [
    participant('a', 'person'),
    participant('b', 'person'),
    participant('x', 'client'),
    participant('y', 'client'),
    participant('p', 'external'),
    participant('q', 'external'),
  ]
  const ways = [
    { id: 'ax', from: 'a', to: 'x', label: '' },
    { id: 'by', from: 'b', to: 'y', label: '' },
    { id: 'xq', from: 'x', to: 'q', label: '' },
    { id: 'yp', from: 'y', to: 'p', label: '' },
  ]
  const h = contextLayoutOf(cast, ways)
  const yOf = (id: string) => h.nodes.find((node) => node.id === id)!.y
  expect(yOf('a') < yOf('b')).toBe(yOf('x') < yOf('y'))
  expect(yOf('x') < yOf('y')).toBe(yOf('q') < yOf('p'))
  expect(h).toEqual(contextLayoutOf(cast, ways))
})

it('reuses gutter lanes for disjoint skips and avoids wrapping collisions on overlapping skips', () => {
  const cast: ContextParticipant[] = [
    participant('p0', 'person'),
    participant('p1', 'person'),
    participant('c0', 'client'),
    participant('c1', 'client'),
    participant('s0', 'system'),
    participant('e0', 'external'),
    participant('e1', 'external'),
    { ...participant('i0', 'external'), indirect: true },
  ]
  // Two horizontally disjoint skips: p0->s0 (cols 0..2) and s0->i0 (cols 2..4).
  const disjoint = [
    { id: 'leftSkip', from: 'p0', to: 's0', label: '' },
    { id: 'rightSkip', from: 's0', to: 'i0', label: '' },
    { id: 'blk1', from: 'c0', to: 's0', label: '' },
    { id: 'blk2', from: 'e0', to: 'i0', label: '' },
  ]
  const hDisjoint = contextLayoutOf(cast, disjoint)
  const leftEdge = hDisjoint.edges.find((edge) => edge.id === 'leftSkip')!
  const rightEdge = hDisjoint.edges.find((edge) => edge.id === 'rightSkip')!
  expect(leftEdge.points.length).toBe(6)
  expect(rightEdge.points.length).toBe(6)
  // Both disjoint skips share the same bottom gutter lane y coordinate.
  expect(leftEdge.points[2]!.y).toBe(rightEdge.points[2]!.y)
  expectNoUnrelatedIntersections(hDisjoint)

  // Seven overlapping skips leaving the same column must never wrap onto one track.
  const manyCast: ContextParticipant[] = [
    participant('u0', 'person'),
    participant('u1', 'person'),
    participant('u2', 'person'),
    participant('u3', 'person'),
    participant('u4', 'person'),
    participant('u5', 'person'),
    participant('u6', 'person'),
    participant('mid', 'client'),
    participant('s', 'system'),
    participant('ext', 'external'),
  ]
  const manyWays = [
    ...['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map((id) => ({ id: `${id}-s`, from: id, to: 's', label: '' })),
    { id: 'mid-ext', from: 'mid', to: 'ext', label: '' },
  ]
  const hMany = contextLayoutOf(manyCast, manyWays)
  expectBounds(hMany, 'many-skips-H')
  expectNoUnrelatedIntersections(hMany)
  const detoured = hMany.edges.filter((edge) => edge.points.length === 6)
  for (const edge of detoured) {
    const free = reachable(edge, hMany.edges.filter((other) => other !== edge))
    expect(free, `${edge.id} keeps only ${free} clear points`).toBeGreaterThanOrEqual(10)
  }
})

it('catches same-row skips in vertical layout and routes them around intermediate boxes', () => {
  const cast: ContextParticipant[] = [
    participant('phone', 'client'),
    participant('linked', 'client'),
    participant('phone2', 'client'),
    participant('sys', 'system'),
  ]
  const ways = [
    { id: 'p-p2', from: 'phone', to: 'phone2', label: '' },
    { id: 'p2-p', from: 'phone2', to: 'phone', label: '' },
    { id: 'p-s', from: 'phone', to: 'sys', label: '' },
    { id: 'p2-s', from: 'phone2', to: 'sys', label: '' },
  ]
  const v = contextLayoutVerticalOf(cast, ways, 766)
  expectBounds(v, 'same-row-skip-V766')
  expectNoUnrelatedIntersections(v)
  const skip1 = v.edges.find((edge) => edge.id === 'p-p2')!
  const skip2 = v.edges.find((edge) => edge.id === 'p2-p')!
  expect(skip1.points.length).toBeGreaterThan(2)
  expect(skip2.points.length).toBeGreaterThan(2)
  expect(skip1.points[1]!.y).not.toBe(skip2.points[1]!.y)
})

it('reuses disjoint same-column and vertical gutter lanes', () => {
  const cast: ContextParticipant[] = [
    participant('n0', 'external'),
    participant('n1', 'external'),
    participant('n2', 'external'),
    participant('n3', 'external'),
    participant('n4', 'external'),
    participant('n5', 'external'),
  ]
  const ways = [
    { id: 'topSkip', from: 'n0', to: 'n2', label: '' },
    { id: 'botSkip', from: 'n3', to: 'n5', label: '' },
  ]
  const h = contextLayoutOf(cast, ways)
  const topH = h.edges.find((edge) => edge.id === 'topSkip')!
  const botH = h.edges.find((edge) => edge.id === 'botSkip')!
  expect(topH.points[2]!.x).toBe(botH.points[2]!.x)
  expectNoUnrelatedIntersections(h)

  const v = contextLayoutVerticalOf(cast, ways, 320)
  const topV = v.edges.find((edge) => edge.id === 'topSkip')!
  const botV = v.edges.find((edge) => edge.id === 'botSkip')!
  expect(topV.points[2]!.x).toBe(botV.points[2]!.x)
  expectNoUnrelatedIntersections(v)
})

it('handles dense reciprocal and skip fixtures cleanly across horizontal and vertical widths', () => {
  const cast: ContextParticipant[] = [
    participant('u1', 'person'),
    participant('u2', 'person'),
    participant('u3', 'person'),
    participant('c1', 'client'),
    participant('c2', 'client'),
    participant('c3', 'client'),
    participant('s', 'system'),
    participant('e1', 'external'),
    participant('e2', 'external'),
    participant('e3', 'external'),
    participant('e4', 'external'),
    { ...participant('i1', 'external'), indirect: true },
    { ...participant('i2', 'external'), indirect: true },
  ]
  const ways = [
    ['u1', 'c1'], ['c1', 'u1'], ['u2', 'c2'], ['c2', 'u2'], ['u3', 'c3'], ['c3', 'u3'],
    ['u1', 's'], ['s', 'u1'], ['u2', 'e1'], ['e1', 'u2'], ['u3', 'i1'], ['i1', 'u3'],
    ['c1', 'e2'], ['e2', 'c1'], ['c2', 'i2'], ['i2', 'c2'],
    ['c1', 'c3'], ['c3', 'c1'],
    ['e1', 'e3'], ['e3', 'e1'], ['e1', 'e4'], ['e4', 'e1'], ['e2', 'e4'], ['e4', 'e2'],
    ['s', 'e1'], ['s', 'e2'], ['s', 'e3'], ['s', 'e4'], ['e3', 'i1'], ['e4', 'i2'],
  ].map(([from, to], index) => ({ id: `d${index}`, from: from!, to: to!, label: '' }))

  const h = contextLayoutOf(cast, ways)
  expectBounds(h, 'dense-H')
  expectNoUnrelatedIntersections(h)
  for (const edge of h.edges) {
    const free = reachable(edge, h.edges.filter((other) => other !== edge))
    expect(free, `dense-H ${edge.id} keeps only ${free} clear points`).toBeGreaterThanOrEqual(10)
  }

  for (const width of [320, 478, 766, 1440]) {
    const v = contextLayoutVerticalOf(cast, ways, width)
    expectBounds(v, `dense-V${width}`)
    expectNoUnrelatedIntersections(v)
    for (const edge of v.edges) {
      const free = reachable(edge, v.edges.filter((other) => other !== edge))
      expect(free, `dense-V${width} ${edge.id} keeps only ${free} clear points`).toBeGreaterThanOrEqual(10)
    }
  }
})

it('routes the messaging derived context including 9 phone-system joins with zero node intersections', () => {
  const cast: ContextParticipant[] = [
    participant('person', 'person'),
    participant('person2', 'person'),
    participant('phone', 'client'),
    participant('phone2', 'client'),
    participant('linked', 'client'),
    participant('sys', 'system'),
    participant('apns', 'external'),
    participant('fcm', 'external'),
    participant('sms', 'external'),
    { ...participant('phoneCloud', 'external'), indirect: true },
  ]
  const ways = [
    ['person', 'phone'],
    ['person', 'linked'],
    ['person2', 'phone2'],
    ['phone', 'sys'],
    ['sys', 'phone'],
    ['phone2', 'sys'],
    ['sys', 'phone2'],
    ['linked', 'sys'],
    ['sys', 'linked'],
    ['phone', 'phone2'],
    ['phone2', 'phone'],
    ['phone', 'sys'],
    ['sys', 'phone'],
    ['sys', 'apns'],
    ['sys', 'fcm'],
    ['phone', 'sys'],
    ['sys', 'sms'],
    ['phone', 'sys'],
    ['phone', 'sys'],
    ['phone', 'sys'],
    ['phone', 'sys'],
    ['phone', 'phoneCloud'],
  ].map(([from, to], index) => ({ id: `m${index}`, from: from!, to: to!, label: '' }))

  const checkNineJoins = (layout: ReturnType<typeof contextLayoutOf>, label: string) => {
    const pair = layout.edges.filter(
      (edge) => (edge.from === 'phone' && edge.to === 'sys') || (edge.from === 'sys' && edge.to === 'phone'),
    )
    expect(pair, `${label} phone-sys join count`).toHaveLength(9)
    const midpoints = pair.map((edge) => {
      if (edge.points.length === 6) {
        const a = edge.points[2]!
        const b = edge.points[3]!
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      }
      const [start, end] = edge.points
      const control = edge.control ?? { x: (start!.x + end!.x) / 2, y: (start!.y + end!.y) / 2 }
      return { x: (start!.x + 2 * control.x + end!.x) / 4, y: (start!.y + 2 * control.y + end!.y) / 4 }
    })
    for (let i = 0; i < midpoints.length; i++) {
      for (let j = i + 1; j < midpoints.length; j++) {
        const a = pair[i]!
        const b = pair[j]!
        // Compare curve midpoints or gutter lane X coordinates when both are detours.
        const dist = a.points.length === 6 && b.points.length === 6
          ? Math.abs(midpoints[i]!.x - midpoints[j]!.x)
          : Math.hypot(midpoints[i]!.x - midpoints[j]!.x, midpoints[i]!.y - midpoints[j]!.y)
        expect(dist, `${label} pair ${i}-${j}`).toBeGreaterThanOrEqual(31.9)
      }
    }
  }

  const h = contextLayoutOf(cast, ways)
  expectBounds(h, 'messaging-H')
  expectNoUnrelatedIntersections(h)
  checkNineJoins(h, 'messaging-H')

  for (const width of [320, 360, 390, 477, 478, 755, 756, 766, 1024, 1440]) {
    const v = contextLayoutVerticalOf(cast, ways, width)
    expectBounds(v, `messaging-V${width}`)
    expectNoUnrelatedIntersections(v)
    checkNineJoins(v, `messaging-V${width}`)
  }
})

it('caches deterministically by topology and width bucket without mutating shared state or overflowing bounds', () => {
  const cast: ContextParticipant[] = [
    participant('u1', 'person'),
    participant('c1', 'client'),
    participant('c2', 'client'),
    participant('c3', 'client'),
    participant('s', 'system'),
  ]
  const ways = [
    { id: 'e1', from: 'u1', to: 'c1', label: '' },
    { id: 'e2', from: 'c1', to: 'c3', label: '' },
    { id: 'e3', from: 'c3', to: 'c1', label: '' },
    { id: 'e4', from: 'c2', to: 's', label: '' },
  ]

  // Widths inside the same wrap bucket produce identical layouts and exact bounds.
  const b1a = contextLayoutVerticalOf(cast, ways, 320)
  const b1b = contextLayoutVerticalOf(cast, ways, 477.99)
  const b1Zero = contextLayoutVerticalOf(cast, ways, 0)
  const b1Neg = contextLayoutVerticalOf(cast, ways, -200)
  const b1NaN = contextLayoutVerticalOf(cast, ways, Number.NaN)
  expect(b1b).toEqual(b1a)
  expect(b1Zero).toEqual(b1a)
  expect(b1Neg).toEqual(b1a)
  expect(b1NaN).toEqual(b1a)

  const b2a = contextLayoutVerticalOf(cast, ways, 478)
  const b2b = contextLayoutVerticalOf(cast, ways, 755.99)
  expect(b2b).toEqual(b2a)
  expect(b2a).not.toEqual(b1a)

  const b3a = contextLayoutVerticalOf(cast, ways, 756)
  const b3Inf = contextLayoutVerticalOf(cast, ways, Number.POSITIVE_INFINITY)
  expect(b3Inf).toEqual(b3a)
  expect(b3a).not.toEqual(b2a)

  for (const layout of [b1a, b2a, b3a]) {
    expectBounds(layout, 'bucket')
    expectNoUnrelatedIntersections(layout)
  }

  // Mutating a returned layout never poisons the cache.
  const before = contextLayoutOf(cast, ways)
  const copy = contextLayoutOf(cast, ways)
  copy.nodes[0]!.x = 99999
  copy.edges[0]!.points[0]!.y = -99999
  expect(contextLayoutOf(cast, ways)).toEqual(before)

  // Exceeding cache capacity (64) keeps results exact and deterministic.
  for (let i = 0; i < 80; i++) {
    const dynCast = [participant(`p${i}`, 'person'), participant(`s${i}`, 'system')]
    const dynWays = [{ id: `r${i}`, from: `p${i}`, to: `s${i}`, label: '' }]
    const layout = contextLayoutVerticalOf(dynCast, dynWays, 360)
    expectBounds(layout, `evict-${i}`)
  }
  expect(contextLayoutVerticalOf(cast, ways, 756)).toEqual(b3a)
})

function expectBounds(layout: ReturnType<typeof contextLayoutOf>, label: string): void {
  expect(layout.width, `${label} width`).toBeGreaterThan(0)
  expect(layout.height, `${label} height`).toBeGreaterThan(0)
  for (const node of layout.nodes) {
    expect(node.x >= 0 && node.y >= 0 && node.x + node.w <= layout.width && node.y + node.h <= layout.height, `${label} node ${node.id} out of bounds`).toBe(true)
  }
  for (const edge of layout.edges) {
    for (const point of [...edge.points, ...(edge.control ? [edge.control] : [])]) {
      expect(
        point.x >= 0 && point.x <= layout.width && point.y >= 0 && point.y <= layout.height,
        `${label} edge ${edge.id} draws at ${point.x},${point.y} outside ${layout.width}x${layout.height}`,
      ).toBe(true)
    }
  }
}

function exactSegmentHitsBox(box: { x: number; y: number; w: number; h: number }, first: Point, last: Point): boolean {
  const dx = last.x - first.x
  const dy = last.y - first.y
  const checks: [number, number][] = [
    [-dx, first.x - box.x],
    [dx, box.x + box.w - first.x],
    [-dy, first.y - box.y],
    [dy, box.y + box.h - first.y],
  ]
  let t0 = 0
  let t1 = 1
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q <= 0) return false
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r >= t1) return false
      if (r > t0) t0 = r
    } else {
      if (r <= t0) return false
      if (r < t1) t1 = r
    }
  }
  return t0 < t1
}

function expectNoUnrelatedIntersections(layout: ReturnType<typeof contextLayoutOf>): void {
  for (const edge of layout.edges) {
    const others = layout.nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
    if (edge.control) {
      const [a, b] = edge.points
      for (const box of others) {
        let prev = a!
        for (let step = 1; step <= 128; step++) {
          const t = step / 128
          const next = {
            x: (1 - t) ** 2 * a!.x + 2 * (1 - t) * t * edge.control.x + t * t * b!.x,
            y: (1 - t) ** 2 * a!.y + 2 * (1 - t) * t * edge.control.y + t * t * b!.y,
          }
          expect(exactSegmentHitsBox(box, prev, next), `curve ${edge.id} (${edge.from}->${edge.to}) hits ${box.id}`).toBe(false)
          prev = next
        }
      }
      continue
    }
    for (const [first, last] of pairsOf(edge.points)) {
      for (const box of others) {
        expect(exactSegmentHitsBox(box, first, last), `segment ${edge.id} (${edge.from}->${edge.to}) hits ${box.id}`).toBe(false)
      }
    }
  }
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
