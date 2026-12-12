import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'

const rule = 'core-load-balancer-one-instance'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens when the only load balancer goes down', () => {
    const findings = askedBy(rule, model([node('lb', 'loadBalancer', { instances: 1 }), node('svc', 'service')], [edge('lb', 'svc')]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([['core-load-balancer-one-instance', 'high', 'lb', 'What happens when this load balancer goes down?']])
  })

  it('is quiet when there is more than one instance', () => {
    expect(targets(model([node('lb', 'loadBalancer', { instances: 2 }), node('svc', 'service')], [edge('lb', 'svc')]))).toEqual([])
    expect(targets(model([node('lb', 'loadBalancer', { instances: 4 }), node('svc', 'service')], [edge('lb', 'svc')]))).toEqual([])
  })

  // Two is what a load balancer starts with, so one is a choice. Nothing stored means two.
  it('is quiet where the number of instances was left as it comes', () => {
    expect(targets(model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc')]))).toEqual([])
  })

  it('leaves a load balancer that nothing is joined to alone', () => {
    expect(targets(model([node('lb', 'loadBalancer', { instances: 1 })]))).toEqual([])
  })

  it('asks of one that only something comes to', () => {
    expect(targets(model([node('lb', 'loadBalancer', { instances: 1 }), node('app', 'client')], [edge('app', 'lb')]))).toEqual(['lb'])
  })

  it('only asks about load balancers', () => {
    // A service on one instance is asked by its own rule.
    expect(targets(model([node('svc', 'service', { instances: 1 }), node('db', 'database')], [edge('svc', 'db')]))).toEqual([])
  })

  it('asks about the single load balancer of the trap drawing', async () => {
    expect(targets(await openedTrap())).toEqual(['lb'])
  })
})
