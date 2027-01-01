import { describe, expect, it } from 'vitest'
import type { Model, ModelNode } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { differenceCount, drawingDifferences } from './drawingDifferences.ts'

const named = (id: string, type: string, name: string, over: Partial<ModelNode> = {}): ModelNode => ({ ...node(id, type), name, ...over })

const orders = () =>
  model(
    [named('lb1', 'loadBalancer', 'Edge'), named('svc1', 'service', 'Orders API'), named('db1', 'database', 'Orders DB')],
    [edge('lb1', 'svc1', {}, 'e1'), edge('svc1', 'db1', { interaction: 'read-write' }, 'e2')],
  )

const compare = (mine: Model, other: Model) => drawingDifferences({ model: mine, packs: [core] }, { model: other, packs: [core] })

describe('what differs between two drawings', () => {
  it('finds nothing between a drawing and its copy, wherever the blocks sit', () => {
    const copy = orders()
    copy.layout.svc1 = { x: 900, y: 900, w: 300, h: 90 }
    copy.nodes.reverse()

    expect(differenceCount(compare(orders(), copy))).toBe(0)
  })

  it('names the blocks and connections only one of them has', () => {
    const other = orders()
    other.nodes = [...other.nodes.filter((one) => one.id !== 'lb1'), named('queue1', 'queue', 'Order events')]
    other.edges = [other.edges[1]!, { ...edge('svc1', 'queue1', { interaction: 'sends' }, 'e3'), label: 'order placed' }]

    const said = compare(orders(), other)

    expect(said.onlyInOther).toEqual({ blocks: [{ id: 'queue1', name: 'Order events', type: 'Queue' }], connections: [{ id: 'e3', from: 'Orders API', to: 'Order events', label: 'order placed' }] })
    expect(said.onlyInMine).toEqual({ blocks: [{ id: 'lb1', name: 'Edge', type: 'Load balancer' }], connections: [{ id: 'e1', from: 'Edge', to: 'Orders API' }] })
    expect(said.changed).toEqual([])
  })

  it('gives both values of a changed setting, under the names the form uses', () => {
    const other = orders()
    other.nodes[2]!.props = { replicas: 2 }
    other.edges[1]!.props = { interaction: 'reads' }
    other.edges[1]!.label = 'order history'

    expect(compare(orders(), other).changed).toEqual([
      { kind: 'block', id: 'db1', mineId: 'db1', what: 'Orders DB', changes: [{ label: expect.stringMatching(/replicas/i), before: expect.any(String), after: '2' }] },
      {
        kind: 'connection',
        id: 'e2',
        mineId: 'e2',
        what: 'Orders API → Orders DB',
        changes: [
          { label: expect.any(String), before: 'Reads and writes', after: 'Reads' },
          { label: 'Label', before: 'not set', after: 'order history' },
        ],
      },
    ])
  })

  it('takes a setting written out as its default for the default', () => {
    const mine = orders()
    const other = orders()
    mine.edges[0]!.props = {}
    other.edges[0]!.props = { interaction: 'call' }

    expect(differenceCount(compare(mine, other))).toBe(0)
  })

  it('says a changed interaction once, without the stored call flag that follows from it', () => {
    const mine = orders()
    const other = orders()
    mine.edges[0]!.props = { call: 'sync', interaction: 'call' }
    other.edges[0]!.props = { call: 'async', interaction: 'sends' }

    expect(compare(mine, other).changed.map((row) => row.changes)).toEqual([
      [{ label: 'What it does', before: 'Calls, and waits for an answer', after: 'Sends a message or an event' }],
    ])
  })

  it('reads a block that kept its id and type as renamed, and keeps its connections', () => {
    const other = orders()
    other.nodes[1]!.name = 'Checkout API'

    const said = compare(orders(), other)

    expect(said.changed).toEqual([{ kind: 'block', id: 'svc1', mineId: 'svc1', what: 'Checkout API', changes: [{ label: 'Name', before: 'Orders API', after: 'Checkout API' }] }])
    expect(differenceCount(said)).toBe(1)
  })

  it('does not read two designs drawn separately as renames of one another', () => {
    const apart = model([named('lb1', 'loadBalancer', 'Gateway'), named('svc1', 'service', 'Search'), named('db1', 'database', 'Index')], [edge('lb1', 'svc1', {}, 'e1')])

    const said = compare(orders(), apart)

    expect(said.changed).toEqual([])
    expect(said.onlyInMine.blocks.map((one) => one.name)).toEqual(['Edge', 'Orders API', 'Orders DB'])
    expect(said.onlyInOther.blocks.map((one) => one.name)).toEqual(['Gateway', 'Search', 'Index'])
  })

  it('counts every shared id that disagrees before calling a block renamed, those matched by name included', () => {
    const services = (names: string[]) => model(names.map((name, at) => named(`svc${at + 1}`, 'service', name)))

    const said = compare(services(['A', 'B', 'C', 'D']), services(['A', 'C', 'B', 'E']))

    expect(said.changed).toEqual([])
    expect(said.onlyInMine.blocks.map((one) => one.name)).toEqual(['D'])
    expect(said.onlyInOther.blocks.map((one) => one.name)).toEqual(['E'])
  })

  it('matches a block drawn again under another id by its type and name', () => {
    const again = model(
      [named('svc1', 'service', 'Edge proxy'), named('svc2', 'service', 'Orders API'), named('db4', 'database', 'Orders DB')],
      [edge('svc2', 'db4', { interaction: 'read-write' }, 'x9')],
    )

    const said = compare(orders(), again)

    expect(said.changed).toEqual([])
    expect(said.onlyInOther).toEqual({ blocks: [{ id: 'svc1', name: 'Edge proxy', type: 'Service' }], connections: [] })
    expect(said.onlyInMine.connections).toEqual([{ id: 'e1', from: 'Edge', to: 'Orders API' }])
  })

  it('leaves blocks that share a type and a name unmatched when it cannot tell which is which', () => {
    const mine = model([named('a', 'service', 'Worker')])
    const other = model([named('b', 'service', 'Worker'), named('c', 'service', 'Worker')])

    expect(compare(mine, other).onlyInOther.blocks).toHaveLength(2)
  })

  it('reports a connection that now ends at another block, though its id is the same', () => {
    const other = orders()
    other.edges[0]!.to = 'db1'

    const said = compare(orders(), other)

    expect(said.onlyInMine.connections).toEqual([{ id: 'e1', from: 'Edge', to: 'Orders API' }])
    expect(said.onlyInOther.connections).toEqual([{ id: 'e1', from: 'Edge', to: 'Orders DB' }])
  })

  it('tells apart two connections between the same blocks', () => {
    const mine = orders()
    const other = orders()
    mine.edges.push(edge('svc1', 'db1', { interaction: 'reads' }, 'e3'))
    other.edges = [other.edges[0]!, edge('svc1', 'db1', { interaction: 'reads' }, 'e7')]

    const said = compare(mine, other)

    expect(said.changed).toEqual([])
    expect(said.onlyInMine.connections.map((one) => one.id)).toEqual(['e2'])
  })

  it('matches connections that say the same before those that share an id', () => {
    const drawn = (labels: string[]) =>
      model([node('svc1', 'service'), node('db1', 'database')], labels.map((label, at) => ({ ...edge('svc1', 'db1', at === 0 ? {} : { interaction: 'call' }, `e${at + 1}`), label })))

    expect(differenceCount(compare(drawn(['orders', 'refunds']), drawn(['refunds', 'orders'])))).toBe(0)
  })

  it('reads a connection that kept its id as changed when another joins the same blocks', () => {
    const drawn = (labels: string[]) =>
      model([node('svc1', 'service'), node('db1', 'database')], labels.map((label, at) => ({ ...edge('svc1', 'db1', {}, `e${at + 1}`), label })))

    expect(compare(drawn(['orders', 'refunds']), drawn(['orders', 'returns'])).changed).toEqual([
      { kind: 'connection', id: 'e2', mineId: 'e2', what: 'svc1 → db1', changes: [{ label: 'Label', before: 'refunds', after: 'returns' }] },
    ])
  })

  it('names a changed connection by its label, so two between the same blocks are told apart', () => {
    const drawn = (timeouts: number[]) =>
      model([node('svc1', 'service'), node('db1', 'database')], ['orders', 'refunds'].map((label, at) => ({ ...edge('svc1', 'db1', { timeoutMs: timeouts[at]! }, `e${at + 1}`), label })))

    expect(compare(drawn([1000, 1000]), drawn([1000, 2000])).changed).toEqual([
      { kind: 'connection', id: 'e2', mineId: 'e2', what: 'svc1 → db1 “refunds”', changes: [{ label: 'Timeout (ms)', before: '1000', after: '2000' }] },
    ])
  })

  it('says a block left its group when the group was taken away, whichever way they are compared', () => {
    const grouped = orders()
    grouped.nodes.push(named('grp1', 'group', 'Mumbai'))
    grouped.nodes[1]!.parent = 'grp1'

    expect(compare(grouped, orders()).changed).toEqual([{ kind: 'block', id: 'svc1', mineId: 'svc1', what: 'Orders API', changes: [{ label: 'Group', before: 'Mumbai', after: 'not set' }] }])
    expect(compare(orders(), grouped).changed).toEqual([{ kind: 'block', id: 'svc1', mineId: 'svc1', what: 'Orders API', changes: [{ label: 'Group', before: 'not set', after: 'Mumbai' }] }])
  })

  it('says when a block has another type, group, layer, owner or notes', () => {
    const mine = orders()
    mine.nodes.push(named('grp1', 'group', 'Mumbai'))
    const other = structuredClone(mine)
    other.layers = [{ id: 'l1', name: 'Storage', order: 0, orientation: 'row' }]
    Object.assign(other.nodes[2]!, { type: 'cache', parent: 'grp1', layer: 'l1', about: { owner: 'Data team' }, notes: 'Warm it first' })

    const [changed] = compare(mine, other).changed

    expect(changed!.what).toBe('Orders DB')
    expect(changed!.changes).toEqual(
      expect.arrayContaining([
        { label: 'Type', before: 'Database', after: 'Cache' },
        { label: 'Group', before: 'not set', after: 'Mumbai' },
        { label: 'Layer', before: 'not set', after: 'Storage' },
        { label: 'Owner', before: 'not set', after: 'Data team' },
        { label: 'Notes' },
      ]),
    )
  })

  it('leaves the group alone when only the group was renamed', () => {
    const mine = orders()
    mine.nodes.push(named('grp1', 'group', 'Mumbai'))
    mine.nodes[1]!.parent = 'grp1'
    const other = structuredClone(mine)
    other.nodes[3]!.name = 'Pune'

    expect(compare(mine, other).changed.map((one) => one.what)).toEqual(['Pune'])
  })

  it('leaves out the notes beside a drawing', () => {
    const other = orders()
    other.nodes.push(named('note1', 'note', 'Ask Priya'))

    expect(differenceCount(compare(orders(), other))).toBe(0)
  })
})

