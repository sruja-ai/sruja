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
