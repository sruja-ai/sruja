import { describe, expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'
import { portfolioFacts, portfolioReport, portfolioScan, withServiceTargets, type CapacityService } from './portfolio.ts'
import { sizingPlan } from './serviceSizing.ts'
import { trafficScenarios } from './trafficScenarios.ts'

const serves = (id: string, peak: number, instances: number) =>
  node(id, 'service', { requestsPerSecond: peak, instances })

function scanOf(...groups: Model[][]) {
  const scan = portfolioScan(Date.parse('2026-10-01'), true)
  for (const [i, drawings] of groups.entries()) {
    scan.add(
      { id: 'private-link-' + i, name: 'System ' + i },
      drawings[0] ?? model(),
      drawings.map((drawing, index) => ({ id: 'private-diagram-' + index, name: 'API', model: drawing })),
      packsOfModel,
    )
  }
  return scan.finish()
}

const drawingOf = (diagram: Model) => scanOf([diagram]).systems[0]!.drawings[0]!

describe('capacity reserve', () => {
  it('defaults omitted reserve to zero headroom and zero unavailable instances', () => {
    const drawing = drawingOf(model([serves('api', 100, 1), serves('idle', 0, 1)]))
    const zero = { headroomPercent: 0, unavailablePerService: 0 }

    expect(sizingPlan(drawing, 3, 100)).toEqual(sizingPlan(drawing, 3, 100, zero))
    expect(sizingPlan(drawing, 3, 100, zero)).toEqual([
      { name: 'api', demand: 300, instances: 1, extra: 2 },
      { name: 'idle', demand: 0, instances: 1, extra: 0 },
    ])

    const systems = scanOf([model([serves('api', 100, 1), serves('idle', 0, 1)])]).systems
    expect(trafficScenarios(systems, 100, [1, 3])).toEqual(trafficScenarios(systems, 100, [1, 3], zero))
  })

  it('adds headroom and unavailable capacity for positive load and floors extra at zero', () => {
    const drawing = drawingOf(model([
      serves('needs-both', 100, 2),
      serves('covered', 100, 5),
      serves('at-floor', 50, 3),
    ]))
    // demand=100, limit=100, headroom=50 -> ceil(100*100/(100*50)) + 2 = 2 + 2 = 4 required.
    // at-floor: demand=50 -> ceil(50*100/(100*50)) + 2 = 1 + 2 = 3 required.
    expect(sizingPlan(drawing, 1, 100, { headroomPercent: 50, unavailablePerService: 2 })).toEqual([
      { name: 'needs-both', demand: 100, instances: 2, extra: 2 },
      { name: 'covered', demand: 100, instances: 5, extra: 0 },
      { name: 'at-floor', demand: 50, instances: 3, extra: 0 },
    ])
  })

  it('requires zero instances for zero demand regardless of valid reserve', () => {
    const drawing = drawingOf(model([
      serves('idle-one', 0, 1),
      serves('idle-warm', 0, 2),
    ]))

    expect(sizingPlan(drawing, 5, 100, { headroomPercent: 99, unavailablePerService: 3 })).toEqual([
      { name: 'idle-one', demand: 0, instances: 1, extra: 0 },
      { name: 'idle-warm', demand: 0, instances: 2, extra: 0 },
    ])
  })

  it('applies exact decimal arithmetic at headroom boundaries', () => {
    const drawing = drawingOf(model([
      serves('exact-tenths', 0.1, 4),
      serves('just-over-tenths', 0.1000000001, 4),
      serves('exact-29', 0.29, 1),
      serves('just-over-29', 0.2900000001, 1),
      serves('exact-99', 0.01, 1),
      serves('double-99', 0.02, 1),
    ]))

    // 0.1 * 3 * 100 / (0.1 * 75) = 30 / 7.5 = 4 exact.
    expect(sizingPlan(drawing, 3, 0.1, { headroomPercent: 25, unavailablePerService: 0 }).slice(0, 2)).toEqual([
      { name: 'exact-tenths', demand: 0.3, instances: 4, extra: 0 },
      { name: 'just-over-tenths', demand: 0.3000000003, instances: 4, extra: 1 },
    ])
    // 0.29 * 100 / (1 * 29) = 1 exact (binary float gives 28.999999999999996).
    expect(sizingPlan(drawing, 1, 1, { headroomPercent: 71, unavailablePerService: 0 }).slice(2, 4)).toEqual([
      { name: 'exact-29', demand: 0.29, instances: 1, extra: 0 },
      { name: 'just-over-29', demand: 0.2900000001, instances: 1, extra: 1 },
    ])
    // 0.01 * 100 / (1 * 1) = 1 exact at the maximum valid headroom of 99%.
    expect(sizingPlan(drawing, 1, 1, { headroomPercent: 99, unavailablePerService: 0 }).slice(4)).toEqual([
      { name: 'exact-99', demand: 0.01, instances: 1, extra: 0 },
      { name: 'double-99', demand: 0.02, instances: 1, extra: 1 },
    ])
  })

  it('treats invalid reserve values and missing load inputs as unknown', () => {
    const drawing = drawingOf(model([
      serves('active', 100, 1),
      serves('idle', 0, 1),
      node('no-instances', 'service', { requestsPerSecond: 100 }),
      node('no-peak', 'service', { instances: 1 }),
    ]))
    const invalidReserves = [
      { headroomPercent: -1, unavailablePerService: 0 },
      { headroomPercent: 100, unavailablePerService: 0 },
      { headroomPercent: 101, unavailablePerService: 0 },
      { headroomPercent: 12.5, unavailablePerService: 0 },
      { headroomPercent: Number.NaN, unavailablePerService: 0 },
      { headroomPercent: Number.POSITIVE_INFINITY, unavailablePerService: 0 },
      { headroomPercent: Number.NEGATIVE_INFINITY, unavailablePerService: 0 },
      { headroomPercent: 0, unavailablePerService: -1 },
      { headroomPercent: 0, unavailablePerService: 1.5 },
      { headroomPercent: 0, unavailablePerService: Number.NaN },
      { headroomPercent: 0, unavailablePerService: Number.POSITIVE_INFINITY },
      { headroomPercent: 0, unavailablePerService: Number.MAX_SAFE_INTEGER + 1 },
    ]

    for (const reserve of invalidReserves) {
      expect(sizingPlan(drawing, 2, 100, reserve), JSON.stringify(reserve)).toEqual([
        { name: 'active', extra: undefined },
        { name: 'idle', extra: undefined },
        { name: 'no-instances', extra: undefined },
        { name: 'no-peak', extra: undefined },
      ])
      expect(trafficScenarios(scanOf([model([serves('active', 100, 1), serves('idle', 0, 1)])]).systems, 100, [2], reserve)).toEqual([
        { factor: 2, known: 0, unknown: 2, aboveTarget: 0, extra: null },
      ])
    }

    expect(sizingPlan(drawing, 2, 100, { headroomPercent: 20, unavailablePerService: 1 })).toEqual([
      { name: 'active', demand: 200, instances: 1, extra: 3 },
      { name: 'idle', demand: 0, instances: 1, extra: 0 },
      { name: 'no-instances', extra: undefined },
      { name: 'no-peak', extra: undefined },
    ])
    expect(sizingPlan(drawing, 0, 100, { headroomPercent: 20, unavailablePerService: 1 }).every(p => p.extra === undefined)).toBe(true)
    expect(sizingPlan(drawing, 2, 0, { headroomPercent: 20, unavailablePerService: 1 }).every(p => p.extra === undefined)).toBe(true)
  })

  it('respects per-service target overrides with reserve and marks invalid overrides unknown', () => {
    const base = scanOf([model([
      serves('custom', 100, 1),
      serves('default-limit', 100, 1),
      serves('bad-target', 100, 1),
    ])])
    const services = base.systems[0]!.drawings[0]!.services
    const targets = new Map<CapacityService, number>([
      [services[0]!, 50],
      [services[2]!, 0],
    ])
    const overridden = withServiceTargets(base, targets)
    const drawing = overridden.systems[0]!.drawings[0]!

    // custom: demand=100, target=50, headroom=50 -> ceil(100*100/(50*50)) + 1 = 4 + 1 = 5 -> extra 4.
    // default-limit: demand=100, target=100, headroom=50 -> ceil(100*100/(100*50)) + 1 = 2 + 1 = 3 -> extra 2.
    expect(sizingPlan(drawing, 1, 100, { headroomPercent: 50, unavailablePerService: 1 })).toEqual([
      { name: 'custom', target: 50, demand: 100, instances: 1, extra: 4 },
      { name: 'default-limit', demand: 100, instances: 1, extra: 2 },
      { name: 'bad-target', target: 0, extra: undefined },
    ])
    expect(trafficScenarios(overridden.systems, 100, [1], { headroomPercent: 50, unavailablePerService: 1 })).toEqual([
      { factor: 1, known: 2, unknown: 1, aboveTarget: 2, extra: 6 },
    ])
  })

  it('returns unknown when required instances exceed MAX_SAFE_INTEGER and null on aggregate overflow', () => {
    const maxSafeDrawing = drawingOf(model([serves('max', Number.MAX_SAFE_INTEGER, 1)]))
    expect(sizingPlan(maxSafeDrawing, 1, 1, { headroomPercent: 0, unavailablePerService: 0 })).toEqual([
      { name: 'max', demand: Number.MAX_SAFE_INTEGER, instances: 1, extra: Number.MAX_SAFE_INTEGER - 1 },
    ])
    expect(sizingPlan(maxSafeDrawing, 1, 1, { headroomPercent: 0, unavailablePerService: 1 })).toEqual([
      { name: 'max', extra: undefined },
    ])

    // 2**47 * 100 = 14_073_748_835_532_800 > Number.MAX_SAFE_INTEGER.
    const headroomOverflow = drawingOf(model([serves('wide', 2 ** 47, 1)]))
    expect(sizingPlan(headroomOverflow, 1, 1, { headroomPercent: 0, unavailablePerService: 0 })).toEqual([
      { name: 'wide', demand: 2 ** 47, instances: 1, extra: 2 ** 47 - 1 },
    ])
    expect(sizingPlan(headroomOverflow, 1, 1, { headroomPercent: 99, unavailablePerService: 0 })).toEqual([
      { name: 'wide', extra: undefined },
    ])

    const halfPlus = scanOf([model([
      serves('a', Math.floor(Number.MAX_SAFE_INTEGER / 2) + 1, 1),
      serves('b', Math.floor(Number.MAX_SAFE_INTEGER / 2) + 1, 1),
    ])])
    // Sum without unavailable = MAX_SAFE_INTEGER - 1 (safe).
    expect(trafficScenarios(halfPlus.systems, 1, [1], { headroomPercent: 0, unavailablePerService: 0 })).toEqual([
      { factor: 1, known: 2, unknown: 0, aboveTarget: 2, extra: Number.MAX_SAFE_INTEGER - 1 },
    ])
    // Adding 1 unavailable per service pushes the aggregate sum to MAX_SAFE_INTEGER + 1 -> null.
    expect(trafficScenarios(halfPlus.systems, 1, [1], { headroomPercent: 0, unavailablePerService: 1 })).toEqual([
      { factor: 1, known: 2, unknown: 0, aboveTarget: 2, extra: null },
    ])
  })

  it('aggregates reserve-adjusted counts across systems and drawings without leaking identities', () => {
    const fleet = scanOf(
      [
        model([serves('api', 50, 1), serves('idle', 0, 1)]),
        model([serves('worker', 100, 2)]),
      ],
      [
        model([serves('edge', 50, 4), node('unrecorded', 'service', { requestsPerSecond: 50 })]),
      ],
    )
    // At factor 1, limit 100, headroom 50, unavailable 1:
    // api: ceil(50*100/(100*50))+1 = 2, instances 1 -> extra 1 (above)
    // idle: demand 0 -> required 0, instances 1 -> extra 0
    // worker: ceil(100*100/(100*50))+1 = 3, instances 2 -> extra 1 (above)
    // edge: ceil(50*100/(100*50))+1 = 2, instances 4 -> extra 0
    // unrecorded: unknown
    const result = trafficScenarios(fleet.systems, 100, [1], { headroomPercent: 50, unavailablePerService: 1 })
    expect(result).toEqual([
      { factor: 1, known: 4, unknown: 1, aboveTarget: 2, extra: 2 },
    ])
    expect(Object.keys(result[0]!).sort()).toEqual(['aboveTarget', 'extra', 'factor', 'known', 'unknown'])
    const serialized = JSON.stringify(result)
    for (const secret of ['private-link', 'private-diagram', 'System 0', 'api', 'worker', 'edge']) {
      expect(serialized).not.toContain(secret)
    }
  })
})

it('keeps the exported assumptions, attention flags and traffic totals aligned with each plan', () => {
  const portfolio = scanOf([model([serves('api', 100, 1)])])
  const reserve = { headroomPercent: 20, unavailablePerService: 0 }
  const rows = portfolioFacts(portfolio, 1, 100, reserve)
  const report = portfolioReport(portfolio, rows, 1, 100)
  expect(report.scenario.reserve).toEqual(reserve)
  expect(report.systems[0]?.diagrams[0]?.plan?.[0]?.extra).toBe(1)
  expect(report.trafficScenarios[0]?.extra).toBe(1)
  expect(report.systems[0]?.attention).toContain('More instances needed')

  const reset = portfolioReport(portfolio, rows, 1, 100, { headroomPercent: 0, unavailablePerService: 0 })
  expect(reset.scenario).not.toHaveProperty('reserve')
  expect(reset.systems[0]?.diagrams[0]?.plan?.[0]?.extra).toBe(0)
  expect(reset.trafficScenarios[0]?.extra).toBe(0)
  expect(reset.systems[0]?.attention).not.toContain('More instances needed')
})
