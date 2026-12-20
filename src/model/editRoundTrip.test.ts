import { expect, it } from 'vitest'
import { parseSaved, serializeSaved } from '../io/storage.ts'
import { core } from '../packs/core/manifest.ts'
import { savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { emptyModel } from './defaults.ts'
import { addBlock, addConnection, moveBlocks, removeElements, updateBlock } from './ops.ts'
import type { Model } from './types.ts'
import { parseModel } from './validate.ts'

// Each case has its own deterministic sequence so running one seed reproduces the same edits.
function generator(seed: number) {
  let state = seed
  return (limit: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * limit)
  }
}

async function roundTrip(model: Model) {
  const diagram = stored('orders', '注文', model.nodes, { model, systemId: 'shop' })
  const saved = savedWith([diagram], { systems: { shop: systemRecord('shop', 'Shop', diagram.id) } })
  const restored = parseSaved(serializeSaved(saved)).saved
  expect(restored?.open).toBe(diagram.id)
  expect(restored?.systems.shop?.rootDiagramId).toBe(diagram.id)
  const reopened = restored?.diagrams.find(item => item.id === diagram.id)
  expect(reopened?.name).toBe(diagram.name)
  const parsed = await parseModel(reopened?.model, [core])
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
  expect(parsed.warnings).toEqual([])
  expect(parsed.model).toEqual(model)
  return parsed.model
}

const types = ['service', 'queue', 'database', 'cache']
const names = ['注文', 'طلب', 'Café', 'Cafe\u0301', '📦', 'A "quoted" name', 'API / v2']

it.each(Array.from({ length: 32 }, (_, i) => i + 1))('preserves graph identity through edits and reload, seed %i', async seed => {
  const random = generator(seed)
  const point = () => ({ x: random(2000) - 1000, y: random(1200) - 600 })
  let graph = emptyModel()
  // Sweep every size, including deletion of the only block. Vary the topology within each size.
  const count = seed
  for (let i = 0; i < count; i++) graph = addBlock(graph, types[random(types.length)]!, point(), [core])
  const ids = graph.nodes.map(node => node.id)
  const pick = () => ids[random(ids.length)]!
  const pairs = new Set<string>()
  for (let i = 0; i < count * 2; i++) {
    const from = pick()
    const to = pick()
    if (from !== to) pairs.add(from + '→' + to)
    graph = addConnection(graph, from, to, [core])
  }
  expect(graph.edges.map(edge => edge.from + '→' + edge.to)).toEqual([...pairs])
  expect(new Set([...ids, ...graph.edges.map(edge => edge.id)]).size).toBe(count + pairs.size)

  const before = structuredClone(graph)
  const id = pick()
  const name = names[(seed - 1) % names.length]!
  const move = point()
  const edited = moveBlocks(updateBlock(graph, id, { name }), [{ id, ...move }])
  expect(graph).toEqual(before)
  const reopened = await roundTrip(edited)
  expect(reopened.nodes).toEqual(before.nodes.map(node => node.id === id ? { ...node, name } : node))
  expect(reopened.layout[id]).toEqual({ ...before.layout[id], ...move })
  expect(reopened.edges).toEqual(before.edges)

  const removed = pick()
  const remaining = await roundTrip(removeElements(reopened, [removed], []))
  expect(remaining.nodes.map(node => node.id)).toEqual(ids.filter(key => key !== removed))
  expect(remaining.edges).toEqual(before.edges.filter(edge => edge.from !== removed && edge.to !== removed))
  expect(new Set(Object.keys(remaining.layout))).toEqual(new Set(remaining.nodes.map(node => node.id)))
})
