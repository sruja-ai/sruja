import { describe, expect, it, vi } from 'vitest'
import type { Model } from '../model/types.ts'
import { removeGroup } from '../model/ops.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { deltaBetween, deltaCountOf, deltaSince, readSnapshot, structuralSnapshot } from './reviewDelta.ts'

const orders = { ...node('orders', 'service'), name: 'Orders' }
const ledger = { ...node('ledger', 'database'), name: 'Ledger' }
const writes = edge('orders', 'ledger', { interaction: 'write' })

describe('review baseline compatibility', () => {
  it('retains navigation, policy choices and confirmed connection evidence without reviewer identity', () => {
    const source: Model = {
      ...model([
        { ...orders, layer: 'backend', opens: 'checkout', notes: 'Order entry', evidence: {} },
        { ...ledger, standIn: true },
      ], [{
        ...writes, label: 'commit', evidence: { interaction: { origin: 'inferred', confirmedBy: 'Asha' } },
      }]),
      level: 'containers',
      dismissed: ['review-1'],
      dismissalNotes: { 'review-1': 'Covered upstream' },
      enabledRules: ['core-no-owner'],
    }
    const snapshot = structuralSnapshot(source)
    expect(snapshot).not.toContain('Asha')
    const restored = readSnapshot(snapshot)
    expect(restored).toMatchObject({
      level: source.level, dismissed: source.dismissed, dismissalNotes: source.dismissalNotes,
      enabledRules: source.enabledRules,
      edges: [{ label: 'commit', evidence: { interaction: { origin: 'inferred', confirmed: true } } }],
    })
    expect(restored?.nodes.find(block => block.id === 'orders')).toMatchObject({
      layer: 'backend', opens: 'checkout', notes: 'Order entry',
    })
    expect(restored?.nodes.find(block => block.id === 'ledger')?.standIn).toBe(true)
    expect(structuralSnapshot(restored!)).toBe(snapshot)
  })

  it('reads older snapshots without optional lists or property bags', () => {
    const snapshot = JSON.stringify({
      version: 1, nodes: [orders, ledger].map(({ id, type, name }) => ({ id, type, name })),
      edges: [{ id: writes.id, from: orders.id, to: ledger.id }],
    })
    const restored = readSnapshot(snapshot)
    expect(restored).toMatchObject({ nodes: [{ props: {} }, { props: {} }], edges: [{ props: {} }], dismissed: [], packs: [] })
    expect(deltaSince(snapshot, model([orders, ledger], [writes]), []).connections).toEqual(['Orders → Ledger changed (interaction)'])
  })

  it('shows no changes for an unreadable baseline', () => {
    expect(deltaSince('{', model([orders]), []).additions).toEqual([])
  })
})

describe('review summaries', () => {
  it('separates an ownership change from edits to the same block', () => {
    const before = model([{ ...orders, about: { owner: 'Sales', docs: 'https://example.org/old' } }])
    const after = model([{ ...orders, layer: 'api', notes: 'Internal', about: { docs: 'https://example.org/new' } }])
    const change = deltaBetween(before, after, [])
    expect(change.ownership).toEqual(['Orders no longer names an owner of its own'])
    expect(change.propertyEdits).toEqual(['Orders: notes, layer, docs changed'])
  })

  it('counts only children that inherit the changed group owner', () => {
    const grouped = (owner: string) => model([
      { ...node('payments', 'group'), name: 'Payments', about: { owner } },
      { ...orders, parent: 'payments' },
      { ...ledger, parent: 'payments', about: { owner: 'Data' } },
    ])
    const change = deltaBetween(grouped('Sales'), grouped('Finance'), [])
    expect(change.ownership).toEqual(['group "Payments" changed owner to "Finance". 1 block changed owner'])
  })

  it('distinguishes relabelling a connection from removing its label', () => {
    const linked = (label?: string) => model([orders, ledger], [{ ...writes, label }])
    expect(deltaBetween(linked(), linked('commit'), []).connections).toEqual(['Orders → Ledger changed now says “commit”'])
    expect(deltaBetween(linked('commit'), linked(), []).connections).toEqual(['Orders → Ledger changed, its words taken away'])
  })
})

