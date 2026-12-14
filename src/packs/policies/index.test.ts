import { describe, expect, it } from 'vitest'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { asPack } from '../../io/policy.ts'
import { standardPolicies } from './index.ts'

/**
 * The standard policies are JSON files beside the index, read the way an imported file would be.
 * Each is offered only when it reads clean, and each runs with the engine every pack uses (spec 04).
 */

describe('the standard policies', () => {
  const { offered, unreadable } = standardPolicies()

  it('are read clean, with nothing beside them that did not', () => {
    expect(unreadable).toEqual([])
    expect(offered.map((one) => one.policy.id)).toEqual(['dpdp-basics', 'reliability-basics'])
  })

  it('say what they are, and who stands behind them', () => {
    for (const { policy } of offered) {
      expect(policy.maintainer).toBe('sruja')
      expect(policy.description.toLowerCase()).toContain('guidance only')
      expect(policy.rules.length).toBeGreaterThan(0)
    }
  })

  it('run against a diagram without any change to the code', () => {
    const reliability = offered.find((one) => one.policy.id === 'reliability-basics')!
    const asking = model(
      [node('svc1', 'service', { instances: 1 }), node('db1', 'database', { replicas: 1, backups: false })],
      [edge('svc1', 'db1', { interaction: 'read-write' })],
    )

    const asked = runRules(asking, [core, asPack(reliability.policy)]).filter((finding) => finding.packId === 'reliability-basics')

    expect(asked.map((finding) => finding.ruleId)).toEqual(['rel-one-instance', 'rel-no-replica', 'rel-no-timeout', 'rel-no-backups'])
  })

  it('raise nothing on a diagram that answers them', () => {
    const reliability = offered.find((one) => one.policy.id === 'reliability-basics')!
    const answered = model(
      [
        node('svc1', 'service', { instances: 2 }),
        node('db1', 'database', { replicas: 3, backups: true, retentionDays: 365 }),
        node('q1', 'queue', { deadLetter: true }),
      ],
      [edge('svc1', 'db1', { interaction: 'read-write', timeoutMs: 500, call: 'sync' })],
    )

    expect(runRules(answered, [core, asPack(reliability.policy)]).filter((finding) => finding.packId === 'reliability-basics')).toEqual([])
  })
})
