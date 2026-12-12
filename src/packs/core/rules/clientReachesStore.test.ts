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
  })

  it('asks about the mobile app that reaches the shared database of the trap drawing', async () => {
    expect(targets(await openedTrap())).toEqual(['e0'])
  })
})
