import { describe, expect, it } from 'vitest'
import { askedBy, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-db-no-replica'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens if the primary fails', () => {
    const findings = askedBy(rule, model([node('db', 'database', { replicas: 1 })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-db-no-replica', 'high', 'db', 'What happens if the primary fails?'],
    ])
  })

  it('is quiet when the database has a replica', () => {
    expect(targets(model([node('db', 'database', { replicas: 2 })]))).toEqual([])
  })

  it('only asks about databases', () => {
    expect(targets(model([node('svc', 'service', { instances: 1 }), node('cache', 'cache', { instances: 1 })]))).toEqual([])
  })

  it('treats a missing replica count as one', () => {
    expect(targets(model([node('db', 'database')]))).toEqual(['db'])
  })
})
