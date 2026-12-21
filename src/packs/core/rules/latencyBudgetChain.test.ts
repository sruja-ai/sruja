import { describe, expect, it } from 'vitest'
import type { EvidenceRecord } from '../../../model/types.ts'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { mergeFindings, questionKey } from '../../../rules/engine.ts'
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

  it('returns unverified, naming the promise, when a target behind was generated and nobody confirmed it', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence: { latencyTargetMs: { origin: 'generated', tool: 'agent proposal' } } }],
    ))

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ kind: 'invariant', outcome: 'unverified', targetId: 'a->b' })
    expect(findings[0]?.why).toContain('This rests on the promise on b to c, which nobody has confirmed.')
    // The tool is shown beside the value elsewhere; it is not part of this question.
    expect(findings[0]?.why).not.toContain('agent proposal')
  })

  it('proves the broken chain once the promise behind is confirmed', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence: { latencyTargetMs: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'violated']])
    expect(findings[0]?.why).not.toContain('rests on')
  })

  it('returns unverified when the target on the line it asks about is the guess', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [{ ...edge('a', 'b', target(300)), evidence: { latencyTargetMs: { origin: 'generated' } } }, edge('b', 'c', target(500))],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the promise on a to b, which nobody has confirmed.')
  })

  it('reads a guess about the connection as a whole, as an agent proposal is marked', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence: { '': { origin: 'generated', tool: 'agent proposal' } } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the connection from b to c, which nobody has confirmed.')
  })

  it('keeps the saved question key across confirmation', () => {
    const keyOf = (evidence: EvidenceRecord) => {
      const [finding] = askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence }],
      ))
      return questionKey(mergeFindings([finding!])[0]!)
    }

    expect(keyOf({ latencyTargetMs: { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ latencyTargetMs: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
    // A proposal is confirmed as a whole, and the key holds there too.
    expect(keyOf({ '': { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ '': { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
  })
})

describe('the words the question is asked in', () => {
  it('are short and direct, and keep what is asked', () => {
    expect(latencyBudgetChain.question).toBe('What happens if every call behind this takes as long as it promises?')
  })
})
