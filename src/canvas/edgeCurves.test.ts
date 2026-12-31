import { describe, expect, it } from 'vitest'
import { Position } from '@xyflow/react'
import type { Model } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { pointAlongCubic, pointAlongPolyline, pointAlongRoute } from './edgeCurves.ts'
import { curve, curveControls, distance, looped, trace } from './routeHelpers.ts'
import type { Anchor } from './routeGeometry.ts'
import { routesOf } from './routing.ts'
import type { Route } from './routing.ts'

/**
 * Where a dot stands on the way a connection is drawn: the path itself, its round corners and its
 * curved lines included, which is where a browser lays anything that travels it. The corners alone
 * cut every corner, and that is the older `pointAlongPolyline`.
 */

describe('pointAlongRoute', () => {
  const straight: Pick<Route, 'd' | 'points'> = { d: 'M0 0L100 0', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }
  const rounded: Pick<Route, 'd' | 'points'> = {
    d: trace([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 16),
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
  }
  const anchorRight: Anchor = { x: 100, y: 100, side: Position.Right }
  const anchorLeft: Anchor = { x: 400, y: 100, side: Position.Left }
  const curved: Pick<Route, 'd' | 'points'> = { d: curve(anchorRight, anchorLeft), points: [anchorRight, anchorLeft] }
  const loop = looped({ id: 'a', x: 0, y: 0, w: 100, h: 100 })

  it('places a point on a path of straight pieces where the corners alone say it is', () => {
    expect(pointAlongRoute(straight, 0.25)).toEqual(pointAlongPolyline(straight.points, 0.25))
  })

  it('pins places on a round corner by the distance along the drawn path, not by the piece they fall in', () => {
    // The way round is 84 + 25.97 + 84 long: a quarter of it is still on the first leg, half of it
    // stands on the round itself, and three fifths of it is down the far leg. A sampler that gave
    // every path piece an equal share would put 0.6 on the round, at about (99.4, 10.2).
    expect(distance(pointAlongRoute(rounded, 0.25), { x: 48.5, y: 0 })).toBeLessThan(0.3)
    expect(distance(pointAlongRoute(rounded, 0.5), { x: 96, y: 4 })).toBeLessThan(0.3)
    expect(distance(pointAlongRoute(rounded, 0.6), { x: 100, y: 22.41 })).toBeLessThan(0.3)
  })

  it('spends as much of a curved line on one equal share as on the next', () => {
    const first = distance(pointAlongRoute(curved, 0.5), pointAlongRoute(curved, 0.6))
    const second = distance(pointAlongRoute(curved, 0.6), pointAlongRoute(curved, 0.7))
    expect(Math.abs(first - second) / Math.max(first, second)).toBeLessThan(0.02)
  })

  it('holds a long curved line inside the dot where a browser lays it', () => {
    // A curved line between blocks 4000 apart, as the router draws it. A browser walks the drawn
    // curve by distance, so the sampler has to hug the curve itself: a flattened piece stands
    // within a unit of it, well inside the travel dot's radius of 5.
    const from: Anchor = { x: 0, y: 0, side: Position.Right }
    const to: Anchor = { x: 4000, y: 2400, side: Position.Left }
    const route: Pick<Route, 'd' | 'points'> = { d: curve(from, to), points: [from, to] }
    const drawn = Array.from({ length: 4097 }, (_, at) => pointAlongCubic(curveControls(from, to), at / 4096))

    for (let step = 1; step < 20; step++) {
      const miss = distance(pointAlongRoute(route, step * 0.05), pointAlongPolyline(drawn, step * 0.05))
      expect(miss, `at ${step * 0.05} of the way`).toBeLessThan(1)
    }
  })

  it('spends as much of a self-loop on one small share as on the next', () => {
    // Chords over a tenth of the way fall short of the path along the round by its bow (3.4% between
    // 0.5–0.6 and 0.6–0.7), so the loop is paced in chords narrow enough for the bow to hide in.
    const chord = (at: number) => distance(pointAlongRoute(loop, at), pointAlongRoute(loop, at + 0.02))
    const shares = [0, 1, 2, 3, 4].map((at) => chord(0.5 + at * 0.02))
    for (let at = 1; at < shares.length; at++) {
      const first = shares[at - 1]!
      const second = shares[at]!
      expect(Math.abs(first - second) / Math.max(first, second)).toBeLessThan(0.02)
    }
  })

  it('stands at the first corner when it sets out and at the last when it arrives', () => {
    for (const route of [straight, rounded, curved, loop]) {
      expect(distance(pointAlongRoute(route, 0), route.points[0]!)).toBeLessThan(0.01)
      expect(distance(pointAlongRoute(route, 1), route.points.at(-1)!)).toBeLessThan(0.01)
    }
  })

  it('follows a self-loop out of its block and back, not the straight line between its ends', () => {
    const at = pointAlongRoute(loop, 0.5)
    // Both ends sit on the block's right edge, so only the way round the loop stands clear of it.
    expect(at.x).toBeGreaterThan(100)
  })

  it('stands at the one corner a line with nowhere to go has', () => {
    expect(pointAlongRoute({ d: '', points: [] }, 0.4)).toEqual(pointAlongPolyline([], 0.4))
    expect(pointAlongRoute({ d: 'M10 20', points: [{ x: 10, y: 20 }] }, 0.9)).toEqual({ x: 10, y: 20 })
  })

  it('says the command it cannot read', () => {
    expect(() => pointAlongRoute({ d: 'M0 0A1 1 0 0 1 10 10', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }, 0.5)).toThrow(/unsupported command "A"/)
  })
})

/** The released examples known to hold a diagram, so a change in the loader cannot quietly drop one. */
const RELEASED = ['checkout-concerns', 'checkout-fixed', 'checkout-incident', 'checkout-retries', 'editing-together', 'reporting-reroute', 'workflow-api', 'workflow-migration']

describe('the routes of the released examples', () => {
  const files = import.meta.glob<string>('../../docs/examples/**/*.json', { eager: true, query: '?raw', import: 'default' })
  /** A file that holds a diagram: its top level has `nodes` and `edges`, as a saved drawing has. The other files here are a handoff proposal, a policy pack, an archive lock and the archive's library, mapping and policy files, which hold no route to walk. */
  const isDiagram = (file: unknown): file is Model =>
    typeof file === 'object' && file !== null && Array.isArray((file as Model).nodes) && Array.isArray((file as Model).edges)
  const diagrams = Object.entries(files)
    .map(([path, text]) => ({ name: path.split('/').at(-1)!.replace(/\.json$/, ''), file: JSON.parse(text) as unknown }))
    .flatMap(({ name, file }) => (isDiagram(file) ? [{ name, file }] : []))

  it.each(RELEASED)('sweeps every route of %s', (name) => {
    expect(
      diagrams.some(({ name: swept }) => swept === name),
      `${name} is missing from the swept examples: ${diagrams.map(({ name }) => name).join(', ')}`,
    ).toBe(true)
  })

  it('walks every route of every released example from end to end', async () => {
    let checked = 0
    for (const { name, file } of diagrams) {
      const opened = await parseModel(file, packsOfModel(file))
      if (!opened.ok) throw new Error(`${name}: ${opened.errors.join('; ')}`)
      const routes = routesOf(opened.model, undefined, packsOfModel(opened.model))
      for (const [id, route] of routes) {
        checked += 1
        for (let step = 0; step <= 20; step++) {
          expect(() => pointAlongRoute(route, step * 0.05), `${name} ${id} at ${step * 0.05}`).not.toThrow()
        }
        expect(distance(pointAlongRoute(route, 0), route.points[0]!), `${name} ${id} at its start`).toBeLessThan(0.01)
        expect(distance(pointAlongRoute(route, 1), route.points.at(-1)!), `${name} ${id} at its end`).toBeLessThan(0.01)
      }
    }
    expect(checked, 'routes checked across the released examples').toBeGreaterThan(0)
  })
})
