import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { latencyBudgetChain } from './latencyBudgetChain.ts'

const rule = 'core-latency-budget-chain'
const target = (ms: number) => ({ latencyTargetMs: ms })

describe(rule, () => {
  it('asks of a connection whose target is less than the calls behind it promise, and names the longest path', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'externalSystem')],
      [edge('a', 'b', target(800)), edge('b', 'c', target(500)), edge('b', 'd', target(300)), edge('c', 'd', target(400))],
    ))

    expect(findings.map((f) => [f.targetId, f.why])).toEqual([
      ['a->b', 'a is meant to answer in 800 ms, and the calls behind it, one after the other, promise 500, then 400: 900 ms.'],
    ])
  })

  it('is quiet where the promises behind fit inside the target', () => {
    expect(askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'externalSystem')],
      [edge('a', 'b', target(800)), edge('b', 'c', target(300))],
    ))).toEqual([])
  })

  it('adds only the targets that are given, and follows only a call that waits', () => {
    // The hop without a target ends the path: its cost is not guessed, and a message sent is not waited for.
    expect(askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'externalSystem')],
      [edge('a', 'b', target(800)), edge('b', 'c', target(500)), edge('c', 'd', { latencyTargetMs: 900, interaction: 'sends' })],
    ))).toEqual([])
  })
})

describe('the words the question is asked in', () => {
  it('are short and direct, and keep what is asked', () => {
    expect(latencyBudgetChain.question).toBe('What happens if every call behind this takes as long as it promises?')
  })
})
