import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { callOf, interactionOf } from './connections.ts'
import { kindOfWord, outlineKinds, systemFromOutline } from './fromOutline.ts'
import { addConnection, updateConnection } from './ops.ts'
import { askedBy, coreFindings, model, node } from '../testing/fixtures.ts'
import type { Model } from './types.ts'

/**
 * A system described in words, as a starter drawing: the lines of an outline, each deeper line the
 * thing its line hands its work to. The kinds are guessed from the words, so "Orders DB" is a store
 * and "Order events" a queue, and what cannot be guessed is a service. The review then has a
 * drawing to ask about (story 1: the first design is already stronger).
 */
describe('the kind of a thing, from its name', () => {
  it('knows the words the trade uses', () => {
    expect(kindOfWord('Orders DB')).toBe('database')
    expect(kindOfWord('Postgres')).toBe('database')
    expect(kindOfWord('Session cache')).toBe('cache')
    expect(kindOfWord('Redis')).toBe('cache')
    expect(kindOfWord('Order events')).toBe('queue')
    expect(kindOfWord('Kafka')).toBe('queue')
    expect(kindOfWord('Load balancer')).toBe('loadBalancer')
    expect(kindOfWord('Blob storage')).toBe('fileStore')
    expect(kindOfWord('Customer app')).toBe('client')
    expect(kindOfWord('The customer')).toBe('user')
    expect(kindOfWord('Nightly batch')).toBe('job')
    expect(kindOfWord('Email provider')).toBe('externalSystem')
    expect(kindOfWord('Orders API')).toBe('service')
  })
})

describe('a kind said by the person, not guessed', () => {
  it('is used instead of the guess, one line at a time', () => {
    const built = systemFromOutline(['Orders API', '  Stripe', '  Orders DB'].join('\n'), [core], ['service', 'queue'])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    // The queue stands where Stripe was guessed: the person looked at it and said otherwise.
    expect(built.model.nodes.map((n) => n.type)).toEqual(['service', 'queue', 'database'])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->queue1', 'svc1->db1'])
  })

  it('keeps the guess where the person said nothing', () => {
    const built = systemFromOutline(['API gateway', '  Orders API'].join('\n'), [core], ['', ''])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => n.type)).toEqual(['apiGateway', 'service'])
  })
})

describe('what the sheet shows before anything is drawn', () => {
  it('lists each thing a line names, with how deep it sits and the kind guessed for it', () => {
    expect(outlineKinds(['API gateway', '  Payments service', '    Stripe'].join('\n'))).toEqual([
      { name: 'API gateway', kind: 'apiGateway', depth: 0 },
      { name: 'Payments service', kind: 'service', depth: 1 },
      { name: 'Stripe', kind: 'externalSystem', depth: 2 },
    ])
  })

  it('says nothing for a line that says nothing', () => {
    expect(outlineKinds('  \nOrders DB\n- Redis')).toEqual([
      { name: 'Orders DB', kind: 'database', depth: 0 },
      { name: 'Redis', kind: 'cache', depth: 1 },
    ])
  })
})

