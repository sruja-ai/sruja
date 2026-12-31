import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { diffDeployed } from './deployed/diff.ts'
import { deployedProposal } from './deployed/proposal.ts'
import { allItems, diagramProposal, draftRevision, handoffProposal } from './proposedChange.ts'
import { isStructural, withStructuralGroup } from './proposalGroups.ts'

const packs = [core]
const base = model(
  [node('svc-payments', 'service'), node('svc-reporting', 'service'), node('db-payments', 'database')],
  [edge('svc-payments', 'db-payments', { interaction: 'writes' }, 'e-payments-writes'), edge('svc-reporting', 'db-payments', { interaction: 'reads' }, 'svc-reporting->db-payments')],
)
/** The reroute of the plan's example: Reporting stops reading the Payments database and takes what Payments sends to a queue. */
const reroutePatch = {
  patchVersion: 1,
  operations: [
    { op: 'remove', target: 'connection', id: 'svc-reporting->db-payments' },
    { op: 'add', target: 'block', value: { ...node('q', 'queue'), name: 'Payment events' } },
    { op: 'add', target: 'connection', value: edge('svc-payments', 'q', { interaction: 'sends', retries: 2 }, 'svc-payments->q') },
    { op: 'add', target: 'connection', value: edge('q', 'svc-reporting', { interaction: 'takes' }, 'q->svc-reporting') },
  ],
}
// A diff with both kinds of item: an added block, a block rename, and one connection retargeted and relabelled.
const original = diagramProposal(base, model(
  base.nodes.map(one => one.id === 'svc-payments' ? { ...one, name: 'Payments' } : one).concat({ ...node('q', 'queue'), name: 'Payment events' }),
  [base.edges[0]!, { ...base.edges[1]!, from: 'svc-payments', label: 'events' }],
), 'Next')

describe('structural groups', () => {
  it('a removed connection, an added block and its two added connections are one group of four', async () => {
    const plan = await handoffProposal(base, { baseRevision: await draftRevision(base), proposal: reroutePatch })
    const groups = plan.items.map(i => i.group).filter((g): g is string => g !== undefined)
    expect(groups).toHaveLength(4)
    expect(new Set(groups).size).toBe(1)
    expect(plan.operations).toHaveLength(plan.items.length)
  })
  it('keeps unrelated structural operations in separate groups so accepting one does not select the other', async () => {
    const unrelated = model(
      [...base.nodes, node('svc-orders', 'service'), node('svc-audit', 'service')],
      [...base.edges, edge('svc-orders', 'svc-audit', { interaction: 'sends' }, 'svc-orders->svc-audit')],
    )
    const patch = {
      patchVersion: 1,
      operations: [
        { op: 'add', target: 'block', value: { ...node('q-new', 'queue'), name: 'New queue' } },
        { op: 'remove', target: 'connection', id: 'svc-orders->svc-audit' },
      ],
    }
    const plan = await handoffProposal(unrelated, { baseRevision: await draftRevision(unrelated), proposal: patch })
    expect(plan.items).toHaveLength(2)
    expect(plan.items[0]!.group).toBeDefined()
    expect(plan.items[1]!.group).toBeDefined()
    expect(plan.items[0]!.group).not.toBe(plan.items[1]!.group)
  })
  it('keeps removal of an unrelated call sharing a hub service separate from the reroute', async () => {
    const withOrders = model(
      [...base.nodes, node('svc-orders', 'service')],
      [...base.edges, edge('svc-orders', 'svc-payments', { interaction: 'call' }, 'e-orders-call')],
    )
    const patch = {
      patchVersion: 1,
      operations: [...reroutePatch.operations, { op: 'remove', target: 'connection', id: 'e-orders-call' }],
    }
    const plan = await handoffProposal(withOrders, { baseRevision: await draftRevision(withOrders), proposal: patch })
    const queueIndex = plan.items.findIndex((item) => item.label.includes('Payment events'))
    const ordersIndex = plan.items.findIndex((item) => item.detail.includes('e-orders-call'))
    expect(queueIndex).toBeGreaterThanOrEqual(0)
    expect(ordersIndex).toBeGreaterThanOrEqual(0)
    const rerouteGroup = plan.items[queueIndex]!.group
    expect(rerouteGroup).toBeDefined()
    expect(plan.items.filter((item) => item.group === rerouteGroup)).toHaveLength(4)
    expect(plan.items[ordersIndex]!.group).not.toBe(rerouteGroup)
    // Rejecting the unrelated removal leaves the four reroute items intact and valid.
    const kept = new Set(plan.items.map((_, index) => index).filter((index) => index !== ordersIndex))
    expect(plan.build(kept).edges.map((e) => e.id)).toContain('e-orders-call')
  })
  it('a from/to update is structural; a label, name or props update is not', () => {
    expect(isStructural({ target: 'connection', op: 'update', id: 'e1', changes: { from: 'q' } })).toBe(true)
    expect(isStructural({ target: 'connection', op: 'update', id: 'e1', changes: { to: 'q' } })).toBe(true)
    expect(isStructural({ target: 'connection', op: 'update', id: 'e1', changes: { label: 'Order' } })).toBe(false)
    expect(isStructural({ target: 'connection', op: 'update', id: 'e1', changes: { props: { retries: 2 } } })).toBe(false)
    expect(isStructural({ target: 'connection', op: 'update', id: 'e1', removeProps: ['retries'] })).toBe(false)
    expect(isStructural({ target: 'block', op: 'update', id: 'api', changes: { name: 'Orders' } })).toBe(false)
    expect(isStructural({ target: 'block', op: 'update', id: 'api', changes: { props: { replicas: 2 } } })).toBe(false)
    expect(isStructural({ target: 'block', op: 'add', value: node('q', 'queue') })).toBe(true)
    expect(isStructural({ target: 'connection', op: 'remove', id: 'e1' })).toBe(true)
  })
  it('withStructuralGroup does not change what build() produces', () => {
    const all = new Set(original.items.map((_, i) => i))
    expect(JSON.stringify(withStructuralGroup(original).build(all))).toBe(JSON.stringify(original.build(all)))
    expect(withStructuralGroup(original).build).toBe(original.build)
  })
  it('a retarget written as a from update is one structural item in its own component; the label beside it and a rename are not', () => {
    const groups = original.items.map(item => item.group)
    expect(groups[0]).toBeDefined()
    expect(groups[1]).toBeUndefined()
    expect(groups[2]).toBeDefined()
    expect(groups[3]).toBeUndefined()
    expect(groups[0]).not.toBe(groups[2])
    expect(original.operations[2]).toEqual({ target: 'connection', op: 'update', id: 'svc-reporting->db-payments', changes: { from: 'svc-payments' } })
    expect(original.operations[3]).toEqual({ target: 'connection', op: 'update', id: 'svc-reporting->db-payments', changes: { label: 'events' } })
  })
  it('every builder pairs each item with one operation by index', async () => {
    const handoff = await handoffProposal(base, { baseRevision: await draftRevision(base), proposal: reroutePatch })
    const file = model(base.nodes.map(one => one.id === 'svc-payments' ? { ...one, props: { ...one.props, instances: 3 } } : one))
    const deployed = deployedProposal(base, diffDeployed(base, file, packs), packs, 'compose:prod', 'compose.yml')
    for (const plan of [handoff, original, deployed]) {
      expect(plan.operations).toHaveLength(plan.items.length)
      expect(allItems(plan).size).toBe(plan.operations.length)
    }
    expect(deployed.items.length).toBeGreaterThan(0)
  })
})
