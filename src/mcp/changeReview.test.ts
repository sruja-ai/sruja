import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { validChange } from '../io/hostedDraft.ts'
import { prepareReview } from './changeReview.ts'

const base = model([node('orders', 'service'), node('email', 'service')], [edge('orders', 'email', {}, 'old')])
const change = {
  title: 'Queue receipts', proposal: 'Decouple receipt delivery', baseRevision: 'a'.repeat(43),
  sources: ['orders.ts:15'],
  addBlocks: [{ id: 'events', name: 'Receipts', type: 'queue' }],
  addConnections: [
    { id: 'send', from: 'orders', to: 'events', interaction: 'sends' },
    { id: 'consume', from: 'events', to: 'email', interaction: 'takes' },
  ],
  removeConnections: ['old'],
}

it('preserves the base, matches labels to selected edits and keeps AI facts unconfirmed', async () => {
  expect(validChange(change)).toBe(true)
  const initial = JSON.stringify(base)
  const plan = await prepareReview({ change, base, version: 3, name: 'Checkout' })
  expect(plan.edits[1]).toContain('takes')
  const { next } = await plan.preview(new Set([0, 1]))
  expect(next.edges.map(e => e.id)).toEqual(['old', 'consume'])
  const all = await plan.preview(new Set(plan.edits.keys()))
  const copy = plan.copy(all.next)
  expect(copy.edges.map(e => e.id)).toEqual(['consume', 'send'])
  expect(copy.nodes.find(n => n.id === 'events')?.evidence?.['']?.origin).toBe('generated')
  expect(copy.nodes.at(-1)?.name).toContain('version 3')
  expect(copy.nodes.at(-1)?.name).toContain('orders.ts:15')
  await expect(plan.preview(new Set([1]))).rejects.toThrow()
  expect(JSON.stringify(base)).toBe(initial)
})

it('refuses injected metadata or confirmation in changes', () => {
  for (const fields of [{ decisions: [] }, { baseRevision: 'bad' }, { addBlocks: [{ ...change.addBlocks[0], evidence: {} }] },
    { addConnections: [{ ...change.addConnections[0], props: {} }] }, { sources: [''] }]) {
    expect(validChange({ ...change, ...fields })).toBe(false)
  }
})
