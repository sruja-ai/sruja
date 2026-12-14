import { describe, expect, it } from 'vitest'
import { askedBy, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-rate-on-one-instance'

describe(rule, () => {
  it('asks what happens when the peak arrives and it has one instance', () => {
    const findings = askedBy(rule, model([node('api', 'service', { requestsPerSecond: 5000, instances: 1 })]))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['high', 'api']])
  })

  it('is asked gently where autoscaling is on, since what it holds itself to is the question', () => {
    const findings = askedBy(rule, model([node('api', 'service', { requestsPerSecond: 5000, instances: 1, autoscaling: true })]))
    expect(findings.map((f) => f.severity)).toEqual(['warn'])
  })

  it('is quiet where the peak is split over copies, or no rate is decided', () => {
    expect(askedBy(rule, model([node('api', 'service', { requestsPerSecond: 5000, instances: 3 })]))).toEqual([])
    expect(askedBy(rule, model([node('api', 'service', { instances: 1 })]))).toEqual([])
  })
})
