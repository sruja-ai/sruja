import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { agentSuggestionOf, planSuggestion } from './agentSuggestion.ts'

const base = model([node('orders', 'service', { instances: 1 }), node('payments', 'service'), node('mail', 'service')], [edge('orders', 'payments', { call: 'sync', interaction: 'call', retries: 1 }, 'pay')])
const suggest = (...operations: unknown[]) => ({ baseRevision: 'sha256:read', patch: { patchVersion: 1, operations }, reason: 'The client retries twice.', source: { file: 'src/pay.ts', line: 12 } })
const retries = suggest({ op: 'update', target: 'connection', id: 'pay', changes: { props: { retries: 2 } } })
const CHANGED = 'You changed this part of the diagram'

describe('planSuggestion', () => {
  it('builds the change against the drawing the agent read', async () => {
    const plan = await planSuggestion(retries, base, base)
    expect(plan.build(new Set([0])).edges[0]?.props.retries).toBe(2)
    expect(plan.reason).toBe('The client retries twice.')
  })

  it('keeps newer work elsewhere in the drawing', async () => {
    const live = model(base.nodes.map((one) => (one.id === 'mail' ? { ...one, name: 'Email' } : one)), base.edges)
    const next = (await planSuggestion(retries, base, live)).build(new Set([0]))
    expect(next.nodes.find((one) => one.id === 'mail')?.name).toBe('Email')
    expect(next.edges[0]?.props.retries).toBe(2)
  })

  it('refuses when what it touches has changed, or the drawing it was made for is not known', async () => {
    const live = model(base.nodes, [edge('orders', 'payments', { call: 'sync', interaction: 'call', retries: 5 }, 'pay')])
    await expect(planSuggestion(retries, base, live)).rejects.toThrow(CHANGED)
    await expect(planSuggestion(retries, base, model(base.nodes, []))).rejects.toThrow(CHANGED)
    await expect(planSuggestion(retries, null, base)).rejects.toThrow(CHANGED)
    // Removing a block removes its connections too, so a new connection to it counts as newer work.
    const connected = model(base.nodes, [...base.edges, edge('orders', 'mail', {}, 'new')])
    await expect(planSuggestion(suggest({ op: 'remove', target: 'block', id: 'mail' }), base, connected)).rejects.toThrow(CHANGED)
  })

  it('refuses a patch that carries anything but blocks and connections', async () => {
    await expect(planSuggestion({ ...retries, patch: { ...retries.patch, decisions: [] } }, base, base)).rejects.toThrow()
  })
})

it('reads a whole suggestion only', () => {
  expect(agentSuggestionOf(retries)).toEqual(retries)
  for (const bad of [null, {}, { ...retries, patch: null }, { ...retries, reason: 1 }, { ...retries, source: {} }]) expect(agentSuggestionOf(bad)).toBeNull()
})
