import { expect, it } from 'vitest'
import { capacitySnapshot, compareCapacity } from './capacitySnapshot.ts'

const scenario = { peakMultiplier: 3, assumedRequestsPerSecondPerInstance: 100 }
const plan = (rows: unknown[]) => capacitySnapshot(scenario, [{ name: 'Production', plan: rows }])
const first = { name: 'API', extra: 2 }
const second = { name: 'Worker', extra: 1 }

it('uses the effective targets, independent of service order or an explicit default', () => {
  const early = plan([first, second])
  const later = plan([{ ...second, target: 100 }, first])
  expect(compareCapacity(early, later)).toEqual([])
  expect(compareCapacity(early, plan([first, first]))[0]).toContain('not comparable')
  expect(compareCapacity(early, plan([first, { ...second, target: 80 }]))[0]).toContain('not comparable')
})

it('never calls a missing estimate or overflowing subtotal zero', () => {
  expect(plan([{ name: 'API' }])).toMatchObject({ extra: null, unknown: 1 })
  expect(plan([{ ...first, extra: Number.MAX_SAFE_INTEGER }, second])).toMatchObject({ extra: null, unknown: 0 })
  expect(plan([{ ...first, extra: 0 }])).toMatchObject({ extra: 0, unknown: 0 })
  expect(plan([])).toBeUndefined()
})

it('does not attribute a delta to growth when service coverage is incomplete', () => {
  const before = plan([{ name: 'Worker' }, first])
  const after = plan([second, { name: 'API' }])
  expect(compareCapacity(before, after)).toEqual([expect.stringContaining('some service loads unknown')])
  expect(compareCapacity(before, plan([first, second]))).toEqual([expect.stringContaining('Unknown service loads · 1 → 0')])
})

it('ignores malformed totals and never preserves arbitrary data from an uploaded service plan', () => {
  for (const bad of [null, {}, { ...first, target: -1 }, { ...first, extra: '2' }, { ...first, extra: 0.5 }]) {
    expect(plan([bad])).toBeUndefined()
  }
  expect(plan([{ ...first, secret: 'secret text' }])).toEqual(plan([first]))
})

it('compares older plans as zero reserve and refuses mismatched reserve assumptions', () => {
  const snapshot = (headroomPercent: number, unavailablePerService: number) =>
    capacitySnapshot({ ...scenario, reserve: { headroomPercent, unavailablePerService } }, [{ name: 'Production', plan: [first] }])
  expect(snapshot(0, 0)).toEqual(plan([first]))
  expect(compareCapacity(snapshot(20, 1), snapshot(20, 1))).toEqual([])
  for (const other of [snapshot(0, 1), snapshot(20, 0), plan([first])]) {
    expect(compareCapacity(snapshot(20, 1), other)).toEqual([expect.stringContaining('not comparable')])
  }
})

it('ignores capacity estimates with malformed reserves and discards private fields', () => {
  const read = (reserve: unknown) => capacitySnapshot({ ...scenario, reserve }, [{ name: 'Production', plan: [first] }])
  for (const bad of [null, {}, 0, { headroomPercent: 100, unavailablePerService: 1 }, { headroomPercent: 10, unavailablePerService: -1 }]) {
    expect(read(bad)).toBeUndefined()
  }
  expect(read({ headroomPercent: 0, unavailablePerService: 0, secret: 'private' })).toEqual(plan([first]))
})
