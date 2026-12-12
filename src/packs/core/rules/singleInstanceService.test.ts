import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-single-instance-service'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens when the only instance dies', () => {
    const findings = askedBy(rule, model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 1 })], [edge('lb', 'svc')]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-single-instance-service', 'high', 'svc', 'What happens when this instance dies?'],
    ])
  })

  it('is quiet when there is more than one instance', () => {
    expect(targets(model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 2 })], [edge('lb', 'svc')]))).toEqual([])
  })

  it('is quiet when nothing calls the service', () => {
    expect(targets(model([node('svc', 'service', { instances: 1 })], [edge('svc', 'db')]))).toEqual([])
  })

  it('only asks about services', () => {
    expect(targets(model([node('lb', 'loadBalancer', { instances: 1 }), node('cache', 'cache', { instances: 1 })], [edge('lb', 'cache')]))).toEqual([])
  })

  it('treats a missing instance count as one', () => {
    expect(targets(model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc')]))).toEqual(['svc'])
  })
})
