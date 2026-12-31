import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { agentSuggestionOf, isPatchStillCurrent, planSuggestion } from './agentSuggestion.ts'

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
    // Removing a block removes its connections too, so a new connection to it counts as newer work.
    const connected = model(base.nodes, [...base.edges, edge('orders', 'mail', {}, 'new')])
    await expect(planSuggestion(suggest({ op: 'remove', target: 'block', id: 'mail' }), base, connected)).rejects.toThrow(CHANGED)
  })

  it('says plainly when the drawing the agent read is no longer known, which is not the person having changed it', async () => {
    // The link forgets a shared drawing after a reload, with nothing edited: that is not newer work.
    await expect(planSuggestion(retries, null, base)).rejects.toThrow('The drawing the agent read is no longer known here. Ask again from the current drawing.')
    await expect(planSuggestion(retries, null, base)).rejects.not.toThrow(CHANGED)
  })

  it('refuses an added connection to a block renamed after the agent read, which the old check let through', async () => {
    // The added id is in neither drawing, so it alone compares equal; its endpoint is what changed.
    const renamed = model(base.nodes.map((one) => (one.id === 'mail' ? { ...one, name: 'Email' } : one)), base.edges)
    const add = suggest({ op: 'add', target: 'connection', value: { id: 'to-mail', from: 'payments', to: 'mail', props: { interaction: 'sends' } } })
    await expect(planSuggestion(add, base, renamed)).rejects.toThrow(CHANGED)
  })

  it('refuses a patch that carries anything but blocks and connections', async () => {
    await expect(planSuggestion({ ...retries, patch: { ...retries.patch, decisions: [] } }, base, base)).rejects.toThrow()
  })
})

describe('isPatchStillCurrent', () => {
  const added = (to: string) => ({ patchVersion: 1, operations: [{ target: 'connection', op: 'add', value: { id: 'e1', from: 'pay', to, props: { interaction: 'sends' } } }] })

  it('an added connection whose endpoint block changed after the agent read is stale', () => {
    const read = model([node('pay', 'service'), node('rpt', 'service')])
    const live = { ...read, nodes: read.nodes.map((one) => (one.id === 'rpt' ? { ...one, name: 'Finance reporting' } : one)) }
    expect(isPatchStillCurrent(read, live, added('rpt'))).toBe(false)
  })

  it('an added connection whose endpoint id was absent when the agent read but exists now is stale', () => {
    const read = model([node('pay', 'service')])
    const live = model([node('pay', 'service'), node('q', 'queue')])
    expect(isPatchStillCurrent(read, live, added('q'))).toBe(false)
  })

  it('keeps an added connection whose two blocks are as the agent read them, in a drawing changed elsewhere, or one the patch adds', () => {
    const read = model([node('pay', 'service'), node('rpt', 'service')])
    const live = { ...read, nodes: [...read.nodes, node('mail', 'service')] }
    expect(isPatchStillCurrent(read, live, added('rpt'))).toBe(true)
    // The queue is in neither drawing until the patch's first operation adds it: that is not newer work.
    const withQueue = { patchVersion: 1, operations: [{ target: 'block', op: 'add', value: { id: 'q', type: 'queue', name: 'Events' } }, ...added('q').operations] }
    expect(isPatchStillCurrent(read, live, withQueue)).toBe(true)
  })

  it('checks both resulting endpoints of a retarget, including the unchanged side, and leaves other connection updates alone', () => {
    const read = model([node('pay', 'service'), node('q', 'queue'), node('rpt', 'service')], [edge('pay', 'rpt', {}, 'e1')])
    const renamedTo = { ...read, nodes: read.nodes.map((one) => (one.id === 'q' ? { ...one, name: 'Ledger events' } : one)) }
    const renamedFrom = { ...read, nodes: read.nodes.map((one) => (one.id === 'pay' ? { ...one, name: 'Billing' } : one)) }
    const retarget = { patchVersion: 1, operations: [{ target: 'connection', op: 'update', id: 'e1', changes: { to: 'q' } }] }
    expect(isPatchStillCurrent(read, renamedTo, retarget)).toBe(false)
    expect(isPatchStillCurrent(read, renamedFrom, retarget)).toBe(false)
    expect(isPatchStillCurrent(read, read, retarget)).toBe(true)
    const retriesOnly = { patchVersion: 1, operations: [{ target: 'connection', op: 'update', id: 'e1', changes: { props: { retries: 2 } } }] }
    expect(isPatchStillCurrent(read, renamedTo, retriesOnly)).toBe(true)
    expect(isPatchStillCurrent(read, renamedFrom, retriesOnly)).toBe(true)
  })

  it('is false for a patch without operations, or with one that is not an object', () => {
    expect(isPatchStillCurrent(base, base, {})).toBe(false)
    expect(isPatchStillCurrent(base, base, { operations: [null] })).toBe(false)
  })
})

it('reads a whole suggestion only', () => {
  expect(agentSuggestionOf(retries)).toEqual(retries)
  for (const bad of [null, {}, { ...retries, patch: null }, { ...retries, reason: 1 }, { ...retries, source: {} }]) expect(agentSuggestionOf(bad)).toBeNull()
})
