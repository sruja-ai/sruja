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

  /*
   * A store built from other data loses nothing when it is lost: it is made again. With one replica it is asked about
   * gently, for the time the system goes without it and not for data that is gone.
   */
  it('asks gently about a store that can be made again, for the time the system goes without it', () => {
    const findings = askedBy(rule, model([node('index', 'database', { replicas: 1, stateful: false })]))

    expect(findings.map((f) => [f.severity, f.targetId, f.question, f.why, f.suggestion])).toEqual([
      [
        'warn',
        'index',
        'What happens if the primary fails?',
        'A single-replica database has nothing to fail over to. Until it is made again from what it was built from, whatever depends on it goes without it.',
        'Add a replica, or be sure it can be made again quickly enough that going without it for that long is acceptable.',
      ],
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
