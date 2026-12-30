import { describe, expect, it } from 'vitest'
import { computeSnapGuides } from './snapGuides.ts'
import { closestTOnPolyline, pointAlongPolyline } from './edgeCurves.ts'
import { reverseEdgeLayout } from '../model/edgeLayout.ts'
import { fitGroupToContents } from '../model/fitGroup.ts'
import { absoluteOf } from '../model/groups.ts'
import { model, node } from '../testing/fixtures.ts'

describe('computeSnapGuides', () => {
  it('snaps dragged block to sibling left edge and vertical centre within threshold', () => {
    const m = model([node('a', 'service'), node('b', 'service')], [])
    m.layout = {
      a: { x: 100, y: 100, w: 160, h: 64 },
      b: { x: 103, y: 240, w: 160, h: 64 },
    }
    const result = computeSnapGuides(m, ['b'], [{ x: 103, y: 240, w: 160, h: 64 }], 6)
    expect(result.dx).toBe(-3)
    expect(result.dy).toBe(0)
    expect(result.guides).toEqual([{ axis: 'x', at: 100, from: 100, to: 304 }])
  })

  it('returns no snap when outside threshold', () => {
    const m = model([node('a', 'service'), node('b', 'service')], [])
    m.layout = {
      a: { x: 100, y: 100, w: 160, h: 64 },
      b: { x: 120, y: 240, w: 160, h: 64 },
    }
    expect(computeSnapGuides(m, ['b'], [{ x: 120, y: 240, w: 160, h: 64 }], 6)).toEqual({ dx: 0, dy: 0, guides: [] })
  })

  it('computes snap guides quickly across 3,000 flat blocks', () => {
    const nodes = Array.from({ length: 3000 }, (_, i) => node(`n${i}`, 'service'))
    const m = model(nodes, [])
    m.layout = Object.fromEntries(nodes.map((n, i) => [n.id, { x: (i % 50) * 200, y: Math.floor(i / 50) * 100, w: 140, h: 60 }]))
    const t0 = performance.now()
    const result = computeSnapGuides(m, ['n0'], [{ x: 2, y: 0, w: 140, h: 60 }], 6)
    const elapsed = performance.now() - t0
    expect(result.dx).toBe(-2)
    expect(elapsed).toBeLessThan(80)
  })
})

describe('labelAt polyline math and reversal', () => {
  it('maps normalized arc-length fraction back and forth along a polyline', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]
    expect(pointAlongPolyline(pts, 0.25)).toEqual({ x: 50, y: 0 })
    expect(pointAlongPolyline(pts, 0.75)).toEqual({ x: 100, y: 50 })
    expect(closestTOnPolyline(pts, { x: 50, y: 8 })).toBe(0.25)
    expect(closestTOnPolyline(pts, { x: 108, y: 50 })).toBe(0.75)
    expect(reverseEdgeLayout({ labelAt: 0.25 })).toEqual({ labelAt: 0.75 })
  })
})

describe('fitGroupToContents', () => {
  it('shrinks an oversized group around its children while preserving child world positions', () => {
    const m = model([node('g', 'group'), { ...node('a', 'service'), parent: 'g' }], [])
    m.layout = {
      g: { x: 0, y: 0, w: 800, h: 600 },
      a: { x: 200, y: 200, w: 160, h: 64 },
    }
    const beforeAbs = absoluteOf(m, 'a')
    const fitted = fitGroupToContents(m, 'g')
    expect(absoluteOf(fitted, 'a')).toEqual(beforeAbs)
    expect(fitted.layout.g!.w).toBeLessThan(300)
    expect(fitted.layout.g!.h).toBeLessThan(200)
  })
})
