import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { sectionsOfEdge, sectionsOfNode } from '../packs/properties.ts'
import { commonValue, isSet, sharedFields } from './shared.ts'

const packs: readonly PackManifest[] = [core]
const formOf = (type: string) => sectionsOfNode(packs, type).flatMap((section) => section.fields)
const keys = (fields: readonly { key: string }[]) => fields.map((field) => field.key)

describe('sharedFields', () => {
  it('keeps the properties that every form has', () => {
    expect(keys(sharedFields([formOf('service'), formOf('cache'), formOf('loadBalancer')]))).toEqual(['instances', 'availabilityTarget'])
  })

  it('gives nothing when the forms have nothing in common', () => {
    expect(sharedFields([formOf('job'), formOf('user')])).toEqual([])
  })

  it('leaves out a key that is not the same kind of property on every form', () => {
    const text: PackManifest = {
      ...core,
      id: 'text',
      propertyExtensions: [{ targets: ['externalSystem'], props: [{ key: 'instances', label: 'Notes about copies', type: 'text' }] }],
    }
    expect(keys(sharedFields([formOf('service'), sectionsOfNode([text], 'externalSystem').flatMap((section) => section.fields)]))).toEqual([])
  })

  it('leaves out a choice that one of the forms does not offer', () => {
    const call = core.edges?.props[0]
    if (call?.type !== 'enum') throw new Error('Core no longer defines the call type as a choice.')
    const extra: PackManifest = { ...core, id: 'extra', edges: { defaults: {}, props: [{ ...call, options: [...call.options, { value: 'batch', label: 'Batch' }] }] } }
    expect(sharedFields([sectionsOfEdge(packs)[0]!.fields, sectionsOfEdge([extra])[0]!.fields])).toEqual([])
  })

  it('gives nothing for one form or none', () => {
    expect(sharedFields([])).toEqual([])
  })
})

describe('isSet', () => {
  it('is true when something other than the default was stored', () => {
    expect(isSet(3, 1)).toBe(true)
    expect(isSet(2000, null)).toBe(true)
  })

  it('is false when nothing is stored, or what is stored is the default', () => {
    expect(isSet(undefined, 1)).toBe(false)
    expect(isSet(1, 1)).toBe(false)
    expect(isSet(undefined, undefined)).toBe(false)
  })

  it('treats a cleared number left as null as nothing stored', () => {
    expect(isSet(null, undefined)).toBe(false)
    expect(isSet(null, 0)).toBe(false)
    expect(isSet(null, null)).toBe(false)
    expect(isSet(0, null)).toBe(true)
  })
})

describe('commonValue', () => {
  it('is the value every item has', () => {
    expect(commonValue([3, 3])).toEqual({ mixed: false, value: 3 })
    expect(commonValue([undefined, undefined])).toEqual({ mixed: false, value: undefined })
  })

  it('is mixed when the items differ', () => {
    expect(commonValue([3, 4])).toEqual({ mixed: true })
    expect(commonValue([true, undefined])).toEqual({ mixed: true })
  })

  it('treats a cleared number left as null the same as nothing stored', () => {
    expect(commonValue([null, undefined])).toEqual({ mixed: false, value: undefined })
    expect(commonValue([null, null])).toEqual({ mixed: false, value: undefined })
    expect(commonValue([null, 3])).toEqual({ mixed: true })
  })

  it('treats two lists with the same choices in another order as the same', () => {
    expect(commonValue([['a', 'b'], ['b', 'a']])).toEqual({ mixed: false, value: ['a', 'b'] })
  })
})
