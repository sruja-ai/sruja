import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import type { ModelNode, Props } from '../../../model/types.ts'

const rule = 'core-region-data-lost'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const region = (id: string): ModelNode => node(id, 'group', { kind: 'region' })
const inGroup = (parent: string, block: ModelNode): ModelNode => ({ ...block, parent })
/* The store of the east region and that of the west. */
const stores = (east: string = 'database', west: string = 'database') => [
  region('east'),
  region('west'),
  inGroup('east', node('east-store', east)),
  inGroup('west', node('west-store', west)),
]
const QUESTION = 'How much data is lost when one region takes over from the other?'

describe(rule, () => {
  it('asks of a line between two stores in two regions, whatever the line says', () => {
    const across = (props: Props) => askedBy(rule, model(stores(), [edge('east-store', 'west-store', props)]))

    // Says it writes, says it reads (a standby that pulls), reads and writes, sends, or says nothing.
    const ways: Props[] = [{ interaction: 'writes' }, { interaction: 'reads' }, { interaction: 'read-write' }, { interaction: 'sends' }, {}]
    for (const says of ways) {
      expect(across(says).map((f) => [f.ruleId, f.severity, f.targetId, f.question]), JSON.stringify(says)).toEqual([
        ['core-region-data-lost', 'warn', 'east-store->west-store', QUESTION],
      ])
    }
  })

  it('says why, and what would answer it', () => {
    expect(askedBy(rule, model(stores(), [edge('east-store', 'west-store', { interaction: 'writes' })]))[0]).toMatchObject({
      why: 'This store is joined to one in another region, so what is written here is in the other only after it is sent on. What has not gone when this region fails is not there.',
      suggestion: 'Say how much may be lost, and whether the other region must have each write before it is answered. Let only one of the two take writes at a time.',
    })
  })

  it('is asked of a line between a store of files and a database, and in either direction', () => {
    expect(targets(model(stores('fileStore'), [edge('east-store', 'west-store', { interaction: 'writes' })]))).toEqual(['east-store->west-store'])
    expect(targets(model(stores(), [edge('west-store', 'east-store', { interaction: 'reads' })]))).toEqual(['west-store->east-store'])
  })

  it('is not asked of a line that is not between two stores in two regions', () => {
    // Both in one region.
    expect(targets(model([region('east'), inGroup('east', node('a', 'database')), inGroup('east', node('b', 'database'))], [edge('a', 'b')]))).toEqual([])
    // One outside every region.
    expect(targets(model([region('east'), inGroup('east', node('a', 'database')), node('b', 'database')], [edge('a', 'b')]))).toEqual([])
    // A service writing to a store in another region.
    expect(targets(model(stores('service'), [edge('east-store', 'west-store')]))).toEqual([])
    // A cache at either end: what it holds is made again, so nothing is lost with it.
    expect(targets(model(stores('cache'), [edge('east-store', 'west-store')]))).toEqual([])
    expect(targets(model(stores('database', 'cache'), [edge('east-store', 'west-store')]))).toEqual([])
    // Two stores in two regions and no line between them.
    expect(targets(model(stores()))).toEqual([])
  })

  it('finds stores that sit in zones inside the regions', () => {
    const zone = (id: string, parent: string): ModelNode => ({ ...node(id, 'group', { kind: 'zone' }), parent })

    expect(targets(model([region('east'), region('west'), zone('z-east', 'east'), zone('z-west', 'west'), inGroup('z-east', node('a', 'database')), inGroup('z-west', node('b', 'database'))], [edge('a', 'b')]))).toEqual(['a->b'])
  })
})
