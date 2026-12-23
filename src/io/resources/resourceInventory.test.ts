import { describe, expect, it } from 'vitest'
import { MAX_INVENTORY_RESOURCES, parseResourceInventory, RESOURCE_INVENTORY_FORMAT } from './resourceInventory.ts'

const inventory = { schemaVersion: RESOURCE_INVENTORY_FORMAT, source: 'acme', environment: 'prod', observedAt: '2028-02-29T08:30:15+05:30', resources: [] }
const resource = { id: '  Rack:É-007  ', name: 'Ledger', type: 'acme/ledger', attributes: { token: 'example-token', nested: { private: 'example-note' } }, sensitive: ['token'] }

describe('parseResourceInventory', () => {
  it('reads the supported version without normalizing IDs or requiring a complete snapshot', () => {
    const value = { ...inventory, resources: [resource, { ...resource, id: resource.id.trim() }] }
    expect(parseResourceInventory(value)).toEqual({ ok: true, value })
  })

  it('reports each problem in a supported file without quoting attribute data', () => {
    const value = { ...inventory, complete: 'true', observedAt: '2026-02-29T00:00:00Z', resources: [resource, {
      ...resource, id: resource.id, name: '', extra: 'not-stated-exception', attributes: { sensitive: 'example-token'.repeat(1000), overflow: Infinity }, sensitive: [0],
    }] }
    const result = parseResourceInventory(value)
    expect(result).toEqual({ ok: false, errors: [
      'observedAt: must be an ISO date-time with a time zone', 'complete: must be a boolean',
      'resources[1]: has an unknown field "extra"', 'resources[1].id: is already used in this file', 'resources[1].name: must be non-blank text',
      'resources[1].attributes[0]: exceeds the attribute value limits or is not JSON data',
      'resources[1].attributes[1]: exceeds the attribute value limits or is not JSON data', 'resources[1].sensitive[0]: must be non-blank text',
    ] })
    expect(JSON.stringify(result)).not.toMatch(/example-token|example-note|not-stated-exception/)
  })

  it('refuses unknown versions, timestamps without a zone, oversized lists and deeply nested values', () => {
    expect(parseResourceInventory({ ...inventory, schemaVersion: resource.attributes.token })).toEqual({ ok: false, errors: [`schemaVersion: must be "${RESOURCE_INVENTORY_FORMAT}"`] })
    for (const observedAt of ['2026-01-01', '2026-01-01T00:00:00', '2026-01-01T25:00:00Z']) {
      expect(parseResourceInventory({ ...inventory, observedAt })).toMatchObject({ ok: false, errors: [expect.stringContaining('observedAt:')] })
    }
    const large = { ...inventory, resources: Array.from({ length: MAX_INVENTORY_RESOURCES + 1 }, () => resource) }
    expect(parseResourceInventory(large)).toEqual({ ok: false, errors: [`resources: must have at most ${MAX_INVENTORY_RESOURCES} entries`] })
    let nested: unknown = resource.attributes.token
    for (let i = 0; i < 30; i++) nested = { next: nested }
    expect(parseResourceInventory({ ...inventory, resources: [{ ...resource, attributes: { nested } }] })).toMatchObject({ ok: false, errors: [expect.stringContaining('resources[0].attributes[0]')] })
  })
})