describe('a system from an outline', () => {
  it('connects each deeper line to the line above it, and names the kinds from the words', () => {
    const text = [
      'Load balancer',
      '  Orders API',
      '    Orders DB',
      '    Session cache',
      '    Order events',
      '      Nightly batch',
    ].join('\n')

    const built = systemFromOutline(text, [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => `${n.id}:${n.type}`)).toEqual([
      'lb1:loadBalancer',
      'svc1:service',
      'db1:database',
      'cache1:cache',
      'queue1:queue',
      'job1:job',
    ])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual([
      'lb1->svc1',
      'svc1->db1',
      'svc1->cache1',
      'svc1->queue1',
      'queue1->job1',
    ])
  })

  it('records a guessed kind as inferred, and a kind the person chose as given', () => {
    const guessed = systemFromOutline('Orders API\n  Kafka', [core])
    expect(guessed.ok).toBe(true)
    if (!guessed.ok) return
    expect(guessed.model.nodes.map((node) => node.evidence)).toEqual([
      { '': { origin: 'inferred', tool: 'outline import' } },
      { '': { origin: 'inferred', tool: 'outline import' } },
    ])

    // The sheet's overrides are the person's own choice of kind, so nothing about them is a guess.
    const chosen = systemFromOutline('Orders API\n  Kafka', [core], ['', 'queue'])
    expect(chosen.ok).toBe(true)
    if (!chosen.ok) return
    expect(chosen.model.nodes[1]?.type).toBe('queue')
    expect(chosen.model.nodes[1]?.evidence).toEqual({ type: { origin: 'human', tool: 'outline import' } })
  })

  it('starts a fresh flow at a line as deep as its line above, and reads bullets and tabs as depth too', () => {
    const text = ['Web app', '- Orders API', '  - Orders DB', 'Billing app', '  Billing DB'].join('\n')

    const built = systemFromOutline(text, [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    // Two flows of their own: the web app's, and billing's.
    // The ids come from the same table the rest of the app reads, so an app of the outline is app1.
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['app1->svc1', 'svc1->db1', 'app2->db2'])
    expect(built.model.nodes.map((n) => n.type)).toEqual(['client', 'service', 'database', 'client', 'database'])
  })

  it('gives two things of the same words their own names, and keeps the drawing valid', () => {
    const text = ['Orders API', '  Orders DB', '  Orders DB'].join('\n')

    const built = systemFromOutline(text, [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.model.nodes.map((n) => n.name)).toEqual(['Orders API', 'Orders DB', 'Orders DB (2)'])
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->db1', 'svc1->db2'])
  })

  it('says so when the outline says nothing', () => {
    expect(systemFromOutline('   \n', [core]).ok).toBe(false)
  })
})

describe('what a fresh line says, before anyone has said', () => {
  const described = (kind: string, name: string) => systemFromOutline(['Checkout API', `  ${name}`].join('\n'), [core], ['', kind])

  it('says of a service handing work to a queue what a line drawn by hand says', () => {
    const built = described('', 'Kafka')
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const drawn = addConnection(model([node('svc', 'service'), node('queue', 'queue')]), 'svc', 'queue', [core])
    const said = built.model.edges[0]
    expect(interactionOf(said!)).toBe('sends')
    expect(callOf(said!)).toBe('async')
    expect(said?.props).toEqual(drawn.edges.find((edge) => edge.to === 'queue')?.props)
  })

  it('says a service reads the cache it keeps its answers in, as a hand-drawn line does', () => {
    const built = described('', 'Redis')
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const drawn = addConnection(model([node('svc', 'service'), node('cache', 'cache')]), 'svc', 'cache', [core])
    const said = built.model.edges[0]
    expect(interactionOf(said!)).toBe('reads')
    expect(said?.props).toEqual(drawn.edges.find((edge) => edge.to === 'cache')?.props)
  })

  it('leaves a line to a store saying only a call, until the person says what it does', () => {
    // A name alone cannot establish a write: the outline must not decide one, any more than a hand-drawn line does.
    const built = described('', 'Payments DB')
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const drawn = addConnection(model([node('svc', 'service'), node('db', 'database')]), 'svc', 'db', [core])
    const said = built.model.edges[0]
    expect(interactionOf(said!)).toBe('call')
    expect(said?.props).toEqual(drawn.edges.find((edge) => edge.to === 'db')?.props)
  })

  it('keeps a line to the outside a call that waits', () => {
    const built = described('', 'Stripe')
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const drawn = addConnection(model([node('svc', 'service'), node('ext', 'externalSystem')]), 'svc', 'ext', [core])
    const said = built.model.edges[0]
    expect(interactionOf(said!)).toBe('call')
    expect(callOf(said!)).toBe('sync')
    expect(said?.props).toEqual(drawn.edges.find((edge) => edge.to === 'ext')?.props)
  })
})

describe('what the review asks of a described system', () => {
  const checkout = ['Checkout API', '  Payments DB', '  Redis', '  Stripe', '  Kafka'].join('\n')

  it('asks what it would ask of the same blocks joined by hand', () => {
    const built = systemFromOutline(checkout, [core])
    expect(built.ok).toBe(true)
    if (!built.ok) return
    let drawn = model([node('api', 'service'), node('db', 'database'), node('cache', 'cache'), node('ext', 'externalSystem'), node('queue', 'queue')])
    for (const to of ['db', 'cache', 'ext', 'queue']) drawn = addConnection(drawn, 'api', to, [core])
    // What was asked, of what kind of thing: the ids of the two drawings differ, the questions and their targets do not.
    // The outline records its guessed kinds as inferred (roadmap #195), which the hand-drawn system has no reason to be
    // asked; that one question is counted on its own below, and every other must agree.
    const asked = (m: Model) =>
      coreFindings(m)
        .filter((f) => f.ruleId !== 'core-unconfirmed-evidence')
        .map((f) => `${f.ruleId}@${m.nodes.find((n) => n.id === f.targetId)?.type ?? 'connection'}`)
        .sort()
    expect(asked(built.model)).toEqual(asked(drawn))
    expect(askedBy('core-unconfirmed-evidence', built.model)).toHaveLength(built.model.nodes.length)
  })

  it('asks the dual-write question once the person says the store line writes, and not while it is unset or reads', () => {
    const built = systemFromOutline(['Checkout API', '  Payments DB', '  Kafka'].join('\n'), [core])
    expect(built.ok).toBe(true)
    if (!built.ok) return
    // The outline alone decides nothing about the store, so the question waits.
    expect(askedBy('core-dual-write', built.model)).toEqual([])
    const writes = updateConnection(built.model, 'svc1->db1', { interaction: 'writes' })
    expect(askedBy('core-dual-write', writes).map((f) => f.targetId)).toEqual(['svc1'])
    const reads = updateConnection(built.model, 'svc1->db1', { interaction: 'reads' })
    expect(askedBy('core-dual-write', reads)).toEqual([])
  })
})

describe('a name that holds part of a word', () => {
  it('is not taken for the kind the letters spell', () => {
    // "Feedback service" holds the letters db, and "Mapping service" the letters app; neither is a store or an app.
    expect(kindOfWord('Feedback service')).toBe('service')
    expect(kindOfWord('Mapping service')).toBe('service')
    expect(kindOfWord('Registration service')).toBe('service')
  })

  it('still hears the kinds a whole word names, and a word that begins with one', () => {
    expect(kindOfWord('Orders database')).toBe('database')
    expect(kindOfWord('DB backups')).toBe('database')
    expect(kindOfWord('The app')).toBe('client')
    // "Webapp" would begin like "web", but a three-letter word is only heard whole: write "Web app".
    expect(kindOfWord('Webapp')).toBe('service')
    expect(kindOfWord('Web app')).toBe('client')
    expect(kindOfWord('PostgreSQL')).toBe('database')
    expect(kindOfWord('Image cache')).toBe('cache')
    expect(kindOfWord('Load balancer')).toBe('loadBalancer')
    expect(kindOfWord('Payment provider')).toBe('externalSystem')
  })
})

describe('a word that only begins like a keyword', () => {
  it('is not taken for the kind, unless the keyword is long enough to be meant', () => {
    expect(kindOfWord('Approval service')).toBe('service')
    expect(kindOfWord('Webhook handler')).toBe('service')
    // A long keyword may begin a word: PostgreSQL is a database, queues are queues.
    expect(kindOfWord('PostgreSQL cluster')).toBe('database')
    expect(kindOfWord('Three queues')).toBe('queue')
  })
})

describe('the word a name ends on is the thing it names', () => {
  it('keeps a thing that does the work of the system ours, whatever else the name says', () => {
    // The head noun is heard first: "Payments service" is ours though it takes payment, "Email
    // worker" ours though it sends email, and a service in front of Stripe is still ours to draw.
    expect(kindOfWord('Payments service')).toBe('service')
    expect(kindOfWord('Notification service')).toBe('service')
    expect(kindOfWord('Email worker')).toBe('service')
    expect(kindOfWord('Stripe service')).toBe('service')
    expect(kindOfWord('Third-party API')).toBe('service')
    expect(kindOfWord('Auth server')).toBe('service')
    expect(kindOfWord('Orders backend')).toBe('service')
    // A handler for PostgreSQL is our code; the database is what it works on.
    expect(kindOfWord('PostgreSQL handler')).toBe('service')
  })

  it('makes a worker that also says when it runs a job', () => {
    expect(kindOfWord('Nightly worker')).toBe('job')
    expect(kindOfWord('Cron worker')).toBe('job')
    expect(kindOfWord('Email worker')).toBe('service')
  })

  it('hears the head noun when the name puts it in the plural', () => {
    expect(kindOfWord('Payment services')).toBe('service')
    expect(kindOfWord('Order handlers')).toBe('service')
  })
})

describe('the kinds of the trade that were never guessed before', () => {
  it('knows a gateway of requests, and no longer takes gateway for the balancer', () => {
    expect(kindOfWord('API gateway')).toBe('apiGateway')
    expect(kindOfWord('Gateway')).toBe('apiGateway')
    expect(kindOfWord('Load balancer')).toBe('loadBalancer')
  })

  it('knows a store that search looks up', () => {
    expect(kindOfWord('Elasticsearch')).toBe('searchIndex')
    expect(kindOfWord('OpenSearch')).toBe('searchIndex')
    expect(kindOfWord('Search index')).toBe('searchIndex')
    expect(kindOfWord('Solr')).toBe('searchIndex')
    expect(kindOfWord('Algolia')).toBe('searchIndex')
    expect(kindOfWord('Search service')).toBe('service')
  })

  it('knows a network that hands out the same pages', () => {
    expect(kindOfWord('CDN')).toBe('cdn')
    expect(kindOfWord('CloudFront')).toBe('cdn')
    expect(kindOfWord('Akamai')).toBe('cdn')
    expect(kindOfWord('Fastly')).toBe('cdn')
  })

  it('knows a log of what happened, and keeps Kafka the bus of the system', () => {
    expect(kindOfWord('Event log')).toBe('eventLog')
    expect(kindOfWord('Kinesis')).toBe('eventLog')
    expect(kindOfWord('Event store')).toBe('eventLog')
    expect(kindOfWord('Kafka')).toBe('queue')
  })

  it('knows the ones that say who a caller is', () => {
    expect(kindOfWord('Auth0')).toBe('identityProvider')
    expect(kindOfWord('Okta')).toBe('identityProvider')
    expect(kindOfWord('Cognito')).toBe('identityProvider')
    expect(kindOfWord('Keycloak')).toBe('identityProvider')
    expect(kindOfWord('Identity provider')).toBe('identityProvider')
    expect(kindOfWord('IdP')).toBe('identityProvider')
    expect(kindOfWord('SSO')).toBe('identityProvider')
  })

  it('knows more of the stores by name', () => {
    expect(kindOfWord('Mongo')).toBe('database')
    expect(kindOfWord('MongoDB')).toBe('database')
    expect(kindOfWord('Cassandra')).toBe('database')
    expect(kindOfWord('Spanner')).toBe('database')
    expect(kindOfWord('BigQuery')).toBe('database')
    expect(kindOfWord('Snowflake')).toBe('database')
  })

  it('keeps the outside for the words that say someone else runs it', () => {
    expect(kindOfWord('Stripe')).toBe('externalSystem')
    expect(kindOfWord('Twilio')).toBe('externalSystem')
    expect(kindOfWord('SendGrid')).toBe('externalSystem')
    expect(kindOfWord('Mailgun')).toBe('externalSystem')
    expect(kindOfWord('PayPal')).toBe('externalSystem')
    expect(kindOfWord('Adyen')).toBe('externalSystem')
    expect(kindOfWord('Third-party check')).toBe('externalSystem')
  })
})

describe('the outline the site is judged by', () => {
  it('guesses each kind of it right, and gives the ids the palette would give', () => {
    const text = [
      'Mobile app',
      '  API gateway',
      '    Auth service',
      '    Postgres',
      '    Payments service',
      '      Stripe',
      '    Email worker',
      '  Kafka',
      'Search service',
      '  Elasticsearch',
      'Redis',
    ].join('\n')

    const built = systemFromOutline(text, [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    // A kind that extends another borrows its prefix, the way the palette does: a gateway is a
    // service to the ids, a search index a store, a log of events a queue.
    expect(built.model.nodes.map((n) => `${n.id}:${n.type}`)).toEqual([
      'app1:client',
      'svc1:apiGateway',
      'svc2:service',
      'db1:database',
      'svc3:service',
      'ext1:externalSystem',
      'svc4:service',
      'queue1:queue',
      'svc5:service',
      'db2:searchIndex',
      'cache1:cache',
    ])
  })
})
