import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { reviewScene } from './reviewOrbit.ts'

it('omits imported note connections before counting routes, as the private GIF does', () => {
  const api = node('api', 'service')
  const db = node('store', 'database')
  const visible = edge('api', 'store')
  const notes = Array.from({ length: 24 }, (_, i) => edge('api', 'private', {}, String(i)))
  const scene = reviewScene(model([api, db, node('private', 'note')], [visible, ...notes]))
  expect(scene?.links).toEqual([visible])
  expect(scene?.frame(.3, .5)).toEqual(reviewScene(model([api, db], [visible]))?.frame(.3, .5))
  expect(reviewScene(model([api, node('region', 'group')], [edge('api', 'region')]))).toBeUndefined()
})

it('leaves structural dependencies still and rejects crowded diagrams', () => {
  const nodes = [node('api', 'service'), node('db', 'database')]
  const scene = reviewScene(model(nodes, [edge('api', 'db', { interaction: 'depends' })]))!
  expect(scene.frame(.4, .1)).toEqual(scene.frame(.4, .9))
  expect(scene.frame(.4, .1)).not.toEqual(scene.frame(.9, .1))
  expect(reviewScene(model(Array.from({ length: 13 }, (_, i) => node(String(i), 'service'))))).toBeUndefined()
})

it('bends a direct connection clear of the block between its ends', () => {
  const nodes = [node('a', 'service'), node('mid', 'service'), node('z', 'service')]
  const route = (svg: string): [number, number][] =>
    [...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#36ccdf"/g)].map(m =>
      m[1]!.slice(1).split('L').map(p => p.split(',').map(Number) as [number, number]))[0]!
  const nearestTo = (points: [number, number][], target: [number, number]) =>
    Math.min(...points.slice(1).map((b, i) => {
      const a = points[i]!
      const along = (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])
      const t = along ? Math.max(0, Math.min(1, ((target[0] - a[0]) * (b[0] - a[0]) + (target[1] - a[1]) * (b[1] - a[1])) / along)) : 0
      return Math.hypot(target[0] - a[0] - t * (b[0] - a[0]), target[1] - a[1] - t * (b[1] - a[1]))
    }))
  const across = route(reviewScene(model(nodes, [edge('a', 'z')]))!.frame(0, .5))
  const last = across[across.length - 1]!
  const middle: [number, number] = [(across[0]![0] + last[0]) / 2, (across[0]![1] + last[1]) / 2]
  // A cube's radius is capped at 42, so passing outside 42 clears any block.
  expect(nearestTo(across, middle)).toBeGreaterThan(42)
})

it('keeps unobstructed connections straight', () => {
  const nodes = [node('a', 'service'), node('mid', 'service'), node('z', 'service')]
  const routes = (svg: string) =>
    [...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#183c56"/g)].map(m => m[1]!.split('L').length)
  const across = reviewScene(model(nodes, [edge('a', 'z')]))!
  const chain = reviewScene(model(nodes, [edge('a', 'mid'), edge('mid', 'z')]))!
  expect(routes(chain.frame(0, .5))).toEqual([2, 2])
  expect(routes(across.frame(0, .5))[0]!).toBeGreaterThan(2)
})
