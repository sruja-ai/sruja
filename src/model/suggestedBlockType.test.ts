import { describe, expect, it } from 'vitest'
import { manifest as azure } from '../packs/azure/manifest.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { edge } from '../testing/fixtures.ts'
import { kindOfWord } from './fromOutline.ts'
import { suggestedBlockType } from './suggestedBlockType.ts'
import type { ModelEdge } from './types.ts'

const pack = (type: string, label: string): PackManifest => ({
  ...core, id: type, palette: [{ type, label, category: 'Custom', colour: '#123456' }],
})
const types = (name: string, ...edges: ModelEdge[]) =>
  suggestedBlockType(name, [core], { id: 'target', edges })?.choices.map(item => item.type)

describe('type suggestions for a sketch', () => {
  it.each([
    ['Orders DB', 'database'], ['OrdersDB', 'database'], ['PostgreSQL', 'database'], ['SQL Server', 'database'],
    ['Payments API', 'service'], ['PaymentService', 'service'], ['Public API gateway', 'apiGateway'],
    ['session-cache', 'cache'], ['Redis Queue', 'queue'], ['order_queue', 'queue'],
    ['CustomerService', 'service'], ['OpenSearch', 'searchIndex'], ['Order event store', 'eventLog'],
    ['Data lake object store', 'fileStore'], ['BILLING_JOB', 'job'], ['Sign-in identity provider', 'identityProvider'],
  ])('makes a single high-confidence suggestion for %s', (name, type) => {
    expect(suggestedBlockType(name, [core])).toMatchObject({ confidence: 'high', choices: [{ type }] })
  })

  it.each([
    ['Redis', ['cache', 'database']], ['Kafka', ['eventLog', 'queue']],
    ['Payment gateway', ['apiGateway', 'externalSystem']], ['Stripe', ['externalSystem']],
    ['Nightly worker', ['service', 'job']],
  ] as const)('reserves %s for the properties panel', (name, choices) => {
    expect(suggestedBlockType(name, [core])?.confidence).toBe('medium')
    expect(types(name)).toEqual(choices)
  })

  it.each(['', '   ', 'Orders', 'Feedback', 'Approval', 'Webhook', 'Storefront', 'Serverless', 'Edge', 'Fraud Detection',
    'Authentication', 'Events', 'Store', 'Cache / Queue', 'Redis / Kafka', 'Postgres / Queue', 'Event Log or Database', 'Event Log Database', 'constructor', 'Group', 'Note', 'Unclassified',
  ])('stays silent for %s', name => expect(types(name)).toBeUndefined())

  it('leaves outline and Mermaid defaults independent of suggestion confidence', () => {
    expect(kindOfWord('Orders')).toBe('service')
    expect(kindOfWord('Kafka')).toBe('queue')
    expect(kindOfWord('Nightly worker')).toBe('job')
  })

  it('uses only available types and unique, visible labels, including custom and provider-specific types', () => {
    const custom = pack('customLedger', 'Billing ledger')
    expect(suggestedBlockType('BillingLedger', [core, custom])?.choices[0]?.type).toBe('customLedger')
    expect(suggestedBlockType('Billing ledger', [core, custom, pack('other', 'Billing ledger')])).toBeUndefined()
    expect(suggestedBlockType('Orders DB', [custom])).toBeUndefined()
    expect(suggestedBlockType('General', [core])).toBeUndefined()
    expect(suggestedBlockType('Redis', [core, azure])?.choices.map(entry => entry.type)).toEqual(['cache', 'database'])
    expect(suggestedBlockType('Azure Cache for Redis', [core, azure])?.choices[0]?.type).toBe('redis')
    expect(suggestedBlockType('Postgres', [core, azure])?.choices[0]?.type).toBe('database')
  })

  it('uses stated interactions in the right direction, never the presence of an arrow alone', () => {
    const write = edge('api', 'target', { interaction: 'writes' })
    expect(types('Orders', write)).toEqual(['database', 'fileStore'])
    expect(types('Orders', edge('target', 'api', { interaction: 'reads' }))).toBeUndefined()
    expect(types('Orders', edge('api', 'target', { protocol: 'sql' }))).toEqual(['database'])
    expect(types('Orders', edge('api', 'target', { interaction: 'call' }))).toBeUndefined()
    expect(types('Orders', edge('api', 'target', { call: 'async' }))).toBeUndefined()
    const consume = edge('target', 'worker', { interaction: 'takes' })
    expect(types('Orders', consume)).toEqual(['queue', 'eventLog'])
    expect(types('Orders', edge('worker', 'target', { interaction: 'takes' }))).toBeUndefined()
    expect(types('Orders', edge('api', 'target', { interaction: 'sends' }))).toEqual(['queue', 'eventLog'])
    expect(types('Orders', write, consume)).toBeUndefined()
    expect(types('Kafka', write)).toBeUndefined()
    expect(types('Orders DB', consume)).toBeUndefined()
    expect(types('PostgreSQL', edge('api', 'target', { interaction: 'sends' }))).toBeUndefined()
    expect(types('Order queue', edge('api', 'target', { protocol: 'sql' }))).toBeUndefined()
    const context = { id: 'target', edges: [write] }
    expect(suggestedBlockType('Azure Database for PostgreSQL', [core, azure], context)?.choices[0]?.type).toBe('postgres')
    expect(types('Redis', write)).toEqual(['cache', 'database'])
    expect(types('Redis', edge('api', 'target', { protocol: 'sql' }))).toEqual(['database'])
  })
})
