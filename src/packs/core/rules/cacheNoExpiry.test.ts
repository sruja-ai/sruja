import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-cache-no-expiry'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks when the data behind the cache changes, of a cache in use with no time to live', () => {
    const findings = askedBy(rule, model([node('svc', 'service'), node('cache', 'cache')], [edge('svc', 'cache', { interaction: 'reads' })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-cache-no-expiry', 'warn', 'cache', 'What happens when the data behind this cache changes?'],
    ])
  })

  it('is quiet when entries expire', () => {
    expect(targets(model([node('svc', 'service'), node('cache', 'cache', { ttlSeconds: 600 })], [edge('svc', 'cache', { interaction: 'reads' })]))).toEqual([])
  })

  it('leaves a cache that nothing is joined to alone', () => {
    expect(targets(model([node('svc', 'service'), node('cache', 'cache')], []))).toEqual([])
  })

  it('counts a cache as in use whichever way round the line goes', () => {
    expect(targets(model([node('svc', 'service'), node('cache', 'cache')], [edge('cache', 'svc')]))).toEqual(['cache'])
  })
})
