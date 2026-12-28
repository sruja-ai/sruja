import { describe, expect, it } from 'vitest'
import incident from '../../docs/examples/checkout-incident.json?raw'
import fixed from '../../docs/examples/checkout-fixed.json?raw'
import type { ModelEdge } from '../model/types.ts'
import { connectedCalls, slowDependencyOf, withinDeadline } from './slowDependency.ts'

function edge(props: ModelEdge['props']): ModelEdge {
  return { id: 'e1', from: 'a', to: 'b', props }
}

describe('slowDependencyOf', () => {
  it('checks only the Orders to Payments hop in the checkout incident and its repair', () => {
    function paymentHop(text: string) {
      const { edges } = JSON.parse(text) as { edges: ModelEdge[] }
      return slowDependencyOf(edges.find(item => item.id === 'e2')!)
    }
    expect(paymentHop(incident)).toMatchObject({ status: 'known', attempts: 3, totalTimeoutOnlyMs: 3000 })
    expect(paymentHop(fixed)).toMatchObject({ status: 'known', attempts: 1, totalTimeoutOnlyMs: 1000 })
  })

  it('checks the total before rejecting a fractional timeout near the safe limit', () => {
    expect(slowDependencyOf(edge({ timeoutMs: 1.5, retries: 5_000_000_000_000_000 - 1 }))).toMatchObject({
      status: 'known',
      totalTimeoutOnlyMs: 7_500_000_000_000_000,
    })
  })

  it('adds the retries to the first try: 3 retries at 30 s are 4 attempts and 120 s when every attempt times out', () => {
    expect(slowDependencyOf(edge({ timeoutMs: 30_000, retries: 3 }))).toEqual({
      status: 'known',
      attempts: 4,
      perAttemptTimeoutMs: 30_000,
      totalTimeoutOnlyMs: 120_000,
    })
  })

  it('counts one attempt when nothing retries: 0 retries at 30 s wait 30 s in all', () => {
    expect(slowDependencyOf(edge({ timeoutMs: 30_000, retries: 0 }))).toEqual({
      status: 'known',
      attempts: 1,
      perAttemptTimeoutMs: 30_000,
      totalTimeoutOnlyMs: 30_000,
    })
  })

  it('keeps missing retries distinct from an explicit zero', () => {
    const unknown = { status: 'unknown', attempts: null, reason: 'retries-missing' }
    expect(slowDependencyOf(edge({ timeoutMs: 30_000 }))).toEqual(unknown)
    expect(slowDependencyOf(edge({ timeoutMs: 30_000, retries: null }))).toEqual(unknown)
  })

  it('leaves the wait unknown while no timeout has been chosen, and still says how many tries there are', () => {
    expect(slowDependencyOf(edge({ retries: 3 }))).toEqual({ status: 'unknown', attempts: 4, reason: 'timeout-missing' })
  })

  it('says when there is no timeout on purpose: a 0 timeout is a choice to wait, not a wait of 0 ms', () => {
    expect(slowDependencyOf(edge({ timeoutMs: 0, retries: 3 }))).toEqual({ status: 'no-timeout', attempts: 4 })
  })

  it('leaves the wait unknown for a timeout that is not a number', () => {
    expect(slowDependencyOf(edge({ timeoutMs: '30 seconds', retries: 0 }))).toEqual({
      status: 'unknown',
      attempts: 1,
      reason: 'timeout-invalid',
    })
    expect(slowDependencyOf(edge({ timeoutMs: true, retries: 0 }))).toEqual({ status: 'unknown', attempts: 1, reason: 'timeout-invalid' })
  })

  it('leaves the wait unknown for a negative or endless timeout', () => {
    for (const timeoutMs of [-1_000, Number.POSITIVE_INFINITY, Number.NaN]) {
      expect(slowDependencyOf(edge({ timeoutMs, retries: 0 }))).toEqual({ status: 'unknown', attempts: 1, reason: 'timeout-invalid' })
    }
  })

  it('leaves everything unknown for retries that are not a whole count', () => {
    for (const retries of [-1, 1.5, 'three', true]) {
      expect(slowDependencyOf(edge({ timeoutMs: 30_000, retries }))).toEqual({ status: 'unknown', attempts: null, reason: 'retries-invalid' })
    }
  })

  it('says nothing for a call whose caller does not wait for an answer', () => {
    expect(slowDependencyOf(edge({ interaction: 'sends', timeoutMs: 30_000, retries: 3 }))).toEqual({
      status: 'unsupported',
      reason: 'async',
    })
  })

  it('reads an old file that says only that the caller does not wait as async', () => {
    expect(slowDependencyOf(edge({ call: 'async', timeoutMs: 30_000, retries: 3 }))).toEqual({
      status: 'unsupported',
      reason: 'async',
    })
  })

  it('says nothing while whether the caller waits has been left unspecified', () => {
    expect(slowDependencyOf(edge({ interaction: 'unspecified', timeoutMs: 30_000, retries: 3 }))).toEqual({
      status: 'unsupported',
      reason: 'unspecified',
    })
  })

  it('does not invent a count past the largest number a count can say exactly', () => {
    expect(slowDependencyOf(edge({ timeoutMs: 1_000, retries: Number.MAX_SAFE_INTEGER }))).toEqual({
      status: 'unknown',
      attempts: null,
      reason: 'overflow',
    })
  })

  it('does not multiply past the largest exact number: the count is kept, the total is not', () => {
    expect(slowDependencyOf(edge({ timeoutMs: 3_100_000_000_000_000, retries: 2 }))).toEqual({
      status: 'unknown',
      attempts: 3,
      reason: 'overflow',
    })
  })

  it('keeps the largest exact wait as it is', () => {
    const max = Number.MAX_SAFE_INTEGER
    expect(slowDependencyOf(edge({ timeoutMs: max, retries: 0 }))).toEqual({
      status: 'known',
      attempts: 1,
      perAttemptTimeoutMs: max,
      totalTimeoutOnlyMs: max,
    })
  })
})

