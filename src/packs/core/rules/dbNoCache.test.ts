import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-db-no-cache'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

const svc = node('svc', 'service')
const db = node('db', 'database', { replicas: 3 })
const cache = node('cache', 'cache')

describe(rule, () => {
  it('asks what happens at ten times read traffic', () => {
    const findings = askedBy(rule, model([svc, db], [edge('svc', 'db', { call: 'sync' })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-db-no-cache', 'warn', 'db', 'What happens at ten times read traffic?'],
    ])
  })

  it('is quiet when the service has a cache, whichever way round the link goes', () => {
    expect(targets(model([svc, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('svc', 'cache')]))).toEqual([])
    expect(targets(model([svc, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('cache', 'svc')]))).toEqual([])
  })

  it('is quiet when the read is asynchronous', () => {
    expect(targets(model([svc, db], [edge('svc', 'db', { call: 'async' })]))).toEqual([])
  })

  it('is quiet when the connection only writes: that is no read', () => {
    expect(targets(model([svc, db], [edge('svc', 'db', { interaction: 'writes' })]))).toEqual([])
    // A call may read, so it is asked about until the connection says it only writes.
    expect(targets(model([svc, db], [edge('svc', 'db', { interaction: 'call' })]))).toEqual(['db'])
    expect(targets(model([svc, db], [edge('svc', 'db', { interaction: 'reads' })]))).toEqual(['db'])
    expect(targets(model([svc, db], [edge('svc', 'db', { interaction: 'read-write' })]))).toEqual(['db'])
  })

  it('is quiet when the caller is not a service', () => {
    expect(targets(model([node('lb', 'loadBalancer'), db], [edge('lb', 'db', { call: 'sync' })]))).toEqual([])
  })

  it('still asks when only some of the reading services have a cache', () => {
    const other = node('other', 'service')

    expect(targets(model([svc, other, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('other', 'db', { call: 'sync' }), edge('svc', 'cache')]))).toEqual(['db'])
  })

  it('asks once per database, however many services read it', () => {
    const other = node('other', 'service')

    expect(targets(model([svc, other, db], [edge('svc', 'db', { call: 'sync' }), edge('other', 'db', { call: 'sync' })]))).toEqual(['db'])
  })
})