it('flags a service change inside one publication without disclosing IDs', () => {
  const scoped = (block: string) => ({ ...orders(), linkedSystems: [{ block: 'svc1', link: 'abcdefghijklmnop', target: { diagram: 'sensitive', block } }] })
  const diff = compare(scoped('private1'), scoped('private2'))
  expect(differenceCount(diff)).toBe(1)
  expect(JSON.stringify(diff)).not.toMatch(/private1|private2|sensitive|abcdefghijklmnop/)
})

it('distinguishes a default, an unknown setting and an inferred value in a transition plan', () => {
  const current = orders()
  const target = orders()
  const service = current.nodes[1]!
  const next = target.nodes[1]!
  next.props.instances = 2
  next.evidence = { instances: { origin: 'inferred' } }
  const plan = () => drawingDifferences({ model: current, packs: [core] }, { model: target, packs: [core] }, true)
  expect(plan().changed[0]?.changes[0]).toMatchObject({ before: '1 (default)', after: '2 (unconfirmed)' })
  service.evidence = { '': { origin: 'imported', tool: 'outline import' } }
  expect(plan().changed[0]?.changes[0]).toMatchObject({ before: 'unknown', after: '2 (unconfirmed)' })
  expect(compare(current, target).changed[0]?.changes[0]).toMatchObject({ before: '1', after: '2' })
})

