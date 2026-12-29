import { Position } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import { dragOrthogonalSegment, manualAnchor, orthogonalPath, simplifyWaypoints, snapAnchorOnBlock } from './manualRouting.ts'
import { routeLinks, routesOf } from './routing.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { setEdgeLayout } from '../model/ops.ts'

describe('manualAnchor and snapAnchorOnBlock', () => {
  const box = { x: 100, y: 100, w: 200, h: 80 }

  it('defaults offset to midpoint and clamps inside block corners', () => {
    expect(manualAnchor(box, { side: 'right' })).toEqual({ x: 300, y: 140, side: Position.Right })
    expect(manualAnchor(box, { side: 'top', offset: 0 })).toEqual({ x: 112, y: 100, side: Position.Top })
    expect(manualAnchor(box, { side: 'bottom', offset: 1 })).toEqual({ x: 288, y: 180, side: Position.Bottom })
  })

  it('pins drops near the rim and leaves deep body drops automatic', () => {
    const rim = snapAnchorOnBlock(box, { x: 295, y: 142 })
    expect(rim.pinned).toBe(true)
    expect(rim.anchor).toEqual({ side: 'right', offset: 0.5 })

    const body = snapAnchorOnBlock(box, { x: 200, y: 140 })
    expect(body.pinned).toBe(false)
  })
})

describe('orthogonal segment dragging', () => {
  it('creates a two-bend offset when dragging a straight aligned run and collapses back to null', () => {
    const straight = [
      { x: 100, y: 50 },
      { x: 300, y: 50 },
    ]
    const dragged = dragOrthogonalSegment(straight, 0, { x: 200, y: 120 })
    expect(dragged).toEqual([
      { x: 128, y: 50 },
      { x: 128, y: 120 },
      { x: 272, y: 120 },
      { x: 272, y: 50 },
    ])

    const snappedBack = dragOrthogonalSegment(straight, 0, { x: 200, y: 52 })
    expect(snappedBack).toBeNull()
  })

  it('slides an interior vertical segment horizontally', () => {
    const elbow = [
      { x: 100, y: 50 },
      { x: 200, y: 50 },
      { x: 200, y: 150 },
      { x: 300, y: 150 },
    ]
    const moved = dragOrthogonalSegment(elbow, 1, { x: 240, y: 100 })
    expect(moved).toEqual([
      { x: 240, y: 50 },
      { x: 240, y: 150 },
    ])
  })

  it('removes collinear points and keeps manual facing-away paths orthogonal', () => {
    expect(
      simplifyWaypoints([
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 80 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
    ])

    const detour = orthogonalPath({ x: 100, y: 100, side: Position.Top }, { x: 100, y: 200, side: Position.Bottom })
    expect(detour.length).toBeGreaterThanOrEqual(4)
  })
})

describe('routing with manual edgeLayout', () => {
  it('keeps manual anchor fixed while automatic anchors spread apart', () => {
    const shapes = [
      { id: 'a', x: 0, y: 0, w: 160, h: 80 },
      { id: 'b', x: 300, y: 0, w: 160, h: 80 },
    ]
    const routes = routeLinks(shapes, [
      { id: 'pinned', from: 'a', to: 'b', line: 'smooth', label: '', manual: { from: { side: 'right', offset: 0.5 }, to: { side: 'left', offset: 0.5 } } },
      { id: 'auto', from: 'a', to: 'b', line: 'smooth', label: '' },
    ])
    expect(routes.get('pinned')?.points[0]).toEqual({ x: 160, y: 40 })
    expect(routes.get('pinned')?.points.at(-1)).toEqual({ x: 300, y: 40 })
    expect(routes.get('auto')?.points[0]?.y).not.toBe(40)
  })

  it('routes through manual waypoints in routesOf without being overwritten by routeAround', () => {
    let m = model([node('a', 'service'), node('b', 'service'), node('blocker', 'database')], [edge('a', 'b', {}, 'ab')])
    m.layout = {
      a: { x: 0, y: 0, w: 160, h: 64 },
      blocker: { x: 200, y: 0, w: 160, h: 64 },
      b: { x: 400, y: 0, w: 160, h: 64 },
    }
    m = setEdgeLayout(m, 'ab', {
      waypoints: [
        { x: 280, y: -60 },
      ],
    })
    const route = routesOf(m).get('ab')!
    expect(route.points.some((p) => p.y === -60)).toBe(true)
    expect(route.points[0]!.y).toBe(32)
    expect(route.points.at(-1)!.y).toBe(32)
  })

  it('keeps pinned anchors fixed even when routeAround detours around a blocking node', () => {
    let m = model([node('a', 'service'), node('blocker', 'service'), node('b', 'service')], [edge('a', 'b', {}, 'ab')])
    m.layout = {
      a: { x: 0, y: 0, w: 120, h: 80 },
      blocker: { x: 200, y: 0, w: 120, h: 80 },
      b: { x: 400, y: 0, w: 120, h: 80 },
    }
    m = setEdgeLayout(m, 'ab', { from: { side: 'right', offset: 0.5 } })
    const route = routesOf(m).get('ab')!
    expect(route.points[0]).toEqual({ x: 120, y: 40 })
  })

  it('keeps terminal legs orthogonal when one endpoint of a bent edge moves independently', () => {
    let m = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', {}, 'ab')])
    m.layout = {
      a: { x: 0, y: 80, w: 120, h: 80 },
      b: { x: 400, y: 0, w: 120, h: 80 },
    }
    m = setEdgeLayout(m, 'ab', {
      waypoints: [
        { x: 148, y: 40 },
        { x: 148, y: 140 },
        { x: 372, y: 140 },
        { x: 372, y: 40 },
      ],
    })
    const pts = routesOf(m).get('ab')!.points
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!
      const b = pts[i]!
      expect(a.x === b.x || a.y === b.y).toBe(true)
    }
  })

  it('places labelAt along the rendered cubic Bezier curve for curved edges', () => {
    let m = model([node('a', 'service'), node('b', 'service')], [{ ...edge('a', 'b', {}, 'ab'), line: 'curved', label: 'curved' }])
    m.layout = {
      a: { x: 0, y: 0, w: 120, h: 80 },
      b: { x: 400, y: 200, w: 120, h: 80 },
    }
    m = setEdgeLayout(m, 'ab', { labelAt: 0.25 })
    const label = routesOf(m).get('ab')!.label!
    const centerY = label.y + label.h / 2
    // Straight chord at t=0.25 would be ~104; cubic leaving horizontally from y=68 stays noticeably higher.
    expect(centerY).toBeLessThan(98)
  })
})
