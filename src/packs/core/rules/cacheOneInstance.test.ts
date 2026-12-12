import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-cache-one-instance'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens when the cache is lost, as something worth knowing, of one instance in use', () => {
    const findings = askedBy(rule, model([node('svc', 'service'), node('cache', 'cache')], [edge('svc', 'cache', { interaction: 'reads' })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-cache-one-instance', 'info', 'cache', 'What happens when this cache is lost?'],
    ])
  })

  it('is quiet with more than one instance', () => {
    expect(targets(model([node('svc', 'service'), node('cache', 'cache', { instances: 3 })], [edge('svc', 'cache', { interaction: 'reads' })]))).toEqual([])
  })

  it('leaves a cache that nothing is joined to alone', () => {
    expect(targets(model([node('svc', 'service'), node('cache', 'cache')], []))).toEqual([])
  })

  it('only asks about caches: a service with one instance has its own question', () => {
    expect(targets(model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 1 })], [edge('lb', 'svc')]))).toEqual([])
  })
})
