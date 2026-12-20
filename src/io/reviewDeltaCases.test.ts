import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { deltaBetween, deltaSince, readSnapshot, structuralSnapshot } from './reviewDelta.ts'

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
    expect(change.ownership).toHaveLength(1)
    expect(change.ownership[0]).toContain('group "Payments" changed owner to "Finance", which 1 block')
  })

  it('distinguishes relabelling a connection from removing its label', () => {
    const linked = (label?: string) => model([orders, ledger], [{ ...writes, label }])
    expect(deltaBetween(linked(), linked('commit'), []).connections).toEqual(['Orders → Ledger changed now says “commit”'])
    expect(deltaBetween(linked('commit'), linked(), []).connections).toEqual(['Orders → Ledger changed, its words taken away'])
  })
})
