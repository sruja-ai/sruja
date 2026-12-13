import { describe, expect, it } from 'vitest'
import { core } from '../manifest.ts'
import { manifest as healthcare } from '../../healthcareIndia/manifest.ts'
import { runRules } from '../../../rules/engine.ts'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'

const rule = 'core-client-reaches-store'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what checks a client app that connects straight to a database, or to a cache that it changes', () => {
    const findings = askedBy(
      rule,
      model([node('app', 'client'), node('db', 'database'), node('cache', 'cache')], [edge('app', 'db'), edge('app', 'cache', { interaction: 'read-write' })]),
    )

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-client-reaches-store', 'high', 'app->db', 'What checks what this connection reads and writes here?'],
      ['core-client-reaches-store', 'high', 'app->cache', 'What checks what this connection reads and writes here?'],
    ])
  })

  // Every one of the twenty drawn systems that has such a line has a client fetching pictures, tiles or packages from a cache.
  it('asks nothing of a client app that only reads from a cache, which is how content reaches an app', () => {
    const fetching = model([node('app', 'client'), node('cdn', 'cache')], [edge('app', 'cdn', { interaction: 'reads', protocol: 'http' })])
    // And of one that only says nothing about what the line does, which is how a download is left.
    const unsaid = model([node('app', 'client'), node('cdn', 'cache')], [edge('app', 'cdn', { protocol: 'http' })])

    expect(targets(fetching)).toEqual([])
    expect(targets(unsaid)).toEqual([])
  })

  it('asks of a client app that writes to a cache', () => {
    const writes = model([node('app', 'client'), node('cache', 'cache')], [edge('app', 'cache', { interaction: 'writes' })])

    expect(targets(writes)).toEqual(['app->cache'])
  })

  it('asks it too of a person', () => {
    expect(targets(model([node('analyst', 'user'), node('db', 'database')], [edge('analyst', 'db')]))).toEqual(['analyst->db'])
  })

  // A client may well be meant to upload and download files directly, by an address a service signs for it.
  it('asks gently of a client app that connects straight to a store of files', () => {
    const findings = askedBy(rule, model([node('app', 'client'), node('files', 'fileStore')], [edge('app', 'files', { interaction: 'writes', protocol: 'file' })]))

    expect(findings.map((f) => [f.severity, f.targetId, f.why, f.suggestion])).toEqual([
      [
        'warn',
        'app->files',
        'A client app, or a person, may be meant to upload and download files here directly, by an address a service signs for each one. If that is this, put the question aside. Where any client may write what it likes, nothing checks what is kept.',
        'Have a service decide which files a client may reach, and sign each one for that client alone.',
      ],
    ])
    // A client that only reads from it is asked the same, in the same words.
    const reading = askedBy(rule, model([node('app', 'client'), node('files', 'fileStore')], [edge('app', 'files', { interaction: 'reads' })]))
    expect(reading.map((f) => [f.severity, f.targetId, f.why])).toEqual([
      ['warn', 'app->files', 'A client app, or a person, may be meant to upload and download files here directly, by an address a service signs for each one. If that is this, put the question aside. Where any client may write what it likes, nothing checks what is kept.'],
    ])
  })

  // A dashboard or a report reads a warehouse directly, and that is how it is meant to be.
  it('asks gently of a client app that only reads a database', () => {
    const findings = askedBy(rule, model([node('app', 'client'), node('wh', 'database')], [edge('app', 'wh', { interaction: 'reads' })]))

    expect(findings.map((f) => [f.severity, f.targetId, f.why, f.suggestion])).toEqual([
      [
        'warn',
        'app->wh',
        'A client app that only reads a store may be meant to: a dashboard or a report reads a warehouse directly, and no service needs to stand between them. If that is this, put the question aside. The read still goes around every check a service in front of the store would make, so who may connect, and what each one may read, is for the store alone to keep.',
        'Give this app an account of its own that reads what it needs and nothing else, and let nothing else reach the store.',
      ],
    ])
  })

  // One built from other data, such as an index or scores, keeps nothing that a read could spoil: the question is about who may read.
  it('asks only for information of a client app that only reads a database that can be made again', () => {
    const madeAgain = model([node('app', 'client'), node('scores', 'database', { stateful: false })], [edge('app', 'scores', { interaction: 'reads' })])

    expect(askedBy(rule, madeAgain).map((f) => [f.severity, f.targetId, f.why, f.suggestion])).toEqual([
      [
        'info',
        'app->scores',
        'A client app that only reads a store may be meant to: a dashboard or a report reads a warehouse directly, and no service needs to stand between them. If that is this, put the question aside. This store is built from other data and can be made again, so the question is only about who may read it, and that is still for the store alone to keep.',
        'Give this app an account of its own that reads what it needs and nothing else.',
      ],
    ])
  })

  it('asks firmly of a client app that writes to a database, or whose line does not say what it does', () => {
    const firm = model(
      [node('app', 'client'), node('a', 'database'), node('b', 'database'), node('c', 'database'), node('d', 'database', { stateful: false })],
      [edge('app', 'a', { interaction: 'writes' }), edge('app', 'b', { interaction: 'read-write' }), edge('app', 'c'), edge('app', 'd', { interaction: 'writes' })],
    )

    expect(askedBy(rule, firm).map((f) => [f.severity, f.targetId])).toEqual([
      ['high', 'app->a'],
      ['high', 'app->b'],
      ['high', 'app->c'],
      // A store that can be made again is asked firmly too, where the line writes to it.
      ['high', 'app->d'],
    ])
  })

  // A person reaches a store through some app that is not drawn, and nothing says it only reads.
  it('asks firmly still of a person that only reads a database', () => {
    expect(askedBy(rule, model([node('analyst', 'user'), node('wh', 'database')], [edge('analyst', 'wh', { interaction: 'reads' })])).map((f) => f.severity)).toEqual(['high'])
  })

  it('is quiet when a service stands between the client app and the store', () => {
    expect(targets(model([node('app', 'client'), node('api', 'service'), node('db', 'database')], [edge('app', 'api'), edge('api', 'db')]))).toEqual([])
  })

  it('is quiet of a line from a client app to something that is not a store', () => {
    const inside = model(
      [node('app', 'client'), node('api', 'service'), node('q', 'queue'), node('payments', 'externalSystem')],
      [edge('app', 'api'), edge('app', 'q', { interaction: 'sends' }), edge('app', 'payments')],
    )

    expect(targets(inside)).toEqual([])
  })

  it('is quiet of a line to a store from something inside the system', () => {
    const writes = model([node('api', 'service'), node('nightly', 'job'), node('db', 'database')], [edge('api', 'db'), edge('nightly', 'db', { interaction: 'read-write' })])

    expect(targets(writes)).toEqual([])
  })

  it('asks of a pack\u2019s own kind of store, which is a database', () => {
    const withPack = model([node('app', 'client'), node('records', 'patientRecordStore')], [edge('app', 'records')], [], [
      { id: core.id, version: core.version },
      { id: healthcare.id, version: healthcare.version },
    ])

    expect(runRules(withPack, [core, healthcare]).filter((f) => f.ruleId === rule).map((f) => [f.severity, f.targetId])).toEqual([['high', 'app->records']])

    // Read only by a client app, it is asked as gently as any other store.
    const reading = model([node('app', 'client'), node('records', 'patientRecordStore')], [edge('app', 'records', { interaction: 'reads' })], [], [
      { id: core.id, version: core.version },
      { id: healthcare.id, version: healthcare.version },
    ])
    expect(runRules(reading, [core, healthcare]).filter((f) => f.ruleId === rule).map((f) => [f.severity, f.targetId])).toEqual([['warn', 'app->records']])
  })

  it('asks about the mobile app that reaches the shared database of the trap drawing, firmly, since the line reads and writes', async () => {
    const asked = askedBy(rule, await openedTrap())

    expect(asked.map((f) => [f.severity, f.targetId])).toEqual([['high', 'e0']])
  })
})
