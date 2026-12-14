import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { kindOfWord, systemFromOutline } from './fromOutline.ts'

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

  it('starts a fresh flow at a line as deep as its line above, and reads bullets and tabs as depth too', () => {
    const text = ['Web app', '- Orders API', '  - Orders DB', 'Billing app', '  Billing DB'].join('\n')

    const built = systemFromOutline(text, [core])

    expect(built.ok).toBe(true)
    if (!built.ok) return
    // Two flows of their own: the web app's, and billing's.
    expect(built.model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['client1->svc1', 'svc1->db1', 'client2->db2'])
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
    expect(kindOfWord('PostgreSQL handler')).toBe('database')
    expect(kindOfWord('Three queues')).toBe('queue')
  })
})
