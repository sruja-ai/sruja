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

  it('asks again, as something worth knowing, when the service beside the cache also reads another store', () => {
    const other = node('other', 'database', { replicas: 3 })
    const findings = askedBy(rule, model([svc, db, other, cache], [edge('svc', 'db', { call: 'sync' }), edge('svc', 'other', { call: 'sync' }), edge('svc', 'cache')]))

    expect(findings.map((f) => [f.severity, f.targetId, f.question])).toEqual([
      ['info', 'db', 'What happens at ten times read traffic?'],
      ['info', 'other', 'What happens at ten times read traffic?'],
    ])
    expect(findings.map((f) => [f.why, f.suggestion])).toEqual([
      [
        'Each service that reads this database has a cache beside it, and also reads another store. A cache is usually in front of only some of what a service reads.',
        'Check that the cache takes these reads too. If it does not, put one in front of them, or confirm the database can absorb the expected peak without one.',
      ],
      [
        'Each service that reads this database has a cache beside it, and also reads another store. A cache is usually in front of only some of what a service reads.',
        'Check that the cache takes these reads too. If it does not, put one in front of them, or confirm the database can absorb the expected peak without one.',
      ],
    ])
  })

  it('is quiet when the service beside the cache reads only that one store', () => {
    expect(targets(model([svc, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('svc', 'cache', { interaction: 'reads' })]))).toEqual([])
    // Another service without a cache is asked at the usual strength.
    const other = node('other', 'service')
    expect(askedBy(rule, model([svc, other, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('other', 'db', { call: 'sync' }), edge('svc', 'cache')])).map((f) => [f.severity, f.targetId])).toEqual([['warn', 'db']])
  })

  it('does not count a cache or a queue among the stores a service reads', () => {
    const queue = node('q', 'queue')
    expect(targets(model([svc, db, cache, queue], [edge('svc', 'db', { call: 'sync' }), edge('svc', 'cache'), edge('svc', 'q', { interaction: 'sends' })]))).toEqual([])
  })

  it('asks once per database, however many services read it', () => {
    const other = node('other', 'service')

    expect(targets(model([svc, other, db], [edge('svc', 'db', { call: 'sync' }), edge('other', 'db', { call: 'sync' })]))).toEqual(['db'])
  })
})