it('distinguishes an unknown setting from the same explicit default in either direction', () => {
  const first = orders()
  const second = orders()
  for (const item of [first, second]) item.nodes[1]!.evidence = { '': { origin: 'imported', tool: 'outline import' } }
  second.nodes[1]!.props.instances = 1
  const a = { model: first, packs: [core] }
  const b = { model: second, packs: [core] }
  expect(drawingDifferences(a, b, true).changed[0]?.changes[0]).toMatchObject({ before: 'unknown', after: '1' })
  expect(drawingDifferences(b, a, true).changed[0]?.changes[0]).toMatchObject({ before: '1', after: 'unknown' })
  expect(drawingDifferences(a, b).changed).toEqual([])
})

it('keeps an unknown imported timeout distinct from an explicitly unset timeout', () => {
  const a = { model: orders(), packs: [core] }
  const b = { model: orders(), packs: [core] }
  for (const item of [a, b]) item.model.edges[0]!.evidence = { '': { origin: 'imported', tool: 'outline import' } }
  b.model.edges[0]!.props.timeoutMs = null
  const difference = () => drawingDifferences(a, b, true).changed[0]?.changes[0]
  expect(difference()).toMatchObject({ before: 'unknown', after: 'not set' })
  b.model.edges[0]!.props.timeoutMs = 4000
  expect(difference()).toMatchObject({ before: 'unknown', after: '4000' })
})
