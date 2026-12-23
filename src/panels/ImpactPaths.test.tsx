import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { impactOf } from '../io/impact.ts'
import { edge, model, node, stored } from '../testing/fixtures.ts'
import { PathGroup } from './ImpactPaths.tsx'

/** Orders sends to a queue, and Worker takes from it. */
const nodes = [
  { ...node('orders', 'service'), name: 'Orders' },
  { ...node('queue', 'queue'), name: 'Queue' },
  { ...node('worker', 'job'), name: 'Worker' },
]
const edges = [edge('orders', 'queue', { interaction: 'sends' }), edge('queue', 'worker', { interaction: 'takes' })]
const drawing = [{ ...stored('main', 'Main', nodes), model: model(nodes, edges) }]

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const read = (blockId: string, end: 'dependent' | 'dependency') => {
  const { dependents, dependencies } = impactOf(drawing, 'main', blockId)
  return textOf(renderToStaticMarkup(<PathGroup title="Paths" paths={end === 'dependent' ? dependents : dependencies} end={end} onOpen={() => {}} />))
}

it('says that a consumer takes messages from its queue, and that the queue supplies them', () => {
  expect(read('queue', 'dependent')).toContain('Worker (takes messages from)')
  expect(read('worker', 'dependency')).toContain('Queue (supplies messages to)')
  expect(read('worker', 'dependency')).not.toContain('takes messages from')
  expect(read('orders', 'dependency')).toContain('Queue (gets messages from)')
})

it('reads every step of a longer path from its own end', () => {
  const chain = [{ ...stored('main', 'Main', nodes), model: model(nodes, [edge('orders', 'queue', { interaction: 'reads' }), edge('queue', 'worker', { interaction: 'writes' })]) }]
  const paths = (from: string, key: 'dependents' | 'dependencies') => impactOf(chain, 'main', from)[key].filter((path) => path.steps.length > 1)
  const drawn = (from: string, key: 'dependents' | 'dependencies', end: 'dependent' | 'dependency') => textOf(renderToStaticMarkup(<PathGroup title="Paths" paths={paths(from, key)} end={end} onOpen={() => {}} />))
  expect(drawn('orders', 'dependencies', 'dependency')).toContain('Worker (is written to by) → Queue (is read by)')
  expect(drawn('worker', 'dependents', 'dependent')).toContain('Orders (reads from) → Queue (writes to)')
})
