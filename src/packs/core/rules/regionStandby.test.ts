import { describe, expect, it } from 'vitest'
import { askedBy, model, node } from '../../../testing/fixtures.ts'
import type { ModelNode } from '../../../model/types.ts'

const rule = 'core-region-standby'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const region = (id: string): ModelNode => node(id, 'group', { kind: 'region' })
const zone = (id: string, parent?: string): ModelNode => ({ ...node(id, 'group', { kind: 'zone' }), ...(parent ? { parent } : {}) })
const inGroup = (parent: string, block: ModelNode): ModelNode => ({ ...block, parent })
const copy = (id: string, name: string, type = 'service'): ModelNode => ({ ...node(id, type), name })

/* Two regions with the same three blocks in each: a load balancer, a service and a queue. */
const both = () =>
  model([
    region('east'),
    region('west'),
    inGroup('east', copy('lb-east', 'Edge', 'loadBalancer')),
    inGroup('west', copy('lb-west', 'Edge', 'loadBalancer')),
    inGroup('east', copy('api-east', 'API')),
    inGroup('west', copy('api-west', 'API')),
    inGroup('east', copy('q-east', 'Work', 'queue')),
    inGroup('west', copy('q-west', 'Work', 'queue')),
  ])

describe(rule, () => {
  it('asks of each copy what moves traffic to the standby when its region fails', () => {
    const findings = askedBy(rule, both())

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual(
      ['lb-east', 'lb-west', 'api-east', 'api-west', 'q-east', 'q-west'].map((id) => [
        'core-region-standby',
        'warn',
        id,
        'What moves traffic to the standby when this region fails?',
      ]),
    )
  })

  it('says that one stands by for the other, and what would answer it', () => {
    expect(askedBy(rule, both())[0]).toMatchObject({
      why: 'This block is drawn in more than one region, so one copy stands by for another. The drawing does not say how work is moved from one to another when a region is down, nor how long that takes.',
      suggestion: 'Say what moves it and how long it may take: a load balancer that stops sending to a region that is down, a name that is looked up again, or a person.',
    })
  })

  it('is not asked of two blocks that are not one thing drawn in two regions', () => {
    // Two of one name, in one region.
    expect(targets(model([region('east'), inGroup('east', copy('a', 'API')), inGroup('east', copy('b', 'API'))]))).toEqual([])
    // Two of different names, in two regions.
    expect(targets(model([region('east'), region('west'), inGroup('east', copy('a', 'API')), inGroup('west', copy('b', 'Orders'))]))).toEqual([])
    // One in a region and one outside every region.
    expect(targets(model([region('east'), inGroup('east', copy('a', 'API')), copy('b', 'API')]))).toEqual([])
    // Two in zones, and the zones in no region.
    expect(targets(model([zone('z1'), zone('z2'), inGroup('z1', copy('a', 'API')), inGroup('z2', copy('b', 'API'))]))).toEqual([])
    // Two outside every group.
    expect(targets(model([copy('a', 'API'), copy('b', 'API')]))).toEqual([])
  })

  it('finds a copy that sits in a zone inside the region', () => {
    const m = model([region('east'), region('west'), zone('z-east', 'east'), zone('z-west', 'west'), inGroup('z-east', copy('a', 'API')), inGroup('z-west', copy('b', 'API'))])

    expect(targets(m)).toEqual(['a', 'b'])
  })

  it('asks once of each copy where there are three', () => {
    const m = model([
      region('east'),
      region('west'),
      region('north'),
      inGroup('east', copy('a', 'API')),
      inGroup('west', copy('b', 'API')),
      inGroup('north', copy('c', 'API')),
    ])

    expect(targets(m)).toEqual(['a', 'b', 'c'])
    // The reason is as true of three as of two: it does not say the block is drawn twice.
    expect([...new Set(askedBy(rule, m).map((f) => f.why))]).toEqual([
      'This block is drawn in more than one region, so one copy stands by for another. The drawing does not say how work is moved from one to another when a region is down, nor how long that takes.',
    ])
  })

  it('does not take a group for a copy', () => {
    const m = model([region('east'), region('west'), inGroup('east', copy('a', 'API')), { ...node('b', 'group'), name: 'API', parent: 'west' }])

    expect(targets(m)).toEqual([])
  })

  it('is not asked of a copy that only stands for one drawn in full in another diagram', () => {
    const m = both()
    m.nodes = m.nodes.map((block) => (block.id === 'api-west' ? { ...block, standIn: true } : block))

    expect(targets(m)).toEqual(['lb-east', 'lb-west', 'api-east', 'q-east', 'q-west'])
  })
})
