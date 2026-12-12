import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { groupUnder, landed } from './dropping.ts'

/* A zone holding a database, beside a service. */
const zoned = () => {
  const m = model([{ ...node('zone', 'group'), name: 'Zone' }, { ...node('db', 'database'), parent: 'zone' }, node('svc', 'service')], [edge('svc', 'db')])
  m.layout = { zone: { x: 200, y: 100, w: 400, h: 240 }, db: { x: 40, y: 60, w: 200, h: 64 }, svc: { x: 0, y: 0, w: 200, h: 64 } }
  return m
}

describe('landed', () => {
  it('says where each dragged block is on the canvas, counting in the group it is inside', () => {
    const dragged = [
      { id: 'db', parentId: 'zone', position: { x: 40, y: 60 } },
      { id: 'svc', position: { x: 0, y: 0 } },
    ]

    expect(landed(zoned(), dragged)).toEqual([
      { id: 'db', at: { x: 240, y: 160 } },
      { id: 'svc', at: { x: 0, y: 0 } },
    ])
  })

  it('leaves out a block whose group is being dragged as well, since it moves with that group', () => {
    const dragged = [
      { id: 'zone', position: { x: 200, y: 100 } },
      { id: 'db', parentId: 'zone', position: { x: 40, y: 60 } },
    ]

    expect(landed(zoned(), dragged)).toEqual([{ id: 'zone', at: { x: 200, y: 100 } }])
  })
})

describe('groupUnder', () => {
  it('is the group the middle of a dragged block is over', () => {
    const m = zoned()

    // The service is 200 by 64, so at (250, 180) its middle is at (350, 212), inside the zone.
    expect(groupUnder(m, [{ id: 'svc', position: { x: 250, y: 180 } }])).toBe('zone')
    // Only a corner of it is over the zone.
    expect(groupUnder(m, [{ id: 'svc', position: { x: 520, y: 300 } }])).toBeUndefined()
    // A block from inside, moved a little, and one dragged well out.
    expect(groupUnder(m, [{ id: 'db', parentId: 'zone', position: { x: 60, y: 70 } }])).toBe('zone')
    expect(groupUnder(m, [{ id: 'db', parentId: 'zone', position: { x: 900, y: 0 } }])).toBeUndefined()
  })

  it('is any group among several dragged blocks that one of them is over', () => {
    const dragged = [
      { id: 'svc', position: { x: 0, y: 0 } },
      { id: 'db', parentId: 'zone', position: { x: 60, y: 70 } },
    ]

    expect(groupUnder(zoned(), dragged)).toBe('zone')
  })

  it('is never the group being dragged itself', () => {
    expect(groupUnder(zoned(), [{ id: 'zone', position: { x: 0, y: 0 } }])).toBeUndefined()
  })
})
