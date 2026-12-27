import { describe, expect, it } from 'vitest'
import incident from '../../docs/examples/checkout-incident.json?raw'
import fixed from '../../docs/examples/checkout-fixed.json?raw'
import type { ModelEdge } from '../model/types.ts'
import { slowDependencyOf } from './slowDependency.ts'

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
