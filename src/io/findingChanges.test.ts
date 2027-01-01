import { expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { askedBy, edge, model, node } from '../testing/fixtures.ts'
import { findingChanges } from './findingChanges.ts'
import { applyPatch } from './proposal.ts'
import { consequences } from './proposedChange.ts'

const packs = [core]

/** Two callers wait different lengths for one service, 1.5 s and 3.5 s. Its call down waits 1 s, `retries` times over. */
function budgetDrawing(retries: number): Model {
  return model([node('hasty', 'service'), node('patient', 'service'), node('svc', 'service'), node('db', 'database')], [
    edge('hasty', 'svc', { call: 'sync', timeoutMs: 1500 }, 'hasty->svc'),
    edge('patient', 'svc', { call: 'sync', timeoutMs: 3500 }, 'patient->svc'),
    edge('svc', 'db', { call: 'sync', timeoutMs: 1000, retries }, 'svc->db'),
  ])
}

it('lists the violated decision finding as settled when the reroute removes the direct read while keeping the permitted write', () => {
  const permitted = access('svc-payments', 'db-payments', 'writes', 'e-write')
  const read = access('svc-reporting', 'db-payments', 'reads', 'e-read')
  const base = withBindings(paymentsDrawing([permitted, read]), [bindingFor()])
  const next = { ...base, edges: base.edges.filter(e => e.id !== read.id) }
  const settled = findingChanges(base, next, packs).settled
  expect(settled.map(f => f.ruleId)).toContain('core-decision-database-access')
  expect(settled.find(f => f.ruleId === 'core-decision-database-access')?.outcome).toBe('violated')
})

it('does not report a bound decision as settled when removing every connection leaves it unresolved', () => {
  const permitted = access('svc-payments', 'db-payments', 'writes', 'e-write')
  const read = access('svc-reporting', 'db-payments', 'reads', 'e-read')
  const base = withBindings(paymentsDrawing([permitted, read]), [bindingFor()])
  const next = { ...base, edges: [] }
  const { settled, added, worsened } = findingChanges(base, next, packs)
  expect(settled.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(added.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(worsened.map(f => f.ruleId)).not.toContain('core-decision-database-access')
})

it('does not report a bound decision as settled when a violating connection is retargeted to another forbidden caller', () => {
  const read = access('svc-reporting', 'db-payments', 'reads', 'e-read')
  const drawing = paymentsDrawing([read])
  const nodes = [...drawing.nodes.map(n => n.id === 'svc-reporting' ? { ...n, props: { ...n.props, instances: 2 } } : n), node('svc-orders', 'service', { instances: 2 })]
  const base = withBindings({ ...drawing, nodes }, [bindingFor()])
  const next = applyPatch(base, { patchVersion: 1, operations: [{ target: 'connection', op: 'update', id: 'e-read', changes: { from: 'svc-orders' } }] })
  const { settled, added, worsened } = findingChanges(base, next, packs)
  expect(settled.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(added.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(worsened.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(settled.map(f => [f.ruleId, f.targetId])).toEqual([])
  expect(consequences(base, next, packs).settled).toBe(0)
})

it('does not list a decision under both Addresses and Trade-off when an identical forbidden read is replaced under a new id', () => {
  const read = access('svc-reporting', 'db-payments', 'reads', 'e-read')
  const base = withBindings(paymentsDrawing([read]), [bindingFor()])
  const next = applyPatch(base, {
    patchVersion: 1,
    operations: [
      { target: 'connection', op: 'remove', id: 'e-read' },
      { target: 'connection', op: 'add', value: { id: 'e-read-copy', from: 'svc-reporting', to: 'db-payments', props: read.props } },
    ],
  })
  const { settled, added, worsened } = findingChanges(base, next, packs)
  expect(settled.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(added.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(worsened.map(f => f.ruleId)).not.toContain('core-decision-database-access')
  expect(settled.map(f => [f.ruleId, f.targetId])).toEqual([])
  expect(consequences(base, next, packs).settled).toBe(0)
})

it('lists an advisory the proposed snapshot raises, which consequences() does not count', () => {
  const base = model([node('pay', 'service'), node('q', 'queue')])
  const next = applyPatch(base, { patchVersion: 1, operations: [{ target: 'connection', op: 'add', value: { id: 'e1', from: 'pay', to: 'q', props: { interaction: 'sends', retries: 2 } } }] })
  expect(findingChanges(base, next, packs).added.map(f => f.ruleId)).toContain('core-retry-not-idempotent')
  expect(consequences(base, next, packs).added).toBe(0)
})

it('a finding made worse is in worsened, not added', () => {
  // With one retry the call can take 2 s: past what the hasty caller waits (1.5 s), within what the patient one does (3.5 s), so it is asked gently.
  const base = budgetDrawing(1)
  expect(askedBy('core-timeout-budget', base)[0]).toMatchObject({ targetId: 'svc->db', severity: 'info', kind: 'advisory' })
  // Raised to three retries it can take 4 s, past every caller: the same question about the same connection is now a proven invariant.
  const next = applyPatch(base, { patchVersion: 1, operations: [{ target: 'connection', op: 'update', id: 'svc->db', changes: { props: { retries: 3 } } }] })
  const { added, worsened } = findingChanges(base, next, packs)
  expect(worsened.map(f => f.ruleId)).toContain('core-timeout-budget')
  expect(added.map(f => f.ruleId)).not.toContain('core-timeout-budget')
  expect(worsened.find(f => f.ruleId === 'core-timeout-budget')).toMatchObject({ targetId: 'svc->db', severity: 'warn', kind: 'invariant', outcome: 'violated' })
})

it('a finding made better is settled, not worsened or added', () => {
  // The same drawing reversed: three retries let the call take 4 s, past every caller, a proven invariant.
  const base = budgetDrawing(3)
  expect(askedBy('core-timeout-budget', base)[0]).toMatchObject({ targetId: 'svc->db', severity: 'warn', kind: 'invariant', outcome: 'violated' })
  // Lowered to one retry it can take 2 s, within what the patient caller waits: the same question is asked gently.
  const next = applyPatch(base, { patchVersion: 1, operations: [{ target: 'connection', op: 'update', id: 'svc->db', changes: { props: { retries: 1 } } }] })
  expect(askedBy('core-timeout-budget', next)[0]).toMatchObject({ severity: 'info', kind: 'advisory' })
  const { settled, added, worsened } = findingChanges(base, next, packs)
  expect(worsened.map(f => f.ruleId)).not.toContain('core-timeout-budget')
  expect(added.map(f => f.ruleId)).not.toContain('core-timeout-budget')
  expect(settled.find(f => f.ruleId === 'core-timeout-budget')).toMatchObject({ targetId: 'svc->db', kind: 'invariant', outcome: 'violated' })
})
