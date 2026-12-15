import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { mermaidKinds, systemFromMermaid } from './fromMermaid.ts'

/*
 * A flowchart from another team's page, in Mermaid's words, becomes a starter drawing: its boxes are
 * blocks of the kinds the same words name in an outline, its arrows are connections, and the sheet
 * shows what was guessed before anything is drawn.
 */

describe('a drawing from a Mermaid flowchart', () => {
  it('makes blocks of its boxes and connections of its arrows', () => {
    const built = systemFromMermaid(['flowchart TD', '  api[Orders API]', '  db[Orders DB]', '  api --> db'].join('\n'), [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => `${n.id}:${n.type}:${n.name}`)).toEqual(['svc1:service:Orders API', 'db1:database:Orders DB'])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->db1'])
  })

  it('names the kinds by the same words an outline is named by', () => {
    const built = systemFromMermaid(
      ['flowchart LR', '  app[Mobile app]', '  gate[API gateway]', '  pay[Payments service]', '  who[Auth0]', '  find[Elasticsearch]', '  gate --> pay', '  who --> gate', '  find --- pay'].join('\n'),
      [core],
    )

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => `${n.name}:${n.type}`)).toEqual([
      'Mobile app:client',
      'API gateway:apiGateway',
      'Payments service:service',
      'Auth0:identityProvider',
      'Elasticsearch:searchIndex',
    ])
    // The gateway is the first of the service family, the payment service the second; who says who
    // you are, and the search index borrows the store's prefix.
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->svc2', 'ext1->svc1', 'db1->svc2'])
  })

  it('reads the other shapes a box is drawn with, and strips the marks around a label', () => {
    const built = systemFromMermaid(['flowchart TD', '  cache(Redis)', '  gate{Rate limiter}', '  plain', '  quoted["Twilio (SMS)"]'].join('\n'), [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => `${n.name}:${n.type}`)).toEqual(['Redis:cache', 'Rate limiter:service', 'plain:service', 'Twilio (SMS):externalSystem'])
  })

  it('reads the shapes drawn of two marks, and leaves none of them on the name', () => {
    // A cylinder is how a store is drawn, a stadium how a service is: the shapes teams use most.
    const built = systemFromMermaid(['flowchart TD', '  db[(Postgres)]', '  api([Orders API])', '  start((Begin))', '  sub[[Orders backend]]'].join('\n'), [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => `${n.name}:${n.type}`)).toEqual(['Postgres:database', 'Orders API:service', 'Begin:service', 'Orders backend:service'])
  })

  it('writes what an arrow says on the connection', () => {
    const built = systemFromMermaid(['flowchart TD', '  a[Orders API]', '  b[Orders DB]', '  a -->|reads and writes| b'].join('\n'), [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.edges.map((e) => e.label)).toEqual(['reads and writes'])
  })

  it('follows a chain of arrows, and keeps one block for an id said twice', () => {
    const built = systemFromMermaid(['flowchart TD', '  a[Web app]', '  a --> b[Orders API]', '  b --> c[Queue]', '  c --> b'].join('\n'), [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => n.name)).toEqual(['Web app', 'Orders API', 'Queue'])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['app1->svc1', 'svc1->queue1', 'queue1->svc1'])
  })

  it('draws kinds confirmed in the sheet, line by line, and the guess where nothing was said', () => {
    const built = systemFromMermaid(['flowchart TD', '  a[Payments service]', '  b[Stripe]', '  a --> b'].join('\n'), [core], ['queue', ''])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => n.type)).toEqual(['queue', 'externalSystem'])
  })

  it('says so when the text holds no box, or is not a flowchart at all', () => {
    expect(systemFromMermaid('   \n', [core]).ok).toBe(false)
    expect(systemFromMermaid('Just a sentence about a system.', [core]).ok).toBe(false)
  })

  it('leaves out what it cannot read, and keeps what it can', () => {
    const built = systemFromMermaid(
      ['flowchart TD', '  classDef red fill:#f99;', '  a[Orders API]', '  class a red', '  subgraph zone', '  b[Orders DB]', '  end', '  a --> b'].join('\n'),
      [core],
    )

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => n.name)).toEqual(['Orders API', 'Orders DB'])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->db1'])
  })
})

describe('what the sheet shows for a flowchart', () => {
  it('lists each box in the order it is said, with the kind guessed for it', () => {
    expect(mermaidKinds(['flowchart TD', '  gate[API gateway]', '  pay[Payments service]'].join('\n'))).toEqual([
      { name: 'API gateway', kind: 'apiGateway', depth: 0 },
      { name: 'Payments service', kind: 'service', depth: 0 },
    ])
  })
})
