import { describe, expect, it } from 'vitest'
import { askedBy, edge, model } from '../../../testing/fixtures.ts'

const rule = 'core-retry-without-breaker'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens when retries pile onto a struggling dependency', () => {
    const findings = askedBy(rule, model([], [edge('svc', 'ext', { retries: 3, circuitBreaker: false })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-retry-without-breaker', 'warn', 'svc->ext', 'What happens when retries pile onto a struggling dependency?'],
    ])
  })

  it('is quiet when there are no retries', () => {
    expect(targets(model([], [edge('svc', 'ext', { retries: 0, circuitBreaker: false })]))).toEqual([])
  })

  it('is quiet when a circuit breaker protects the retries', () => {
    expect(targets(model([], [edge('svc', 'ext', { retries: 3, circuitBreaker: true })]))).toEqual([])
  })

  it('treats a missing retry count as none', () => {
    expect(targets(model([], [edge('svc', 'ext', {})]))).toEqual([])
  })
})
