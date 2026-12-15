import { describe, expect, it } from 'vitest'
import { followingAll, followingOriginal, isRef, isStandIn, originalOf, standInRef, upgradedStandIn } from './standIn.ts'
import type { Model, ModelNode } from './types.ts'

const node = (id: string, type = 'service', name = id, extra: Partial<ModelNode> = {}): ModelNode => ({ id, type, name, props: {}, ...extra })

const model = (nodes: ModelNode[]): Model => ({ version: 1, nodes, edges: [], layout: {}, dismissed: [], packs: [] })

describe('a stand-in', () => {
  it('is one in either form, and names its original only in the new one', () => {
    const oldForm = node('s1', 'service', 'Orders API', { standIn: true })
    const named = node('s2', 'service', 'Orders API', { standIn: { diagram: 'd_top', block: 'api' } })
    const plain = node('s3')

    expect(isStandIn(oldForm)).toBe(true)
    expect(isStandIn(named)).toBe(true)
    expect(isStandIn(plain)).toBe(false)
    expect(standInRef(oldForm)).toBeUndefined()
    expect(standInRef(named)).toEqual({ diagram: 'd_top', block: 'api' })
    expect(isRef(true)).toBe(false)
    expect(isRef({ diagram: 'd_top', block: 'api' })).toBe(true)
    expect(isRef({ diagram: 'd_top' })).toBe(false)
  })

  it('takes the name and type of the block it stands for, and keeps its own place and connections', () => {
    const standIn = node('s1', 'service', 'Old name', { standIn: { diagram: 'd_top', block: 'api' } })
    const original = node('api', 'job', 'Orders API')
    const followed = followingOriginal(standIn, original)

    expect(followed.name).toBe('Orders API')
    expect(followed.type).toBe('job')
    expect(followed.id).toBe('s1')
    expect(followed.props).toEqual({})
  })

  it('keeps its last name when the original is gone', () => {
    const standIn = node('s1', 'service', 'Orders API', { standIn: { diagram: 'd_top', block: 'api' } })

    expect(followingOriginal(standIn, undefined).name).toBe('Orders API')
    expect(originalOf(standIn, () => model([]))).toBeUndefined()
    expect(originalOf(standIn, () => model([node('api', 'service', 'Orders API')]))).toEqual(node('api', 'service', 'Orders API'))
  })

  it('is upgraded from the old form by name, when that names one block without doubt', () => {
    const parent = model([node('api', 'service', 'Orders API'), node('db', 'database', 'Orders store')])
    const standIn = node('s1', 'service', 'Orders API', { standIn: true, opens: 'd_top' })

    expect(upgradedStandIn(standIn, parent).standIn).toEqual({ diagram: 'd_top', block: 'api' })
  })

  it('is left as it is when the name matches nothing, or more than one block', () => {
    const standIn = node('s1', 'service', 'Orders API', { standIn: true, opens: 'd_top' })
    const twice = model([node('a', 'service', 'Orders API'), node('b', 'service', 'Orders API')])

    expect(upgradedStandIn(standIn, model([])).standIn).toBe(true)
    expect(upgradedStandIn(standIn, twice).standIn).toBe(true)
    expect(upgradedStandIn(standIn, undefined).standIn).toBe(true)
    // One that already names its original is left alone.
    const named = node('s1', 'service', 'Orders API', { standIn: { diagram: 'd_top', block: 'api' }, opens: 'd_top' })
    expect(upgradedStandIn(named, model([])).standIn).toEqual({ diagram: 'd_top', block: 'api' })
  })

  it('is not upgraded without a diagram to look in', () => {
    const standIn = node('s1', 'service', 'Orders API', { standIn: true })
    expect(upgradedStandIn(standIn, model([node('api', 'service', 'Orders API')])).standIn).toBe(true)
  })

  it('is brought up to date with the diagrams around it in one pass', () => {
    const parent = model([node('api', 'job', 'Orders API')])
    const child = model([
      node('s1', 'service', 'Orders API', { standIn: { diagram: 'd_top', block: 'api' }, opens: 'd_top' }),
      node('s2', 'service', 'CRM', { standIn: true, opens: 'd_top' }),
      node('own', 'service', 'Mine'),
    ])
    const around = (id: string) => (id === 'd_top' ? parent : undefined)

    const followed = followingAll(child, around)

    expect(followed.nodes[0]).toMatchObject({ id: 's1', name: 'Orders API', type: 'job', standIn: { diagram: 'd_top', block: 'api' } })
    // The old form that names nothing in the parent is left as it is.
    expect(followed.nodes[1]).toMatchObject({ id: 's2', standIn: true, name: 'CRM' })
    expect(followed.nodes[2]).toEqual(node('own', 'service', 'Mine'))
    // Nothing changes on a second pass.
    expect(followingAll(followed, around)).toBe(followed)
  })

  it('leaves a diagram with no stand-ins as it is', () => {
    const plain = model([node('api')])
    expect(followingAll(plain, () => undefined)).toBe(plain)
  })
})