describe('ownership wording', () => {
  const withDefault = (owner?: string) => ({ ...model([orders, ledger]), ...(owner !== undefined ? { about: { owner } } : {}) })
  const zone = (owner: string) => model([
    { ...node('zone', 'group'), name: 'Zone', about: { owner } },
    { ...orders, parent: 'zone' },
    { ...node('billing', 'group'), name: 'Billing', parent: 'zone' },
    { ...ledger, parent: 'billing' },
  ])

  it('says the diagram default owner removed, never an owner named "undefined"', () => {
    const change = deltaBetween(withDefault('Data team'), withDefault(), [])
    expect(change.ownership).toEqual(['the diagram’s default owner was removed. 2 blocks changed owner'])
  })

  it('says who was named as responsible for an aspect, and who no longer is', () => {
    const named = (...names: string[]) => ({ ...withDefault(), responsibilities: names.map((responsible) => ({ aspect: 'security', responsible })) })
    const change = deltaBetween(readSnapshot(structuralSnapshot(named('Asha', 'Ravi')))!, named('Ravi', 'Platform team'), [])
    expect(change.ownership).toEqual(['Responsible for security: Asha (removed)', 'Responsible for security: Platform team (added)'])
    expect(deltaCountOf(deltaBetween(named('Ravi'), named('Ravi'), []))).toBe(0)
    expect(structuralSnapshot(withDefault())).not.toContain('responsibilities')
  })

  it('says a replaced diagram default once, with the blocks that inherit it', () => {
    const change = deltaBetween(withDefault('Data team'), withDefault('Finance'), [])
    expect(change.ownership).toEqual(['the diagram’s default owner changed to "Finance". 2 blocks changed owner'])
  })

  it('does not count a block naming its own owner, or one that came with the change', () => {
    const explicit = model([{ ...orders, about: { owner: 'Sales' } }, ledger])
    const change = deltaBetween({ ...explicit, about: { owner: 'Data team' } }, { ...explicit, about: { owner: 'Finance' } }, [])
    expect(change.ownership).toEqual(['the diagram’s default owner changed to "Finance". 1 block changed owner'])

    const grown = { ...withDefault('Finance'), nodes: [...withDefault('Finance').nodes, { ...node('audit', 'service'), name: 'Audit' }] }
    expect(deltaBetween(withDefault('Data team'), grown, []).ownership).toEqual(['the diagram’s default owner changed to "Finance". 2 blocks changed owner'])
  })

  it('separates a default change from simultaneous explicit and group owner edits', () => {
    const owned = (owner: string) => ({
      ...model([
        { ...orders, about: { owner } },
        ledger,
        { ...node('billing', 'group'), name: 'Billing', about: { owner } },
        { ...node('tax', 'service'), parent: 'billing' },
      ]),
      about: { owner },
    })
    expect(deltaBetween(owned('Sales'), owned('Legal'), []).ownership).toEqual([
      'the diagram’s default owner changed to "Legal". 1 block changed owner',
      'group "Billing" changed owner to "Legal". 1 block changed owner',
      'Orders is now owned by "Legal"',
    ])
  })

  it('does not report the first owner of a new group as a change', () => {
    const added = model([{ ...node('new', 'group'), about: { owner: 'Sales' } }])
    expect(deltaBetween(model(), added, []).ownership).toEqual([])
  })

  it('reports 100 existing services inheriting from a new group in one line', () => {
    const services = Array.from({ length: 100 }, (_, index) => node(`service-${index}`, 'service'))
    const payments = { ...node('payments', 'group'), name: 'Payments', about: { owner: 'Finance' } }
    const before = model(services)
    const after = model([
      payments,
      ...services.map((service) => ({ ...service, parent: payments.id })),
      { ...node('new-service', 'service'), parent: payments.id },
    ])

    expect(deltaBetween(before, after, []).ownership).toEqual([
      'group "Payments" is owned by "Finance". 100 blocks changed owner',
    ])
  })

  it('reports an existing block inheriting from a new group independently of the diagram default', () => {
    const next = {
      ...model([{ ...orders, parent: 'new' }, ledger, { ...node('new', 'group'), about: { owner: 'Sales' } }]),
      about: { owner: 'Finance' },
    }
    expect(deltaBetween(withDefault('Finance'), next, []).ownership).toEqual(['Orders is now owned by "Sales"'])
    expect(deltaBetween(withDefault('Data'), next, []).ownership).toEqual([
      'Orders is now owned by "Sales"',
      'the diagram’s default owner changed to "Finance". 1 block changed owner',
    ])
  })

  it('stops at a new nested owner when the outer group also changes', () => {
    const outer = { ...node('outer', 'group'), name: 'Outer', about: { owner: 'Sales' } }
    const before = model([outer, { ...orders, parent: 'outer' }])
    const after = model([
      { ...outer, about: { owner: 'Finance' } },
      { ...node('inner', 'group'), parent: 'outer', about: { owner: 'Legal' } },
      { ...orders, parent: 'inner' },
    ])
    expect(deltaBetween(before, after, []).ownership).toEqual([
      'Orders is now owned by "Legal"',
      'group "Outer" changed owner to "Finance". 0 blocks changed owner',
    ])
  })

  it('keeps a default change with the diagram when an ownerless group is removed', () => {
    const grouped = model([{ ...node('billing', 'group'), name: 'Billing' }, { ...orders, parent: 'billing' }])
    const before = { ...grouped, about: { owner: 'Sales' } }
    const after = { ...removeGroup(before, 'billing', true), about: { owner: 'Finance' } }
    expect(deltaBetween(before, after, []).ownership).toEqual(['the diagram’s default owner changed to "Finance". 1 block changed owner'])
  })

  it('counts a move within the same inherited default only under its source', () => {
    const extra = { ...node('inner', 'group'), parent: 'zone' }
    const before = model([...zone('Sales').nodes, extra])
    const after = model([...zone('Finance').nodes.map((one) => one.id === 'billing' ? { ...one, parent: 'inner' } : one), extra])
    expect(deltaBetween(before, after, []).ownership).toEqual(['group "Zone" changed owner to "Finance". 2 blocks changed owner'])
  })

  it('credits the shared owner source when the new parent also changes owner', () => {
    const a = { ...node('a', 'group'), name: 'A', about: { owner: 'Legal' } }
    const b = { ...node('b', 'group'), name: 'B', about: { owner: 'Sales' } }
    const inner = { ...node('inner', 'group'), name: 'Inner', parent: 'a' }
    const before = model([a, b, inner, { ...orders, parent: 'b' }])
    const after = model([
      a,
      { ...b, about: { owner: 'Finance' } },
      { ...inner, parent: 'b' },
      { ...orders, parent: 'inner' },
    ])
    expect(deltaBetween(before, after, []).ownership).toEqual([
      'group "B" changed owner to "Finance". 1 block changed owner',
      'group "Inner" changed owner to "Finance". 0 blocks changed owner',
    ])
  })

  it('keeps an explicit transfer visible when the same block is renamed', () => {
    const before = { ...model([{ ...orders, about: { owner: 'Sales' } }]), about: { owner: 'Data' } }
    const after = { ...model([{ ...orders, name: 'Checkout', about: { owner: 'Legal' } }]), about: { owner: 'Finance' } }
    const change = deltaBetween(before, after, [])
    expect(change.renames).toEqual([{ from: 'Orders', to: 'Checkout' }])
    expect(change.ownership).toEqual([
      'the diagram’s default owner changed to "Finance". 0 blocks changed owner',
      'Checkout is now owned by "Legal"',
    ])
  })

  it('counts the blocks inside a nested group once, and names only the group that changed its own owner', () => {
    const change = deltaBetween(zone('Sales'), zone('Finance'), [])
    expect(change.ownership).toEqual(['group "Zone" changed owner to "Finance". 2 blocks changed owner'])
  })

  it('looks up owners without scanning the block lists when a group default changes', () => {
    const unrelated = Array.from({ length: 100 }, (_, at) => node(`unrelated-${at}`, 'service'))
    const before = zone('Sales')
    const after = zone('Finance')
    before.nodes = [...before.nodes, ...unrelated]
    after.nodes = [...after.nodes, ...unrelated]
    const beforeFind = vi.spyOn(before.nodes, 'find')
    const afterFind = vi.spyOn(after.nodes, 'find')
    try {
      expect(deltaBetween(before, after, []).ownership).toEqual([
        'group "Zone" changed owner to "Finance". 2 blocks changed owner',
      ])
      expect(beforeFind).not.toHaveBeenCalled()
      expect(afterFind).not.toHaveBeenCalled()
    } finally {
      beforeFind.mockRestore()
      afterFind.mockRestore()
    }
  })

  it('does not count a block inside the nested group that names its own owner, or one that came with the change', () => {
    const extra = [
      { ...node('audit', 'service'), name: 'Audit', parent: 'billing' },
      { ...node('tax', 'service'), name: 'Tax', parent: 'billing', about: { owner: 'Legal' } },
    ]
    const change = deltaBetween(zone('Sales'), { ...zone('Finance'), nodes: [...zone('Finance').nodes, ...extra] }, [])
    expect(change.ownership).toEqual(['group "Zone" changed owner to "Finance". 2 blocks changed owner'])
  })

  it('still says a group that moved under another owner, as its own story', () => {
    const before = { ...zone('Sales'), nodes: [...zone('Sales').nodes, { ...node('other', 'group'), name: 'Other', about: { owner: 'Finance' } }] }
    const after = { ...before, nodes: before.nodes.map((one) => one.id === 'billing' ? { ...one, parent: 'other' } : one) }
    const change = deltaBetween(before, after, [])
    expect(change.ownership).toEqual(['group "Billing" changed owner to "Finance". 1 block changed owner'])
  })

  it('says a group default owner taken away, with the blocks that inherited it', () => {
    const grouped = (owner?: string) => model([
      { ...node('payments', 'group'), name: 'Payments', ...(owner !== undefined ? { about: { owner } } : {}) },
      { ...orders, parent: 'payments' },
      { ...ledger, parent: 'payments' },
    ])
    const change = deltaBetween(grouped('Sales'), grouped(), [])
    expect(change.ownership).toEqual(['group "Payments" no longer has an owner. 2 blocks changed owner'])
  })

  it('says a removed group whose blocks went back to the diagram default', () => {
    const grouped = model([
      { ...node('payments', 'group'), name: 'Payments', about: { owner: 'Sales' } },
      { ...orders, parent: 'payments' },
      { ...ledger, parent: 'payments', about: { owner: 'Data' } },
    ])
    const before = { ...grouped, about: { owner: 'Data team' } }

    // What was inside stays and goes up to the top level, where the diagram's default answers for it.
    const kept = deltaBetween(before, removeGroup(before, 'payments', true), [])
    expect(kept.ownership).toEqual(['group "Payments" was removed. 1 block changed owner'])
    expect(kept.removals).toEqual(['Payments'])

    // Nothing stays to change owner when the blocks go with the group.
    const gone = deltaBetween(before, removeGroup(before, 'payments', false), [])
    expect(gone.ownership).toEqual([])
  })

  it('says a block owner replaced with its new owner', () => {
    const owned = (owner: string) => model([{ ...orders, about: { owner } }])
    const change = deltaBetween(owned('Sales'), owned('Finance'), [])
    expect(change.ownership).toEqual(['Orders is now owned by "Finance"'])
  })

  it.each([{}, 'acme', [null], [{ id: 'acme' }], [{ schemaVersion: 2, id: 'acme', name: 'Acme', version: '1' }], [{ id: 'acme', name: 'Acme', version: '1', checksum: 'x', rules: {} }]])('does not read a baseline whose policies are %j', (policies) => {
    const snapshot = JSON.stringify({ ...JSON.parse(structuralSnapshot(model([orders]))), policies })
    expect(readSnapshot(snapshot)).toBeUndefined()
    expect(deltaSince(snapshot, model([orders]), [])).toMatchObject({ ruleChanges: [] })
  })
})
