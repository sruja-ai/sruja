import { describe, expect, it } from 'vitest'
import { MAX_RESOURCE_TYPES, parseResourceMapping, RESOURCE_MAPPING_FORMAT } from './resourceMapping.ts'

const entry = { resource: 'acme/ledger', block: 'typeInADiagram', fields: [{ from: 'class', to: 'tier', values: { premium: 'gold' } }] }
const mapping = { schemaVersion: RESOURCE_MAPPING_FORMAT, id: 'acme.platform', name: 'Acme Platform', version: '1.2.0', maintainer: 'Platform', description: 'Ledger registry', resources: [entry] }

describe('parseResourceMapping', () => {
  it('reads data-only mappings before a diagram is known', () => {
    expect(parseResourceMapping(mapping)).toEqual({ ok: true, value: mapping })
  })

  it('refuses the file with one line for each malformed or duplicate entry', () => {
    const invalid = { ...mapping, id: 'not an id', version: [], resources: [entry, { ...entry, fields: [entry.fields[0], { from: '', to: 'tier', values: [] }] }, 4] }
    expect(parseResourceMapping(invalid)).toEqual({ ok: false, errors: [
      expect.stringMatching(/^id:/), 'version: must be non-blank text', 'resources[1].resource: is already mapped in this file',
      'resources[1].fields[1].from: must be non-blank text', 'resources[1].fields[1].to: is already mapped for this resource type',
      'resources[1].fields[1].values: must be an object', 'resources[2]: must be an object',
    ] })
  })

  it('refuses unsupported versions and oversize lists', () => {
    expect(parseResourceMapping({ ...mapping, schemaVersion: 2 })).toEqual({ ok: false, errors: [`schemaVersion: must be "${RESOURCE_MAPPING_FORMAT}"`] })
    expect(parseResourceMapping({ ...mapping, resources: Array.from({ length: MAX_RESOURCE_TYPES + 1 }, () => entry) })).toEqual({ ok: false, errors: [`resources: must have at most ${MAX_RESOURCE_TYPES} entries`] })
  })
})
