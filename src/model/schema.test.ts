import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import published from './schema.json'
import { buildModelSchema } from './schema.ts'

const schema = buildModelSchema([core])

/** A pack with a block that extends a core block, and properties it adds to every block and connection. */
const privacy: PackManifest = {
  id: 'privacy',
  name: 'Privacy',
  version: '1.0.0',
  description: '',
  palette: [
    {
      type: 'records',
      label: 'Records',
      icon: 'records',
      colour: '#333333',
      category: 'Data',
      extends: 'database',
      defaults: {},
      props: [{ key: 'sealed', label: 'Sealed', type: 'boolean' }],
    },
  ],
  propertyExtensions: [
    {
      targets: ['node'],
      props: [
        { key: 'dataClass', label: 'Data class', type: 'enum', options: [{ value: 'none', label: 'None' }, { value: 'personal', label: 'Personal' }] },
        { key: 'retentionDays', label: 'Retention', type: 'number', min: 1, step: 1, nullable: true },
      ],
    },
    {
      targets: ['edge'],
      props: [
        { key: 'dataCarried', label: 'Data carried', type: 'multienum', options: [{ value: 'none', label: 'None' }, { value: 'personal', label: 'Personal' }] },
        { key: 'purpose', label: 'Purpose', type: 'text' },
      ],
    },
  ],
}
const withPrivacy = buildModelSchema([core, privacy])

describe('buildModelSchema', () => {
  it('describes a diagram: a version, its level, blocks and connections, with positions, dismissals and packs', () => {
    expect(schema.type).toBe('object')
    expect(schema.required).toEqual(['version', 'nodes', 'edges'])
    expect(Object.keys(schema.properties)).toEqual(['version', 'level', 'nodes', 'edges', 'layout', 'edgeLayout', 'dismissed', 'dismissalNotes', 'blocks', 'blockSources', 'blockShapes', 'comments', 'challenge', 'checked', 'about', 'responsibilities', 'overview', 'reviewBaseline', 'deployed', 'resourceMatches', 'linkedSystems', 'decisions', 'concerns', 'externalLinks', 'enabledRules', 'policies', 'decisionBindings', 'policyRecords', 'layers', 'flows', 'packs'])
  })

  it('lists each further pack by id, and by version when it is known', () => {
    expect(schema.properties.packs.items).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['id'],
      properties: { id: { type: 'string', minLength: 1 }, version: { type: 'string' } },
    })
  })

  it('types the properties a pack adds to every block and to every connection', () => {
    expect(withPrivacy.$defs['props-service'].properties.dataClass).toEqual({ type: 'string', enum: ['none', 'personal'] })
    expect(withPrivacy.$defs['props-database'].properties.retentionDays).toEqual({ type: ['integer', 'null'], minimum: 1 })
    expect(withPrivacy.$defs['props-connection'].properties.dataCarried).toEqual({ type: 'array', items: { type: 'string', enum: ['none', 'personal'] } })
    expect(withPrivacy.$defs['props-connection'].properties.purpose).toEqual({ type: 'string' })
  })

  it('gives a pack block the properties of the block it extends, and its own', () => {
    const properties = withPrivacy.$defs['props-records'].properties

    expect(properties.replicas).toEqual({ type: 'integer', minimum: 1 })
    expect(properties.sealed).toEqual({ type: 'boolean' })
    expect(properties.dataClass).toEqual({ type: 'string', enum: ['none', 'personal'] })
  })

  it('names the block types of every active pack, so a reader knows what a type is', () => {
    expect(withPrivacy.$defs.block.properties.type.description).toContain('records')
  })

  it('takes the type of each property from the field that defines it', () => {
    expect(schema.$defs['props-service'].properties.instances).toEqual({ type: 'integer', minimum: 1 })
    expect(schema.$defs['props-service'].properties.stateless).toEqual({ type: 'boolean' })
    expect(schema.$defs['props-cache'].properties.ttlSeconds).toEqual({ type: ['integer', 'null'], minimum: 1 })
    // Whether the caller waits is kept in the file beside what a connection does, for a version that reads only it.
    expect(schema.$defs['props-connection'].properties.call).toMatchObject({ type: 'string', enum: ['sync', 'async'] })
    expect(schema.$defs['props-connection'].properties.interaction).toEqual({ type: 'string', enum: ['call', 'sends', 'takes', 'reads', 'writes', 'read-write', 'stream', 'uses', 'depends', 'implements', 'unspecified'] })
    expect(schema.$defs['props-connection'].properties.protocol).toEqual({ type: 'string', enum: ['', 'http', 'grpc', 'websocket', 'udp', 'sql', 'file', 'other'] })
    expect(schema.$defs['props-connection'].properties.timeoutMs).toEqual({ type: ['number', 'null'], minimum: 0 })
  })

  it('only types the properties that belong to the block type', () => {
    expect(schema.$defs['props-service'].properties).not.toHaveProperty('replicas')
    expect(schema.$defs['props-database'].properties).toHaveProperty('replicas')
  })

  it('does not reject a block type or a property that no pack defines', () => {
    expect(schema.$defs.block.properties.type).not.toHaveProperty('enum')
    expect(schema.$defs['props-service'].additionalProperties).toBe(true)
  })

  it('names the block types that are known, for a reader', () => {
    expect(schema.$defs.block.properties.type.description).toContain('database')
  })

  it('says a block can carry named views beside the diagram it opens (#199)', () => {
    const views = schema.$defs.block.properties.views
    expect(views.type).toBe('array')
    expect(views.items.type).toBe('object')
    expect(views.items.additionalProperties).toBe(false)
    expect(views.items.required).toEqual(['label', 'diagram'])
    expect(views.items.properties.label.type).toBe('string')
    expect(views.items.properties.diagram.type).toBe('string')
  })

  it('says a block can open another diagram, and a step can go into one', () => {
    expect(schema.$defs.block.properties.opens.type).toBe('string')
    expect(schema.$defs.step.properties.diagram.type).toBe('string')
    expect(schema.$defs.step.properties.into.type).toBe('boolean')
    expect(schema.$defs.step.properties.out.type).toBe('boolean')
    expect(schema.$defs.block.properties.standIn.anyOf?.map((one: { type?: string }) => one.type)).toEqual(['boolean', 'object'])
  })

  it('keeps the published schema.json up to date (run "bun run schema" after changing a pack)', () => {
    expect(published).toEqual(buildModelSchema([core]))
  })
})
