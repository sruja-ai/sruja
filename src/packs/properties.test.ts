import { describe, expect, it } from 'vitest'
import { core } from './core/manifest.ts'
import type { PackManifest } from './types.ts'
import { defaultsOfEdge, defaultsOfNode, fieldsOfEdge, fieldsOfNode, sectionKeyOf, sectionsOfEdge, sectionsOfNode } from './properties.ts'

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

    expect(keys('service')).toEqual(['instances', 'stateless', 'autoscaling', 'requestsPerSecond', 'availabilityTarget', 'access', 'dataClass', 'owner'])
    expect(keys('records')).toEqual(['sealed', 'replicas', 'backups', 'stateful', 'dataSizeGb', 'availabilityTarget', 'access', 'tenancy', 'dataClass'])
    expect(keys('database')).toEqual(['replicas', 'backups', 'stateful', 'dataSizeGb', 'availabilityTarget', 'access', 'tenancy', 'dataClass'])
  })

  it('gives a type no pack defines only what is added to every block', () => {
    expect(fieldsOfNode(withPrivacy, 'mainframe').map((field) => field.key)).toEqual(['dataClass'])
  })

  it('gives a connection the properties of the packs and the ones added to every connection', () => {
    expect(fieldsOfEdge(withPrivacy).map((field) => field.key)).toEqual(['interaction', 'protocol', 'timeoutMs', 'latencyTargetMs', 'retries', 'circuitBreaker', 'idempotent', 'carries'])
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
      ['Properties', ['sealed', 'replicas', 'backups', 'stateful', 'access', 'tenancy']],
      ['Numbers', ['dataSizeGb', 'availabilityTarget']],
      ['Privacy', ['dataClass']],
    ])
    expect(sectionsOfNode(withPrivacy, 'service').map((section) => section.fields.map((field) => field.key))).toEqual([
      ['instances', 'stateless', 'autoscaling', 'access'],
      ['requestsPerSecond', 'availabilityTarget'],
      ['dataClass', 'owner'],
    ])
    // A type no pack defines has only what packs add to every block.
    expect(sectionsOfNode(withPrivacy, 'mainframe').map((section) => section.title)).toEqual(['Privacy'])
  })

  it('leaves out a pack that adds nothing, and carries its notice', () => {
    const sections = sectionsOfNode([core], 'service')
    expect(sections.map((section) => section.title)).toEqual(['Properties', 'Numbers'])
    const serviceProps = core.palette.find((entry) => entry.type === 'service')!.props ?? []
    expect(sections[0]!.fields).toEqual(serviceProps.filter((field) => field.section === undefined))
    expect(sections[1]!.fields).toEqual(serviceProps.filter((field) => field.section === 'Numbers'))
    expect(sectionsOfNode(withPrivacy, 'mainframe')[0]).toMatchObject({ packId: 'privacy', notice: 'Guidance only.' })
  })

  it('gives a connection what it can say about itself first, then what packs add', () => {
    expect(sectionsOfEdge(withPrivacy).map((section) => [section.title, section.fields.map((field) => field.key)])).toEqual([
      ['What the connection does', ['interaction', 'protocol', 'timeoutMs', 'retries', 'circuitBreaker', 'idempotent']],
      ['Numbers', ['latencyTargetMs']],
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
    // A line that only sends or takes, or one a person uses, waits for nothing: nothing about waiting is decided on it. How it is
    // carried and whether arriving twice does the same are said of the messages themselves, and stay.
    const nothingAboutWaiting = [
      ['What the connection does', ['interaction', 'protocol', 'idempotent']],
      ['Privacy', ['carries']],
    ]
    expect(keys(line('takes'))).toEqual(nothingAboutWaiting)
    expect(keys(line('sends'))).toEqual(nothingAboutWaiting)
    expect(keys(line('uses'))).toEqual(nothingAboutWaiting)
    // A stream is asked how long it may send nothing, and how fast it is meant to be, and not about retries or a breaker.
    expect(keys(line('stream'))).toEqual([
      ['What the connection does', ['interaction', 'protocol', 'timeoutMs', 'idempotent']],
      ['Numbers', ['latencyTargetMs']],
      ['Privacy', ['carries']],
    ])
    // A call that waits is offered everything, and a form asked for without a line in mind is the whole one.
    expect(keys(line('call'))).toEqual(sectionsOfEdge(withPrivacy).map((section) => [section.title, section.fields.map((field) => field.key)]))
  })
})

// The inspector draws one section per entry of its list, and keys each by what sectionKeyOf says. Core puts its own
// fields and the numbers a block is sized with in two sections of the same pack, so a key of the pack alone names two
// sections alike, and React warns of two children with the same key every time the panel is drawn.
describe('sectionKeyOf', () => {
  it('tells the sections of every kind of block apart, including the two core gives a sized block', () => {
    for (const entry of core.palette) {
      const keys = sectionsOfNode([core], entry.type).map(sectionKeyOf)
      expect(keys, `sections of ${entry.type}`).toEqual([...new Set(keys)])
    }
    for (const entry of core.palette) {
      const keys = sectionsOfEdge([core], { props: {}, from: entry.type, to: entry.type }).map(sectionKeyOf)
      expect(keys, `connection sections beside ${entry.type}`).toEqual([...new Set(keys)])
    }
  })
})
