import { expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { Props } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import { coreFindings, edge, model, node } from '../testing/fixtures.ts'
import { publicCopyOf } from './publicDiagram.ts'
import { modelFromPublicDiagram } from './publicDiagramOpen.ts'
import { readPublicDiagram } from './publicDiagramRead.ts'

const openedOf = async (source: ReturnType<typeof model>) => {
  const copy = publicCopyOf(source, { title: 'T', licence: 'CC-BY-4.0' }, [core])
  if (!copy.ok) throw new Error(copy.refusal.reason)
  const read = readPublicDiagram(JSON.parse(JSON.stringify(copy.diagram)), [core])
  if (!read.ok) throw new Error(read.reason)
  const opened = await parseModel(modelFromPublicDiagram(read.diagram), [core])
  if (!opened.ok) throw new Error(opened.errors.join('; '))
  return { read, opened }
}

it('opens a copy as a diagram the existing validation takes without a warning', async () => {
  const source = model([node('api', 'service', { instances: 3 }), node('g', 'group', { kind: 'zone' }), node('n', 'note', {})], [edge('api', 'api', { timeoutMs: 2000, protocol: 'http' })])
  source.nodes[0]!.parent = 'g'
  source.layers = [{ id: 'ingest', name: 'Ingest', order: 0, orientation: 'column' }]
  source.nodes[0]!.layer = 'ingest'
  source.edgeLayout = { 'api->api': { from: { side: 'right' }, waypoints: [{ x: 5, y: 6 }], labelAt: 0.25 } }
  const { read, opened } = await openedOf(source)
  expect(opened.warnings).toEqual([])
  expect(opened.model.edgeLayout).toEqual({ e1: { from: { side: 'right' }, waypoints: [{ x: 5, y: 6 }], labelAt: 0.25 } })
  // The existing validation draws a group ahead of what it holds, so nodes are compared by id.
  expect(Object.fromEntries(opened.model.nodes.map(n => [n.id, [n.type, n.name, n.props, n.parent, n.layer]]))).toEqual({
    n1: ['service', 'api', { instances: 3 }, 'n2', 'l1'],
    n2: ['group', 'g', { kind: 'zone' }, undefined, undefined],
  })
  expect(opened.model.edges[0]).toEqual({ id: 'e1', from: 'n1', to: 'n1', props: { timeoutMs: 2000, protocol: 'http' } })
  expect(opened.model.layout.n1).toEqual(source.layout.api)
  expect(opened.model.dismissed).toEqual([])
  expect(opened.model.packs).toEqual([{ id: 'core', version: core.version }])
  expect(opened.model.layers).toEqual([{ id: 'l1', name: 'Ingest', order: 0, orientation: 'column' }])
  const asked = (of: ReturnType<typeof model>) => coreFindings(of).map(f => f.ruleId).sort()
  expect(asked(opened.model)).toEqual(coreFindings({ ...source, nodes: source.nodes.filter(n => n.type !== 'note'), edges: source.edges }).map(f => f.ruleId).sort())
  expect(read.diagram.title).toBe('T')
})

function generator(seed: number) {
  let state = seed
  return (limit: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * limit) }
}
const types = ['service', 'queue', 'database', 'cache']
const names = ['注文', 'طلب', 'Café', 'Cafe\u0301', '📦', 'A "quoted" name', 'API / v2', 'Lead<br>']
const settings: Props[] = [{}, { instances: 2 }, { timeoutMs: 1500 }, { circuitBreaker: true }, { interaction: 'sends' }, { replicas: 2 }]

it.each(Array.from({ length: 32 }, (_, i) => i + 1))('a copy read back equals the copy made, with new ids, and asks the same rules, seed %i', async seed => {
  const random = generator(seed)
  const count = seed
  const nodes = Array.from({ length: count }, (_, i) => node(`b${i}`, i === 0 && count > 2 ? 'group' : types[random(types.length)]!, { ...settings[random(settings.length)] }))
  nodes.forEach((n, i) => {
    n.name = names[(seed + i) % names.length]!
    if (i > 0 && i % 2 === 0 && count > 2) n.parent = 'b0'
  })
  const edges = Array.from({ length: count }, (_, i) => {
    const from = random(count); let to = random(count); if (to === from) to = (to + 1) % count
    return edge(`b${from}`, `b${to}`, i === 0 ? { call: 'async' } : { ...settings[random(settings.length)] }, `x${i}`)
  })
  if (seed % 3 === 0) edges[0]!.label = 'orders'
  const source = model(nodes, edges)
  const copy = publicCopyOf(source, { title: `Seed ${seed}`, licence: 'CC0-1.0' }, [core])
  expect(copy.ok, `seed ${seed}`).toBe(true)
  if (!copy.ok) return
  const read = readPublicDiagram(JSON.parse(JSON.stringify(copy.diagram)), [core])
  expect(read.ok, `seed ${seed}`).toBe(true)
  if (!read.ok) return
  expect(read.diagram).toEqual(copy.diagram)
  const oldIds = new Set([...source.nodes.map(n => n.id), ...source.edges.map(e => e.id)])
  expect([...read.diagram.nodes, ...read.diagram.edges].some(item => oldIds.has(item.id))).toBe(false)
  const opened = await parseModel(modelFromPublicDiagram(read.diagram), [core])
  expect(opened.ok, `seed ${seed}`).toBe(true)
  expect(opened.ok && opened.warnings, `seed ${seed}`).toEqual([])
  const asked = (of: ReturnType<typeof model>) => coreFindings(of).map(f => f.ruleId).sort()
  expect(asked(opened.ok ? opened.model : emptyModel())).toEqual(asked(source))
})
