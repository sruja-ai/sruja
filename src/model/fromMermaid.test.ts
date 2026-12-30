import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { MERMAID_EXAMPLE, mermaidKinds, systemFromMermaid } from './fromMermaid.ts'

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

  it('records a guessed kind as inferred, and a kind the person chose as given', () => {
    const guessed = systemFromMermaid(['flowchart TD', '  a[Orders API]', '  b[Kafka]'].join('\n'), [core])
    expect(guessed.ok).toBe(true)
    if (!guessed.ok) return
    expect(guessed.model.nodes.map((node) => node.evidence)).toEqual([
      { '': { origin: 'inferred', tool: 'mermaid import' } },
      { '': { origin: 'inferred', tool: 'mermaid import' } },
    ])

    const chosen = systemFromMermaid(['flowchart TD', '  a[Orders API]', '  b[Kafka]'].join('\n'), [core], ['', 'queue'])
    expect(chosen.ok).toBe(true)
    if (!chosen.ok) return
    expect(chosen.model.nodes[1]?.type).toBe('queue')
    expect(chosen.model.nodes[1]?.evidence).toEqual({ type: { origin: 'human', tool: 'mermaid import' } })
  })

  it('says so when the text holds no box, or is not a flowchart at all', () => {
    expect(systemFromMermaid('   \n', [core]).ok).toBe(false)
    expect(systemFromMermaid('Just a sentence about a system.', [core]).ok).toBe(false)
  })

  it('shows an example in what it says of a text with no box, and the example draws as two joined blocks', () => {
    const said = systemFromMermaid('not valid mermaid %%%', [core])

    expect(said.ok).toBe(false)
    if (said.ok) return
    expect(said.trouble).toContain(MERMAID_EXAMPLE)

    const built = systemFromMermaid(MERMAID_EXAMPLE, [core])
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => n.name)).toEqual(['Clinic', 'Lab'])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->svc2'])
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

