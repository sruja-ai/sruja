import { describe, expect, it } from 'vitest'
import { manifest as aws } from '../packs/aws/manifest.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as gcp } from '../packs/gcpDataLake/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { defaultProps } from './defaults.ts'
import type { Props } from './types.ts'
import { blockSummary, withoutUnknown } from './summary.ts'

const props = (type: string, overrides = {}) => ({ ...defaultProps([core], type), ...overrides })

describe('blockSummary', () => {
  it('keeps only stated values on a clean block, including explicit defaults', () => {
    const clean = (type: string, stored: Props) => blockSummary([core], type, stored, { '': { origin: 'inferred' } }, 'stated')
    expect(clean('database', {})).toBe('')
    expect(clean('database', { replicas: 1, backups: false })).toBe('1 replica · no backups')
    expect(clean('cache', { instances: 3 })).toBe('3 instances')
    expect(clean('queue', { deadLetter: false })).toBe('no DLQ')
    expect(clean('externalSystem', {})).toBe('')
    expect(clean('service', { stateless: false })).toBe('stateful')
    expect(clean('service', { instances: 5 })).toBe('5 instances')
  })

  it('sums up a service', () => {
    expect(blockSummary([core], 'service', props('service', { instances: 3 }))).toBe('3 instances · stateless')
    expect(blockSummary([core], 'service', props('service', { stateless: false, autoscaling: true }))).toBe('1 instance · stateful · autoscaling on')
  })

  it('keeps legacy service summaries when autoscaling was stored as off by default', () => {
    const legacy = { instances: 1, stateless: true, autoscaling: false }
    expect(blockSummary([core], 'service', legacy)).toBe('1 instance · stateless')
    expect(blockSummary([core], 'service', legacy, { autoscaling: { origin: 'human', confirmed: true } }))
      .toBe('1 instance · stateless · autoscaling off (confirmed)')
  })

  it('distinguishes missing, explicit, inferred and confirmed settings independently', () => {
    const outline = { type: { origin: 'human', tool: 'outline import' } } as const
    expect(blockSummary([core], 'service', {}, outline)).toBe('Instances unknown · Statefulness unknown')
    expect(blockSummary([core], 'service', { instances: 1 }, outline)).toBe('1 instance · Statefulness unknown')
    expect(blockSummary([core], 'service', { autoscaling: false }, outline)).toBe('Instances unknown · Statefulness unknown · autoscaling off')
    expect(blockSummary([core], 'service', {})).toBe('1 instance (default) · stateless (default)')
    expect(blockSummary([core], 'service', { instances: 1, stateless: true }, {
      instances: { origin: 'inferred' }, stateless: { origin: 'imported', confirmed: true },
    })).toBe('1 instance (inferred) · stateless (confirmed)')
  })

  it('honors legacy evidence on implicit service settings', () => {
    const evidence = { instances: { origin: 'human', confirmedBy: 'Ada' }, stateless: { origin: 'inferred' } } as const
    expect(blockSummary([core], 'service', {}, evidence)).toBe('1 instance (confirmed) · stateless (inferred)')
  })

  it('sums up a database', () => {
    expect(blockSummary([core], 'database', props('database'))).toBe('1 replica · no backups')
    expect(blockSummary([core], 'database', props('database', { replicas: 2, backups: true }))).toBe('2 replicas · backups')
    expect(blockSummary([core], 'database', props('database', { replicas: 2, backups: true, stateful: false }))).toBe('2 replicas · backups · can be made again')
  })

  it.each(['outline import', 'mermaid import', 'deployed file'])('says what a block from an %s never gave is unknown', (tool) => {
    const evidence = { '': { origin: 'imported', tool } } as const
    const said = (type: string, stored = {}) => blockSummary([core], type, stored, evidence)
    expect(said('database')).toBe('Replicas unknown · Backups unknown')
    expect(said('database', { replicas: 1, backups: false })).toBe('1 replica · no backups')
    expect(said('cache', { instances: 2 })).toBe('2 instances · TTL unknown')
    expect(said('queue')).toBe('Consumers unknown · DLQ unknown')
    expect(said('loadBalancer')).toBe('Instances unknown')
    expect(said('fileStore')).toBe('Copies unknown')
  })

  it('keeps what a cloud product declares about itself', () => {
    const evidence = { '': { origin: 'imported', tool: 'deployed file' } } as const
    expect(blockSummary([core, aws], 's3', {}, evidence)).toContain('3 copies')
  })

  it('says a setting only a cloud product has is unknown, since it differs between deployments', () => {
    const evidence = { '': { origin: 'imported', tool: 'deployed file' } } as const
    const bigtable = (stored: Props, from?: typeof evidence) => blockSummary([core, gcp], 'bigtable', stored, from)
    expect(bigtable({}, evidence)).toContain('clusters: unknown')
    expect(bigtable({ replicas: 2 }, evidence)).toContain('clusters: 2')
    expect(bigtable({})).toContain('clusters: 1')
    expect(blockSummary([core, gcp], 'cloudStorage', {}, evidence)).toContain('versioning: unknown')
  })

  it('leaves out that an imported search index can be made again until someone says so', () => {
    const evidence = { '': { origin: 'imported', tool: 'deployed file' } } as const
    expect(blockSummary([core], 'searchIndex', {}, evidence)).toBe('Replicas unknown · Backups unknown')
    expect(blockSummary([core], 'searchIndex', { stateful: false }, evidence)).toContain('can be made again')
  })

  it('sums up a cache', () => {
    expect(blockSummary([core], 'cache', props('cache', { ttlSeconds: 300 }))).toBe('1 instance · TTL 300s')
    expect(blockSummary([core], 'cache', props('cache'))).toBe('1 instance · no TTL')
  })

  it('sums up a queue', () => {
    expect(blockSummary([core], 'queue', props('queue'))).toBe('1 consumer · no DLQ')
    expect(blockSummary([core], 'queue', props('queue', { consumers: 4, deadLetter: true }))).toBe('4 consumers · DLQ')
  })

  it('sums up the remaining types', () => {
    expect(blockSummary([core], 'loadBalancer', props('loadBalancer'))).toBe('2 instances')
    expect(blockSummary([core], 'externalSystem', props('externalSystem'))).toBe('run by others')
    expect(blockSummary([core], 'externalSystem', props('externalSystem', { owned: true }))).toBe('run by us')
  })

  it('says nothing about a type it does not know', () => {
    expect(blockSummary([core], 'mainframe', { cores: 3 })).toBe('')
  })

  it('sums up a pack block as the core block it extends', () => {
    const records: PackManifest = {
      id: 'records',
      name: 'Records',
      version: '1.0.0',
      description: '',
      palette: [{ type: 'records', label: 'Records', icon: 'records', colour: '#333333', category: 'Data', extends: 'database', defaults: {}, props: [] }],
    }

    expect(blockSummary([core, records], 'records', { replicas: 2 })).toBe('2 replicas · no backups')
  })

  it('fills in what a block does not store', () => {
    expect(blockSummary([core], 'database', {})).toBe('1 replica · no backups')
  })
})

it('leaves out only the parts that are unknown', () => {
  expect(withoutUnknown('2 instances · Statefulness unknown')).toBe('2 instances')
  expect(withoutUnknown('Instances unknown · TTL unknown')).toBe('')
  expect(withoutUnknown('3 replicas · backups')).toBe('3 replicas · backups')
})
