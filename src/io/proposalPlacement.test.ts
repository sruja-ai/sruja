import { describe, expect, it } from 'vitest'
import { rectOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import { overlapsOf } from '../model/overlaps.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { placeAdditions } from './proposalPlacement.ts'

/*
 * A proposal that adds a block gives it no position, and validation on its own would stand it in a
 * column at the right of the drawing. Here it goes where the new path runs instead: between the two
 * blocks the connections added with it join, on clear ground, and inside its group when it has one.
 */

/** Reporting's read of the database, drawn with its services: Payments and Reporting on one row, the database under Reporting. */
const drawn: Model = {
  ...model(
    [node('svc-payments', 'service'), node('svc-reporting', 'service'), node('db-payments', 'database')],
    [edge('svc-reporting', 'db-payments', { interaction: 'reads' }, 'e-reporting-reads')],
  ),
  layout: {
    'svc-payments': { x: 0, y: 0, w: 200, h: 64 },
    'svc-reporting': { x: 400, y: 0, w: 200, h: 64 },
    'db-payments': { x: 400, y: 400, w: 200, h: 64 },
  },
}

/** The reroute: the read goes, and a queue with no position joins Payments to Reporting. */
function rerouted(base: typeof drawn, queue: Partial<ModelNode> = {}) {
  return {
    ...base,
    nodes: [...base.nodes, { ...node('q', 'queue'), name: 'Payment events', ...queue }],
    edges: [
      edge('svc-payments', 'q', { interaction: 'sends', retries: 2 }, 'e-publish'),
      edge('q', 'svc-reporting', { interaction: 'takes' }, 'e-consume'),
    ],
  }
}

/** Whether a block's whole rectangle lies within a group's. */
function insideFrame(block: Rect, frame: Rect): boolean {
  return block.x >= frame.x && block.y >= frame.y && block.x + block.w <= frame.x + frame.w && block.y + block.h <= frame.y + frame.h
}

/** The drawing with a group away from the origin holding `rows` blocks, one under the other from its first row. */
function grouped(rows: number, height: number) {
  const inner = Array.from({ length: rows }, (_, at) => ({ ...node(`svc-${at}`, 'service'), parent: 'g' }))
  return {
    ...drawn,
    nodes: [...drawn.nodes, { ...node('g', 'group'), name: 'Platform' }, ...inner],
    layout: {
      ...drawn.layout,
      g: { x: 600, y: 300, w: 480, h: height },
      ...Object.fromEntries(inner.map((one, at) => [one.id, { x: 40, y: 48 + at * 112, w: 200, h: 64 }])),
    },
  }
}

describe('where a proposal places the blocks it adds', () => {
  it('an added block with no position lands between the two blocks the new path joins, on clear ground', () => {
    const placed = placeAdditions(drawn, rerouted(drawn))
    const at = placed.layout['q']!
    // Centred between Payments (0–200) and Reporting (400–600), on the path through the queue; the read that went is the way to the database below.
    expect(at.x).toBeGreaterThan(0)
    expect(at.x).toBeLessThan(400)
    expect(at.y).toBeLessThan(400)
    expect(overlapsOf(placed)).toEqual([])
  })

  it('a connection retargeted to the added block counts as the new path too, so the block lands between its two ends', () => {
    // The same reroute written as an update: Reporting's read now ends at the queue, and only the queue → database connection is added.
    const base: Model = {
      ...model([node('svc-reporting', 'service'), node('db-payments', 'database')], [edge('svc-reporting', 'db-payments', { interaction: 'reads' }, 'e-reporting-reads')]),
      layout: { 'svc-reporting': { x: 0, y: 0, w: 200, h: 64 }, 'db-payments': { x: 400, y: 0, w: 200, h: 64 } },
    }
    const next: Model = {
      ...base,
      nodes: [...base.nodes, node('q', 'queue')],
      edges: [{ ...base.edges[0]!, to: 'q' }, edge('q', 'db-payments', { interaction: 'sends' }, 'e-to-db')],
    }
    const placed = placeAdditions(base, next)
    // Centred between Reporting (0–200) and the database (400–600). With only the added connection to go by, the queue lands under the database, at its x.
    expect(placed.layout.q!.x).toBeGreaterThan(0)
    expect(placed.layout.q!.x).toBeLessThan(400)
    expect(placed.layout['db-payments']).toEqual(base.layout['db-payments'])
    expect(overlapsOf(placed)).toEqual([])
  })

  it('an added block inside a group away from the origin lands inside it, in parent-relative coordinates', () => {
    const base = grouped(1, 320)
    const placed = placeAdditions(base, rerouted(base, { parent: 'g' }))
    const at = placed.layout['q']!
    const absolute = { x: at.x + 600, y: at.y + 300 }
    expect(insideFrame({ ...absolute, w: at.w, h: at.h }, rectOf(placed, 'g'))).toBe(true)
    // Under the one occupied row, not on it.
    expect(at.y).toBeGreaterThan(112)
    expect(overlapsOf(placed)).toEqual([])
  })

  it('a group with no room refuses the placement instead of putting the block outside', () => {
    // Two rows fill the group edge to edge: 48 above, a block, 48 between, a block, 24 of air under it.
    const base = grouped(2, 248)
    expect(() => placeAdditions(base, rerouted(base, { parent: 'g' }))).toThrow('The group "Platform" has no room for "Payment events".')
  })

  it('an added block that already has a clear position is not moved', () => {
    const spot = { x: 600, y: 400, w: 200, h: 64 }
    const settled = { ...rerouted(drawn), layout: { ...drawn.layout, q: spot } }
    const placed = placeAdditions(drawn, settled)
    expect(placed.layout.q).toEqual(spot)
    expect(placed).toBe(settled)
  })

  it('an added block set down on an occupied place is moved to clear ground', () => {
    const crowded = { ...rerouted(drawn), layout: { ...drawn.layout, q: { x: 400, y: 0, w: 200, h: 64 } } }
    const placed = placeAdditions(drawn, crowded)
    expect(placed.layout.q).not.toEqual(crowded.layout.q)
    expect(placed.layout['svc-reporting']).toEqual(drawn.layout['svc-reporting'])
    expect(overlapsOf(placed)).toEqual([])
  })

  it('an added block that nothing joins goes below the base drawing, which is left as it was', () => {
    const lone = { ...drawn, nodes: [...drawn.nodes, node('q', 'queue')] }
    const placed = placeAdditions(drawn, lone)
    // Under the database, the lowest block, with the usual room.
    expect(placed.layout.q).toEqual({ x: 0, y: 512, w: 200, h: 64 })
    expect(overlapsOf(placed)).toEqual([])
    expect(lone.layout.q).toBeUndefined()
    expect(drawn.layout.q).toBeUndefined()
  })

  it('of two additions joined to each other, the one joined to the drawing is placed first and the other takes its place from it', () => {
    // The consumer comes first in the file, but the queue is the one the drawing already knows where to put.
    const chained = {
      ...drawn,
      nodes: [...drawn.nodes, { ...node('svc-analytics', 'service'), name: 'Analytics' }, { ...node('q-events', 'queue'), name: 'Payment events' }],
      edges: [edge('svc-payments', 'q-events', { interaction: 'sends' }, 'e-publish'), edge('q-events', 'svc-analytics', { interaction: 'takes' }, 'e-take')],
    }
    const placed = placeAdditions(drawn, chained)
    expect(placed.layout['q-events']).toEqual({ x: 0, y: 112, w: 200, h: 64 })
    expect(placed.layout['svc-analytics']).toEqual({ x: 0, y: 224, w: 200, h: 64 })
    expect(overlapsOf(placed)).toEqual([])
  })

  it('a group added together with a block inside it is placed first, and the block lands inside it', () => {
    const withGroup = {
      ...drawn,
      nodes: [...drawn.nodes, { ...node('q', 'queue'), name: 'Payment events', parent: 'grp1' }, { ...node('grp1', 'group'), name: 'Edge' }],
      edges: [...drawn.edges, edge('svc-payments', 'q', { interaction: 'sends' }, 'e-publish')],
    }
    const placed = placeAdditions(drawn, withGroup)
    const group = rectOf(placed, 'grp1')
    const at = placed.layout.q!
    // Below the base drawing, with the queue on its first row in the group's own coordinates.
    expect(group).toEqual({ x: 0, y: 512, w: 480, h: 320 })
    expect(at).toEqual({ x: 140, y: 48, w: 200, h: 64 })
    expect(insideFrame(rectOf(placed, 'q'), group)).toBe(true)
    expect(overlapsOf(placed)).toEqual([])
  })
})
