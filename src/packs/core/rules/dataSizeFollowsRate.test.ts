import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { dataSizeFollowsRate } from './dataSizeFollowsRate.ts'

const rule = 'core-data-size-follows-rate'

const writes = { interaction: 'writes' }

describe(rule, () => {
  it('asks how much data a store holds in time, where a block with a decided rate writes it', () => {
    const findings = askedBy(rule, model(
      [node('api', 'service', { requestsPerSecond: 1000 }), node('db', 'database')],
      [edge('api', 'db', writes)],
    ))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['warn', 'db']])
  })

  it('is quiet once the size is said, or where the writer has no rate decided', () => {
    expect(askedBy(rule, model(
      [node('api', 'service', { requestsPerSecond: 1000 }), node('db', 'database', { dataSizeGb: 250 })],
      [edge('api', 'db', writes)],
    ))).toEqual([])
    expect(askedBy(rule, model(
      [node('api', 'service'), node('db', 'database')],
      [edge('api', 'db', writes)],
    ))).toEqual([])
  })
})

describe('the words the question is asked in', () => {
  it('are short and direct, and keep what is asked', () => {
    expect(dataSizeFollowsRate.question).toBe('How much data does this hold over time?')
  })
})
