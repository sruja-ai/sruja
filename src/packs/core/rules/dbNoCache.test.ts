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

  /*
   * A cache beside a service is not taken to be in front of what it reads: of the stores in twenty real drawings whose
   * question this silenced, three in four had a cache beside the reader that took none of their reads. So the question
   * stays, as something worth knowing.
   */
  it('asks gently when the service has a cache beside it, whichever way round the link goes', () => {
    const asked = (link: ReturnType<typeof edge>) => askedBy(rule, model([svc, db, cache], [edge('svc', 'db', { call: 'sync' }), link]))

    expect(asked(edge('svc', 'cache')).map((f) => [f.severity, f.targetId])).toEqual([['info', 'db']])
    expect(asked(edge('cache', 'svc')).map((f) => [f.severity, f.targetId])).toEqual([['info', 'db']])
  })

  it('asks of a store of files that a service reads, as of a database', () => {
    const files = node('files', 'fileStore', { copies: 3 })
    const asks = (store: ReturnType<typeof node>, interaction: string) =>
      askedBy(rule, model([svc, store], [edge('svc', store.id, { interaction })])).map((f) => [f.severity, f.targetId])

    expect(asks(files, 'reads')).toEqual([['warn', 'files']])
    expect(asks(files, 'call')).toEqual([['warn', 'files']])
    expect(asks(files, 'read-write')).toEqual([['warn', 'files']])
    // A file store only written to is no read, as with a database.
    expect(asks(files, 'writes')).toEqual([])
  })

  it('does not ask of a file store that only a job, a cache or a system run by someone else reads', () => {
    const files = node('files', 'fileStore', { copies: 3 })
    const job = node('nightly', 'job')
    const cdn = node('cdn', 'externalSystem')
    const other = node('edge', 'cache')

    expect(targets(model([job, files], [edge('nightly', 'files', { interaction: 'reads' })]))).toEqual([])
    expect(targets(model([cdn, files], [edge('cdn', 'files', { interaction: 'reads' })]))).toEqual([])
    expect(targets(model([other, files], [edge('edge', 'files', { interaction: 'reads' })]))).toEqual([])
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

  it('says, when it asks gently, that nothing shows which reads the cache beside the service takes', () => {
    const findings = askedBy(rule, model([svc, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('svc', 'cache')]))

    expect(findings.map((f) => [f.severity, f.why, f.suggestion])).toEqual([
      [
        'info',
        'Each service that reads this store has a cache beside it. Nothing in the diagram says which of its reads that cache takes: a cache beside a service is often there for something else.',
        'Check that the cache takes these reads. If it does not, put one in front of them, or confirm the store can absorb the expected peak without one.',
      ],
    ])
  })

  it('is asked at the usual strength when another service without a cache reads it too', () => {
    const other = node('other', 'service')

    expect(askedBy(rule, model([svc, other, db, cache], [edge('svc', 'db', { call: 'sync' }), edge('other', 'db', { call: 'sync' }), edge('svc', 'cache')])).map((f) => [f.severity, f.targetId])).toEqual([['warn', 'db']])
  })

  it('does not count a cache or a queue among the stores a service reads', () => {
    const queue = node('q', 'queue')
    const asks = askedBy(rule, model([svc, db, cache, queue], [edge('svc', 'db', { call: 'sync' }), edge('svc', 'cache'), edge('svc', 'q', { interaction: 'sends' })]))

    expect(asks.map((f) => [f.severity, f.targetId])).toEqual([['info', 'db']])
  })

  it('asks once per database, however many services read it', () => {
    const other = node('other', 'service')

    expect(targets(model([svc, other, db], [edge('svc', 'db', { call: 'sync' }), edge('other', 'db', { call: 'sync' })]))).toEqual(['db'])
  })
})
