import { describe, expect, it } from 'vitest'
import { askedBy, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-availability-on-one-copy'

describe(rule, () => {
  it('asks how a block meets its availability target with one copy', () => {
    const findings = askedBy(rule, model([
      node('db', 'database', { availabilityTarget: 99.9, replicas: 1 }),
      node('api', 'service', { availabilityTarget: 99.95, instances: 1 }),
    ]))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['high', 'db'], ['high', 'api']])
  })

  it('is quiet where copies stand by, or no target is promised', () => {
    expect(askedBy(rule, model([
      node('db', 'database', { availabilityTarget: 99.9, replicas: 3 }),
      node('api', 'service', { instances: 1 }),
    ]))).toEqual([])
  })

  it('asks about the copies of a file store and the consumers of a queue, as well as replicas and instances', () => {
    const findings = askedBy(rule, model([
      node('files', 'fileStore', { availabilityTarget: 99.9, copies: 1 }),
      node('jobs', 'queue', { availabilityTarget: 99.95, consumers: 1 }),
    ]))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['high', 'files'], ['high', 'jobs']])
  })
})
