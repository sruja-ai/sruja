import { describe, expect, it } from 'vitest'
import type { DrawingDifferences } from './drawingDifferences.ts'
import { targetChanges } from './targetChanges.ts'

const block = (id: string, name: string) => ({ id, name, type: 'Service' })
const connection = (id: string, from: string, to: string, label?: string) => ({ id, from, to, ...(label ? { label } : {}) })

const empty = (): DrawingDifferences => ({ onlyInMine: { blocks: [], connections: [] }, onlyInOther: { blocks: [], connections: [] }, changed: [] })

const sample = (): DrawingDifferences => ({
  onlyInMine: { blocks: [block('lb1', 'Edge')], connections: [connection('e9', 'Edge', 'Orders API')] },
  onlyInOther: { blocks: [block('queue1', 'Order events')], connections: [connection('e3', 'Orders API', 'Order events', 'order placed')] },
  changed: [{ kind: 'block', id: 'db1', mineId: 'db1', what: 'Orders DB', changes: [{ label: 'Replicas', before: '1', after: '2' }] }],
})

const reversed = (differences: DrawingDifferences): DrawingDifferences => ({
  onlyInMine: differences.onlyInOther,
  onlyInOther: differences.onlyInMine,
  changed: differences.changed.map((row) => ({ ...row, id: row.mineId, mineId: row.id, changes: row.changes.map(({ label, before, after }) => ({ label, before: after, after: before })) })),
})

describe('the work that takes one drawing to another', () => {
  it('reads what the other has to add, what only this one has to remove and what both have to change', () => {
    expect(targetChanges(sample())).toEqual([
      { key: '["block","add",null,"queue1"]', kind: 'block', change: 'add', label: 'Order events', settings: [], targetId: 'queue1' },
      { key: '["connection","add",null,"e3"]', kind: 'connection', change: 'add', label: 'Orders API → Order events “order placed”', settings: [], targetId: 'e3' },
      { key: '["block","remove","lb1",null]', kind: 'block', change: 'remove', label: 'Edge', settings: [], currentId: 'lb1' },
      { key: '["connection","remove","e9",null]', kind: 'connection', change: 'remove', label: 'Edge → Orders API', settings: [], currentId: 'e9' },
      { key: '["block","change","db1","db1"]', kind: 'block', change: 'change', label: 'Orders DB', settings: [{ label: 'Replicas', before: '1', after: '2' }], currentId: 'db1', targetId: 'db1' },
    ])
  })

  it('swaps the work and the values when the designs are compared the other way round', () => {
    const mine = targetChanges(sample())
    const theirs = targetChanges(reversed(sample()))

    expect(theirs.filter((change) => change.change === 'add').map((change) => [change.kind, change.targetId])).toEqual(mine.filter((change) => change.change === 'remove').map((change) => [change.kind, change.currentId]))
    expect(theirs.filter((change) => change.change === 'remove').map((change) => [change.kind, change.currentId])).toEqual(mine.filter((change) => change.change === 'add').map((change) => [change.kind, change.targetId]))
    expect(theirs.find((change) => change.change === 'change')!.settings).toEqual([{ label: 'Replicas', before: '2', after: '1' }])
  })

  it('tells the same id on the two sides of the comparison apart', () => {
    const differences = empty()
    differences.onlyInMine.blocks.push(block('svc1', 'Orders API'))
    differences.onlyInOther.blocks.push(block('svc1', 'Orders API'))
    differences.onlyInMine.connections.push(connection('e1', 'A', 'B'))
    differences.onlyInOther.connections.push(connection('e1', 'A', 'B'))

    const keys = targetChanges(differences).map((change) => change.key)

    expect(keys).toHaveLength(4)
    expect(new Set(keys).size).toBe(4)
  })

  it('finds no work between drawings that agree', () => {
    expect(targetChanges(empty())).toEqual([])
  })

  it('keeps a changed setting as it was read, before here and after there', () => {
    const differences = empty()
    differences.changed.push({
      kind: 'connection',
      id: 'e2',
      mineId: 'e2',
      what: 'Orders API → Orders DB',
      changes: [
        { label: 'What it does', before: 'Calls, and waits for an answer', after: 'Sends a message or an event' },
        { label: 'Label', before: 'not set', after: 'order history' },
      ],
    })

    expect(targetChanges(differences)[0]!.settings).toEqual([
      { label: 'What it does', before: 'Calls, and waits for an answer', after: 'Sends a message or an event' },
      { label: 'Label', before: 'not set', after: 'order history' },
    ])
  })
})
