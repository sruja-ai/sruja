import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { createRegistry } from '../packs/registry.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { parseDrawing } from './parseDrawing.ts'

const coreOnly = createRegistry([])

it('keeps service names, IDs and routes through import and another save', async () => {
  const name = fc.string({ unit: 'grapheme', maxLength: 24 })
  await fc.assert(fc.asyncProperty(fc.array(name, { minLength: 2, maxLength: 12 }), async names => {
    const nodes = names.map((suffix, i) => ({ ...node('n' + i, 'service'), name: 'Service ' + suffix + '.' }))
    const edges = nodes.slice(1).map((next, i) => edge(nodes[i]!.id, next.id))
    const original = model(nodes, edges)
    const first = await parseDrawing(JSON.stringify(original), coreOnly)
    if (!first.ok) throw new Error(first.errors.join('; '))
    const second = await parseDrawing(JSON.stringify(first.model), coreOnly)
    if (!second.ok) throw new Error(second.errors.join('; '))
    expect(second.model.nodes).toMatchObject(nodes)
    expect(second.model.edges).toMatchObject(edges)
    expect(second.model.layout).toEqual(original.layout)
  }))
})

it('returns diagnostics for invalid diagram fields and never leaves dangling edges', async () => {
  const field = fc.constantFrom('nodes', 'edges', 'layout', 'packs')
  await fc.assert(fc.asyncProperty(field, fc.jsonValue(), async (key, value) => {
    const drawing = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b')])
    const result = await parseDrawing(JSON.stringify({ ...drawing, [key]: value }), coreOnly)
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0)
      return
    }
    const ids = new Set(result.model.nodes.map(n => n.id))
    for (const { from, to } of result.model.edges) {
      expect(ids.has(from) && ids.has(to)).toBe(true)
    }
  }))
})

it('keeps unknown retries distinct from a recorded zero through file import and a second save', async () => {
  const nodes = [node('a', 'service'), node('b', 'service'), node('c', 'service')]
  const original = model(nodes, [edge('a', 'b', { timeoutMs: 500 }), edge('b', 'c', { timeoutMs: 500, retries: 0 })])
  let drawing = original
  for (let round = 0; round < 2; round++) {
    const result = await parseDrawing(JSON.stringify(drawing), coreOnly)
    if (!result.ok) throw new Error(result.errors.join('; '))
    drawing = result.model
    expect(drawing.edges[0]!.props).not.toHaveProperty('retries')
    expect(drawing.edges[1]!.props.retries).toBe(0)
  }
})