describe('slow response boundaries', () => {
  const props = { timeoutMs: 30_000, retries: 3 }
  const selected = edge(props)
  it('stops partway through a retry, at an exact boundary, or before the first call', () => {
    const trace = slowDependencyOf(selected)
    if (trace.status !== 'known') throw new Error('Expected the four-attempt example')
    expect(withinDeadline(trace, 45_000)).toEqual({ elapsed: 45_000, attempts: 2, stopped: true })
    expect(withinDeadline(trace, 30_000)).toEqual({ elapsed: 30_000, attempts: 1, stopped: true })
    expect(withinDeadline(trace, 0)).toEqual({ elapsed: 0, attempts: 0, stopped: true })
    expect(withinDeadline(trace, null)).toEqual({ elapsed: 120_000, attempts: 4, stopped: false })
    expect(withinDeadline(trace, 120_000).stopped).toBe(false)
  })

  it('does not reinterpret conflicting imported properties', () => {
    expect(slowDependencyOf(edge({ ...props, timeoutUnit: 'ticks' }))).toEqual({ status: 'unsupported', reason: 'units' })
    expect(slowDependencyOf(edge({ ...props, retrySemantics: 'includes-first' }))).toEqual({ status: 'unsupported', reason: 'semantics' })
    expect(slowDependencyOf(edge({ ...props, deadlineMs: 'soon' }))).toEqual({ status: 'unsupported', reason: 'deadline' })
  })

  it('keeps nested checkout attempts separate from the selected wait', () => {
    const { edges } = JSON.parse(incident) as { edges: ModelEdge[] }
    const payments = edges.find(item => item.id === 'e2')!
    const before = structuredClone(edges)
    const callers = connectedCalls(payments, edges, 'callers')
    expect(callers.hops.map(h => h.edge.id)).toEqual(['e1', 'buy'])
    expect(callers.hops[0]?.result).toMatchObject({ attempts: 3, totalTimeoutOnlyMs: 12000 })
    expect(connectedCalls(payments, edges, 'callees').hops.map(h => h.edge.id)).toEqual(['auth', 'record'])
    expect(edges).toEqual(before)
  })

  it('stops at a loop, an async boundary, missing data or another deadline', () => {
    const next = { id: 'next', from: 'b', to: 'c', props }
    const back = { ...next, id: 'back', from: 'c', to: 'a' }
    const walk = (first: ModelEdge) => connectedCalls(selected, [selected, first, back], 'callees').hops
    expect(walk(next).map(h => h.loop)).toEqual([false, true])
    const boundaries: ModelEdge['props'][] = [{ interaction: 'sends' }, { timeoutMs: null }, { deadlineMs: 500 }]
    for (const override of boundaries) {
      expect(walk({ ...next, props: { ...props, ...override } })).toHaveLength(1)
    }
  })

  it('bounds long traces and distinguishes a shared destination from a cycle', () => {
    const edges = Array.from({ length: 100 }, (_, i) => ({ id: String(i), from: i ? String(i - 1) : 'b', to: String(i), props }))
    const result = connectedCalls(selected, [...edges, { ...selected, from: 'b', to: '1' }], 'callees')
    expect(result.truncated).toBe(true)
    expect(result.hops).toHaveLength(12)
    const joined = connectedCalls(selected, [...edges.slice(0, 2), { ...selected, from: 'b', to: '1' }], 'callees')
    expect(joined.hops.map(h => h.loop)).toEqual([false, false, false])
  })
})
