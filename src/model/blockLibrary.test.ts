import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { model as diagram } from '../testing/fixtures.ts'
import published from './block-library.schema.json'
import { blockLibraryOf, parseBlockLibrary } from './blockLibrary.ts'
import { buildBlockLibrarySchema } from './blockLibrarySchema.ts'
import { removeBlockType } from './ops.ts'
import { parseModel } from './validate.ts'

const payments = { type: 'paymentService', label: 'Payment service', colour: '#4F6BED', category: 'Payments', extends: 'service', defaults: { instances: 3, tier: 'gold' }, props: [{ key: 'tier', label: 'Tier', type: 'enum', options: [{ value: 'gold', label: 'Gold' }] }] }
const library = { schemaVersion: 1, id: 'acme.platform', name: 'Acme platform', version: '1.0.0', blocks: [payments] }

const problemsOf = async (input: unknown): Promise<string[]> => {
  const result = await parseBlockLibrary(input)
  return result.ok ? [] : result.errors
}
const withType = (patch: object) => ({ ...library, blocks: [{ ...payments, ...patch }] })

describe('reading a block library', () => {
  it('takes a well-formed one as it is', async () => {
    expect(await parseBlockLibrary(library)).toEqual({ ok: true, library })
  })

  it('says only that the format is not supported when it is another version', async () => {
    expect(await problemsOf({ schemaVersion: 2, types: [] })).toEqual(['schemaVersion: is 2, and this version of the app reads 1'])
    expect(await problemsOf({ ...library, schemaVersion: undefined })).toEqual(['schemaVersion: is missing, and this version of the app reads 1'])
  })

  it.each([
    ['an unknown field', { ...library, script: 'x' }, 'the library: has "script", which is not a known field'],
    ['no types', { ...library, blocks: [] }, 'blocks: must NOT have fewer than 1 items'],
    ['a type listed twice', { ...library, blocks: [payments, payments] }, 'blocks[1].type: "paymentService" is already the id of another type in this library'],
    ['the id of a core type', withType({ type: 'database' }), 'blocks[0].type: "database" is the id of a core type'],
    ['a type that extends itself', withType({ extends: 'paymentService' }), 'blocks[0].extends: "paymentService" is not a core type'],
    ['a colour that is an address', withType({ colour: 'url(https://example.com/a.png)' }), 'blocks[0].colour: must match pattern "^#[0-9A-Fa-f]{6}$"'],
    ['a default of the wrong kind', withType({ defaults: { instances: 'three' } }), 'blocks[0].defaults.instances: must be integer'],
    ['a default outside the choices', withType({ defaults: { tier: 'tin' } }), 'blocks[0].defaults.tier: must be one of "gold"'],
    ['a default for no property', withType({ defaults: { colourful: true } }), 'blocks[0].defaults: has "colourful", which is not a known field'],
    ['a property the core type has', withType({ defaults: {}, props: [{ key: 'instances', label: 'Instances', type: 'text' }] }), 'blocks[0].props[0].key: "instances" is already a property of service'],
    ['a choice with no options', withType({ defaults: {}, props: [{ key: 'tier', label: 'Tier', type: 'enum' }] }), 'blocks[0].props[0].options: must have at least one option'],
  ])('refuses %s', async (_name, input, problem) => {
    expect(await problemsOf(input)).toContain(problem)
  })

  it('says every problem in one go, whether the schema or the content is wrong', async () => {
    expect(await problemsOf({ ...library, script: 'x', blocks: [payments, payments] })).toEqual([
      'the library: has "script", which is not a known field',
      'blocks[1].type: "paymentService" is already the id of another type in this library',
    ])
    expect(await problemsOf(withType({ colour: 'red', extends: 'nothing', defaults: { tier: 'tin' } }))).toEqual([
      'blocks[0].colour: must match pattern "^#[0-9A-Fa-f]{6}$"',
      'blocks[0].extends: "nothing" is not a core type',
      'blocks[0].defaults.tier: must be one of "gold"',
    ])
  })

  it('does not call a default unknown when the property it is for could not be read', async () => {
    expect(await problemsOf(withType({ props: [{ key: 'tier', label: 'Tier', type: 'colour' }] }))).toEqual([
      'blocks[0].props[0].type: must be one of "number", "boolean", "enum", "text"',
    ])
  })

  it.each([
    ['blocks', { ...library, blocks: 'x' }],
    ['a type', { ...library, blocks: [null, 7, []] }],
    ['properties', withType({ props: 'x' })],
    ['a property', withType({ props: [null, { key: 4 }, { key: 'tier', label: 'Tier', type: 'enum', options: 'gold' }] })],
    ['an option', withType({ props: [{ key: 'tier', label: 'Tier', type: 'enum', options: [null] }] })],
    ['defaults', withType({ defaults: [] })],
    ['the kind it extends', withType({ extends: 4 })],
  ])('refuses %s of the wrong shape and does not throw', async (_name, input) => {
    expect(await problemsOf(input)).not.toEqual([])
  })

  it('keeps the published schema up to date (run "npm run schema")', () => {
    expect(published).toEqual(buildBlockLibrarySchema())
  })
})

describe('saving the types of a diagram as a library', () => {
  const details = { id: 'acme.platform', name: 'Acme platform', version: '1.0.0', maintainer: '' }

  it('makes a library that reads back', async () => {
    const model = { ...diagram([]), blocks: [{ type: 'paymentService', label: 'Payment service', colour: '#4F6BED', category: 'Payments', extends: 'service', icon: undefined }] }
    const result = await blockLibraryOf(model, details)

    expect(result).toMatchObject({ ok: true, library: { id: 'acme.platform', blocks: [{ type: 'paymentService' }] } })
    expect(result.ok && 'maintainer' in result.library).toBe(false)
  })

  it('says what does not suit a library', async () => {
    const result = await blockLibraryOf(diagram([]), { ...details, id: '' })
    expect(result).toMatchObject({ ok: false, errors: expect.arrayContaining(['the library: is missing "id"']) })
  })
})

describe('where a type came from', () => {
  const file = { ...diagram([]), blocks: [payments], blockSources: { paymentService: { library: 'acme.platform', name: 'Acme platform', version: '1.0.0', checksum: '0-1' } } }

  it('is kept in the diagram file', async () => {
    const result = await parseModel(JSON.parse(JSON.stringify(file)), [core])
    expect(result).toMatchObject({ ok: true, model: { blockSources: file.blockSources }, warnings: [] })
  })

  it.each([
    ['x', 'blockSources: is not an object, so it is left out'],
    [{ paymentService: 'x' }, 'blockSources.paymentService: has no text for "library", "name", "version", "checksum", so it is left out'],
    [{ paymentService: { library: 'acme', name: 'Acme', checksum: '0-1' } }, 'blockSources.paymentService: has no text for "version", so it is left out'],
  ])('is left out with a warning when it cannot be used, and the file opens', async (blockSources, warning) => {
    const result = await parseModel({ ...file, blockSources }, [core])
    expect(result).toMatchObject({ ok: true, warnings: [warning] })
    expect(result.ok && 'blockSources' in result.model).toBe(false)
  })

  it('is left out without a word when an older app removed its type', async () => {
    const result = await parseModel({ ...file, blockSources: { ...file.blockSources, gone: file.blockSources.paymentService } }, [core])
    expect(result).toMatchObject({ ok: true, model: { blockSources: file.blockSources }, warnings: [] })
  })

  it('goes with the type when the type is removed', async () => {
    const result = await parseModel(file, [core])
    expect(result.ok && removeBlockType(result.model, 'paymentService', 'plain')).not.toHaveProperty('blockSources')
  })
})