describe('a flowchart as it is found on other pages', () => {
  /** What a text draws, said short: each block's name and kind, and each connection by name, with its words. */
  const drawn = (text: string) => {
    const built = systemFromMermaid(text, [core])
    if (!built.ok) return built.trouble
    const name = (id: string) => built.model.nodes.find((n) => n.id === id)!.name
    return {
      blocks: built.model.nodes.map((n) => `${n.name}:${n.type}`),
      links: built.model.edges.map((e) => `${name(e.from)}->${name(e.to)}${e.label ? ` (${e.label})` : ''}`),
    }
  }

  /** Only the connections a text draws, or what it says when it draws nothing. */
  const linksOf = (text: string) => {
    const said = drawn(text)
    return typeof said === 'string' ? said : said.links
  }

  it('reads every link a flowchart draws, and never makes a block of two boxes and a link between them', () => {
    for (const link of ['-->', '---', '==>', '===', '-.->', '-.-', '--o', '--x', '---->']) {
      expect(drawn(`A[Web app] ${link} B[Orders API]`), link).toEqual({ blocks: ['Web app:client', 'Orders API:service'], links: ['Web app->Orders API'] })
    }
  })

  it('reads an arrow with a head at both ends as both arrows', () => {
    for (const link of ['<-->', '<==>', '<-.->']) {
      expect(drawn(`A[API] ${link} B[Worker]`), link).toEqual({ blocks: ['API:service', 'Worker:service'], links: ['API->Worker', 'Worker->API'] })
    }
  })

  it('does not draw the return path again when an arrow of its own says it too', () => {
    expect(linksOf(['A[API] <--> B[Worker]', 'B --> A'].join('\n'))).toEqual(['API->Worker', 'Worker->API'])
    expect(linksOf(['A[API] --> B[Worker]', 'B <--> A'].join('\n'))).toEqual(['API->Worker', 'Worker->API'])
  })

  it('keeps the explicit label on the return path of a bidirectional link', () => {
    expect(linksOf('A[API] <--> B[Worker]\nB -->|replies| A')).toEqual(['API->Worker', 'Worker->API (replies)'])
  })

  it('leaves out a piece it cannot read, rather than draw a block nobody named', () => {
    expect(drawn(['A[Web app]', 'A ~~> B[Orders API]', 'A --> C[Cache]'].join('\n'))).toEqual({ blocks: ['Web app:client', 'Cache:cache'], links: ['Web app->Cache'] })
  })

  it('links to each box joined by &', () => {
    expect(drawn('A[Web app] --> B[Orders API] & C[Cache]')).toEqual({
      blocks: ['Web app:client', 'Orders API:service', 'Cache:cache'],
      links: ['Web app->Orders API', 'Web app->Cache'],
    })
  })

  it('reads statements ended by ;, and a whole chart said on one line', () => {
    expect(drawn(['graph TD;', ' A[Web app]-->B[Orders API];', ' B-->C[(Orders DB)];'].join('\n'))).toEqual({
      blocks: ['Web app:client', 'Orders API:service', 'Orders DB:database'],
      links: ['Web app->Orders API', 'Orders API->Orders DB'],
    })
    expect(drawn('graph TD; A-->B; B-->C')).toEqual({ blocks: ['A:service', 'B:service', 'C:service'], links: ['A->B', 'B->C'] })
  })

  it('writes the words said inside a link, or in quotes between pipes, on the connection', () => {
    expect(drawn('A[Web app] -- calls --> B[Orders API]')).toEqual({ blocks: ['Web app:client', 'Orders API:service'], links: ['Web app->Orders API (calls)'] })
    expect(linksOf('A[Orders API] == writes ==> B[Orders DB]')).toEqual(['Orders API->Orders DB (writes)'])
    expect(linksOf('A[Orders API] -. publishes .-> B[Events queue]')).toEqual(['Orders API->Events queue (publishes)'])
    expect(linksOf('A[Web app] -->|"calls (sync)"| B[Orders API]')).toEqual(['Web app->Orders API (calls (sync))'])
  })

  it('writes on the one connection what two arrows the same way say, in the order said', () => {
    expect(linksOf(['A[API] -->|reads| B[DB]', 'A -->|writes| B'].join('\n'))).toEqual(['API->DB (reads; writes)'])
    expect(linksOf(['A[API] -->|writes| B[DB]', 'A -->|reads| B'].join('\n'))).toEqual(['API->DB (writes; reads)'])
  })

  it('does not say an arrow again, and takes a word from an arrow that follows one without it', () => {
    expect(linksOf(['A[API] -->|reads| B[DB]', 'A -->|reads| B'].join('\n'))).toEqual(['API->DB (reads)'])
    expect(linksOf(['A[API] --> B[DB]', 'A --> B'].join('\n'))).toEqual(['API->DB'])
    expect(linksOf(['A[API] --> B[DB]', 'A -->|writes| B'].join('\n'))).toEqual(['API->DB (writes)'])
    expect(linksOf(['A[API] -->|writes| B[DB]', 'A --> B'].join('\n'))).toEqual(['API->DB (writes)'])
  })

  it('says a word only once, even when other words were said between its two arrows', () => {
    expect(linksOf(['A[API] -->|reads| B[DB]', 'A -->|writes| B', 'A -->|reads| B'].join('\n'))).toEqual(['API->DB (reads; writes)'])
    expect(linksOf(['A[API] -->|writes| B[DB]', 'A -->|reads| B', 'A -->|writes| B'].join('\n'))).toEqual(['API->DB (writes; reads)'])
  })

  it('keeps a label with a semicolon whole, and says it once when an arrow repeats it', () => {
    expect(linksOf(['A[API] -->|"step 1; step 2"| B[DB]', 'A -->|"step 1; step 2"| B'].join('\n'))).toEqual(['API->DB (step 1; step 2)'])
  })

  it('keeps what an arrow the other way says apart from the arrows one way', () => {
    expect(linksOf(['A[API] -->|reads| B[DB]', 'A -->|writes| B', 'B -->|acks| A'].join('\n'))).toEqual(['API->DB (reads; writes)', 'DB->API (acks)'])
  })

  it('reads every shape a box is drawn in, without its marks in the name', () => {
    expect(drawn(['U((Users))', 'D[(Postgres)]', 'K{{Kafka}}', 'S>Stripe]', 'P[/Payments service/]', 'R([Redis])', 'U --> S'].join('\n'))).toEqual({
      blocks: ['Users:service', 'Postgres:database', 'Kafka:queue', 'Stripe:externalSystem', 'Payments service:service', 'Redis:cache'],
      links: ['Users->Stripe'],
    })
  })

  it('does not part a label at a link, & or ; said inside it', () => {
    expect(drawn('A["Web & mobile; --> both"] --> B[Orders API]')).toEqual({ blocks: ['Web & mobile; --> both:client', 'Orders API:service'], links: ['Web & mobile; --> both->Orders API'] })
  })

  it('keeps a semicolon said between pipes in the label, and parts statements only at one said outside', () => {
    expect(linksOf('A[API] -->|reads; writes| B[DB]')).toEqual(['API->DB (reads; writes)'])
    expect(linksOf('A[API] --> B[DB]; B[DB] --> C[Cache]')).toEqual(['API->DB', 'DB->Cache'])
  })

  it('reads a circle or cross head before the label said between pipes', () => {
    expect(linksOf('A[API] --o|has| B[DB]')).toEqual(['API->DB (has)'])
    expect(linksOf('A[API] --x|fails| B[DB]')).toEqual(['API->DB (fails)'])
  })

  it('reads a circle or cross head before the next box, not as the words of one longer link', () => {
    expect(drawn('A[Web app] --x B[Orders API] --> C[Cache]')).toEqual({
      blocks: ['Web app:client', 'Orders API:service', 'Cache:cache'],
      links: ['Web app->Orders API', 'Orders API->Cache'],
    })
    expect(drawn('A[Web app] --o B[Orders API] --> C[Cache]')).toEqual({
      blocks: ['Web app:client', 'Orders API:service', 'Cache:cache'],
      links: ['Web app->Orders API', 'Orders API->Cache'],
    })
  })

  it('reads a chain of links said tight against their words', () => {
    expect(drawn('A[Web app] --reads--> B[Orders API] --writes--> C[Orders DB]')).toEqual({
      blocks: ['Web app:client', 'Orders API:service', 'Orders DB:database'],
      links: ['Web app->Orders API (reads)', 'Orders API->Orders DB (writes)'],
    })
  })

  it('reads words said apart from the dashes as a label, even when they start with x or o', () => {
    expect(linksOf('A[API] -- x marks --> B[DB]')).toEqual(['API->DB (x marks)'])
    expect(linksOf('A[API] -- o clock --> B[DB]')).toEqual(['API->DB (o clock)'])
  })

  it('keeps the link after a box whose name holds dashes', () => {
    expect(linksOf('A["run --debug"] --> B[Worker]')).toEqual(['run --debug->Worker'])
    expect(linksOf('A[build--deploy] -->|starts| B[Worker] --> C[Job --once]')).toEqual(['build--deploy->Worker (starts)', 'Worker->Job --once'])
    expect(linksOf('A["a == b"] --reads--> B["c -. d"] ==> C[Cache]')).toEqual(['a == b->c -. d (reads)', 'c -. d->Cache'])
  })

  it('steps over the id said before an edge, and still reads the arrow and its words', () => {
    expect(drawn('A[Orders API] e1@-->|reads| B[Orders DB]')).toEqual({
      blocks: ['Orders API:service', 'Orders DB:database'],
      links: ['Orders API->Orders DB (reads)'],
    })
    expect(linksOf('A[Orders API] e1@--> B[Orders DB]')).toEqual(['Orders API->Orders DB'])
  })

  it('reads the words of a link said without spaces around them', () => {
    expect(linksOf('A[Orders API] --reads--> B[Orders DB]')).toEqual(['Orders API->Orders DB (reads)'])
    expect(linksOf('A[Orders API] -.miss.-> B[Events queue]')).toEqual(['Orders API->Events queue (miss)'])
  })

  it('leaves a line with a pipe never closed out, and reads the lines after it', () => {
    expect(drawn(['A[Orders API] -->|reads', 'B[Orders DB] --> C[Cache]'].join('\n'))).toEqual({
      blocks: ['Orders API:service', 'Orders DB:database', 'Cache:cache'],
      links: ['Orders DB->Cache'],
    })
  })

  it('reads boxes whose names hold hyphens or start with x or o', () => {
    expect(linksOf('x-ray[Legacy] --o|has| o-ring[Gasket]')).toEqual(['Legacy->Gasket (has)'])
    expect(linksOf('x-ray[Legacy] --> o-ring[Gasket]')).toEqual(['Legacy->Gasket'])
  })

  it('reads no return arrow into a left head alone, which a flowchart does not draw', () => {
    // Mermaid's flowchart draws -->, ---, ==>, -.->, --o and --x, and the two-headed o--o, <--> and
    // x--x, but no arrow with only a left head. What a person meant by `A <-- B` is not ours to
    // guess, so it is read like an arrow to the right, as before.
    expect(linksOf('A[API] <--|acks| B[DB]')).toEqual(['API->DB (acks)'])
  })

  it('reads a box with a class put on it', () => {
    expect(linksOf('A[Orders API]:::hot --> B[Orders DB]')).toEqual(['Orders API->Orders DB'])
  })

  it('says so when the text is another kind of Mermaid diagram', () => {
    expect(drawn(['sequenceDiagram', '  Alice->>Bob: Hello'].join('\n'))).toMatch(/Mermaid sequenceDiagram, and only a flowchart/)
    expect(mermaidKinds(['%% a note', 'classDiagram', '  Animal <|-- Duck'].join('\n'))).toEqual([])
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
