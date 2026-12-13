import { describe, expect, it } from 'vitest'
import { core } from './core/manifest.ts'
import type { PackManifest } from './types.ts'
import { defaultsOfEdge, defaultsOfNode, fieldsOfEdge, fieldsOfNode, sectionsOfEdge, sectionsOfNode } from './properties.ts'

const CLASS = { value: 'none', label: 'None' }

/** A pack with a block that extends a core block, and properties it adds to every block, to a connection and to services. */
const privacy: PackManifest = {
  id: 'privacy',
  name: 'Privacy',
  version: '1.0.0',
  description: '',
  notice: 'Guidance only.',
  palette: [
    {
      type: 'records',
      label: 'Records',
      icon: 'records',
      colour: '#333333',
      category: 'Data',
      extends: 'database',
      defaults: { sealed: true },
      props: [{ key: 'sealed', label: 'Sealed', type: 'boolean' }],
    },
  ],
  propertyExtensions: [
    { targets: ['node'], props: [{ key: 'dataClass', label: 'Data class', type: 'enum', options: [CLASS], default: 'none' }] },
    { targets: ['service'], props: [{ key: 'owner', label: 'Owner', type: 'text' }] },
    { targets: ['edge'], props: [{ key: 'carries', label: 'Carries', type: 'multienum', options: [CLASS], default: [] }] },
  ],
}
const withPrivacy = [core, privacy]

describe('which properties a block has', () => {
  it('takes the ones of its type, of the block it extends, and of every pack that adds to it', () => {
    const keys = (type: string) => fieldsOfNode(withPrivacy, type).map((field) => field.key)

    expect(keys('service')).toEqual(['instances', 'stateless', 'autoscaling', 'dataClass', 'owner'])
    expect(keys('records')).toEqual(['sealed', 'replicas', 'backups', 'stateful', 'dataClass'])
    expect(keys('database')).toEqual(['replicas', 'backups', 'stateful', 'dataClass'])
  })

  it('gives a type no pack defines only what is added to every block', () => {
    expect(fieldsOfNode(withPrivacy, 'mainframe').map((field) => field.key)).toEqual(['dataClass'])
  })

  it('gives a connection the properties of the packs and the ones added to every connection', () => {
    expect(fieldsOfEdge(withPrivacy).map((field) => field.key)).toEqual(['interaction', 'protocol', 'timeoutMs', 'retries', 'circuitBreaker', 'idempotent', 'carries'])
  })
})

describe('what a property is when nothing is stored', () => {
  it('fills in the defaults of the type, of the block it extends, and of the fields', () => {
    expect(defaultsOfNode(withPrivacy, 'records')).toEqual({ replicas: 1, backups: false, stateful: true, sealed: true, dataClass: 'none' })
    expect(defaultsOfNode(withPrivacy, 'mainframe')).toEqual({ dataClass: 'none' })
    expect(defaultsOfEdge(withPrivacy)).toEqual({ call: 'sync', timeoutMs: null, retries: 0, circuitBreaker: false, carries: [] })
  })

  it('lets a block type set a default that differs from the default on the field', () => {
    const marked = { ...privacy, palette: [{ ...privacy.palette![0]!, defaults: { sealed: false, dataClass: 'sensitiveHealth' } }] }

    expect(defaultsOfNode([core, marked], 'records')).toMatchObject({ sealed: false, dataClass: 'sensitiveHealth' })
  })
})

describe('the sections of the form', () => {
  it('puts the properties of the type first, then one section per pack that adds to it', () => {
    expect(sectionsOfNode(withPrivacy, 'records').map((section) => [section.title, section.fields.map((field) => field.key)])).toEqual([
      ['Properties', ['sealed', 'replicas', 'backups', 'stateful']],
      ['Privacy', ['dataClass']],
    ])
    expect(sectionsOfNode(withPrivacy, 'service').map((section) => section.fields.map((field) => field.key))).toEqual([
      ['instances', 'stateless', 'autoscaling'],
      ['dataClass', 'owner'],
    ])
    // A type no pack defines has only what packs add to every block.
    expect(sectionsOfNode(withPrivacy, 'mainframe').map((section) => section.title)).toEqual(['Privacy'])
  })

  it('leaves out a pack that adds nothing, and carries its notice', () => {
    expect(sectionsOfNode([core], 'service')).toEqual([{ packId: 'core', title: 'Properties', fields: core.palette[0]!.props }])
    expect(sectionsOfNode(withPrivacy, 'mainframe')[0]).toMatchObject({ packId: 'privacy', notice: 'Guidance only.' })
  })

  it('gives a connection what it can say about itself first, then what packs add', () => {
    expect(sectionsOfEdge(withPrivacy).map((section) => [section.title, section.fields.map((field) => field.key)])).toEqual([
      ['What the connection does', ['interaction', 'protocol', 'timeoutMs', 'retries', 'circuitBreaker', 'idempotent']],
      ['Privacy', ['carries']],
    ])
  })

  it('offers a line that depends on something, or implements it, what it does and what packs add, and nothing of how a call is made', () => {
    const line = (interaction: string) => ({ id: 'e', from: 'a', to: 'b', props: { interaction } })
    const keys = (edge: Parameters<typeof sectionsOfEdge>[1]) => sectionsOfEdge(withPrivacy, edge).map((section) => [section.title, section.fields.map((field) => field.key)])

    // Nothing travels along such a line, so there is no timeout, no retries, no breaker, no safe to repeat and no protocol to choose.
    expect(keys(line('depends'))).toEqual([
      ['What the connection does', ['interaction']],
      ['Privacy', ['carries']],
    ])
    expect(keys(line('implements'))).toEqual([
      ['What the connection does', ['interaction']],
      ['Privacy', ['carries']],
    ])
    // Every other line is offered everything, and a form asked for without a line in mind is the whole one.
    expect(keys(line('takes'))).toEqual(sectionsOfEdge(withPrivacy).map((section) => [section.title, section.fields.map((field) => field.key)]))
    expect(keys(line('call'))).toEqual(keys(line('takes')))
  })
})
