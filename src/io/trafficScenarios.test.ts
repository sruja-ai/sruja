import { describe, expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'
import { portfolioScan } from './portfolio.ts'
import { trafficScenarios } from './trafficScenarios.ts'

function systemsOf(...groups: Model[][]) {
  const scan = portfolioScan(Date.parse('2026-10-01'), true)
  for (const [i, drawings] of groups.entries()) {
    scan.add({ id: 'private-link-' + i, name: 'System ' + i }, drawings[0] ?? model(),
      drawings.map((drawing, index) => ({ id: 'private-diagram-' + index, name: 'API', model: drawing })), packsOfModel)
  }
  return scan.finish().systems
}
const at = (systems: ReturnType<typeof systemsOf>, factor: number, limit = 100) => trafficScenarios(systems, limit, [factor])[0]
const serves = (peak: number, instances: number) => node('api', 'service', { requestsPerSecond: peak, instances })

describe('trafficScenarios', () => {
  it('counts every service occurrence in every drawing once', () => {
    expect(at(systemsOf(
      [model([serves(50, 1)]), model([serves(50, 1)])],
      [model([serves(50, 1), node('idle', 'service', { requestsPerSecond: 0, instances: 1 })])],
    ), 3)).toEqual({ factor: 3, known: 4, unknown: 0, aboveTarget: 3, extra: 3 })
  })

  it('walks the default factors in order, and the asked ones as asked', () => {
    expect(trafficScenarios(systemsOf([model([serves(100, 1)])]), 100)).toEqual([
      { factor: 1, known: 1, unknown: 0, aboveTarget: 0, extra: 0 },
      { factor: 2, known: 1, unknown: 0, aboveTarget: 1, extra: 1 },
      { factor: 3, known: 1, unknown: 0, aboveTarget: 1, extra: 2 },
      { factor: 5, known: 1, unknown: 0, aboveTarget: 1, extra: 4 },
      { factor: 10, known: 1, unknown: 0, aboveTarget: 1, extra: 9 },
    ])
    expect(trafficScenarios(systemsOf([model([serves(100, 1)])]), 100, [5, 2, 5]).map(scenario => scenario.factor)).toEqual([5, 2, 5])
  })

  it('splits services that meet the target from those above it and those with unknown load', () => {
    const mixed = model([
      serves(100, 1),
      node('idle', 'service', { requestsPerSecond: 0, instances: 2 }),
      node('unrecorded', 'service', { requestsPerSecond: 100 }),
      node('blank', 'service', { instances: 1 }),
      { ...node('guessed', 'service', { requestsPerSecond: 100, instances: 1 }), evidence: { instances: { origin: 'generated' } } },
      node('halved', 'service', { requestsPerSecond: 100, instances: 1.5 }),
    ])
    expect(at(systemsOf([mixed]), 3)).toEqual({ factor: 3, known: 2, unknown: 4, aboveTarget: 1, extra: 2 })
  })

  it('plans from the exact decimals, so a demand on the boundary asks for nothing more', () => {
    const tenths = model([
      node('tenths', 'service', { requestsPerSecond: 0.1, instances: 3 }),
      node('fifths', 'service', { requestsPerSecond: 0.2, instances: 6 }),
      node('just under', 'service', { requestsPerSecond: 0.0999999999, instances: 3 }),
    ])
    expect(at(systemsOf([tenths]), 3, 0.1)).toEqual({ factor: 3, known: 3, unknown: 0, aboveTarget: 0, extra: 0 })
  })

  it('treats an unusable factor or limit as an unknown load for every service', () => {
    for (const [factor, limit] of [[0, 100], [-1, 100], [NaN, 100], [Infinity, 100], [3, 0], [3, -100], [3, NaN], [3, Infinity]] as const) {
      const [scenario] = trafficScenarios(systemsOf([model([serves(50, 1)])]), limit, [factor])
      expect(scenario, factor + 'x at ' + limit).toEqual({ factor, known: 0, unknown: 1, aboveTarget: 0, extra: null })
    }
  })

  it('answers an empty portfolio with nothing counted, and an empty factor list with no scenarios', () => {
    expect(trafficScenarios([], 100)).toEqual([
      { factor: 1, known: 0, unknown: 0, aboveTarget: 0, extra: null },
      { factor: 2, known: 0, unknown: 0, aboveTarget: 0, extra: null },
      { factor: 3, known: 0, unknown: 0, aboveTarget: 0, extra: null },
      { factor: 5, known: 0, unknown: 0, aboveTarget: 0, extra: null },
      { factor: 10, known: 0, unknown: 0, aboveTarget: 0, extra: null },
    ])
    expect(trafficScenarios([], 100, [])).toEqual([])
    expect(at(systemsOf([]), 3)).toEqual({ factor: 3, known: 0, unknown: 0, aboveTarget: 0, extra: null })
  })

  it('adds shortages exactly until the total outgrows a safe integer, then says nothing', () => {
    const vast = (count: number) => systemsOf([model(Array.from({ length: count }, (_, i) =>
      node('vast' + i, 'service', { requestsPerSecond: 2 ** 40, instances: 1 })))])

    expect(at(vast(2), 4096, 1)).toEqual({ factor: 4096, known: 2, unknown: 0, aboveTarget: 2, extra: 9007199254740990 })
    expect(at(vast(3), 4096, 1)).toEqual({ factor: 4096, known: 3, unknown: 0, aboveTarget: 3, extra: null })
  })

  it('keeps up with a portfolio of 100 systems', () => {
    const fleet = systemsOf(...Array.from({ length: 100 }, () => [model([
      serves(100, 1),
      node('unrecorded', 'service', { requestsPerSecond: 100 }),
    ])]))
    expect(at(fleet, 3)).toEqual({ factor: 3, known: 100, unknown: 100, aboveTarget: 100, extra: 200 })
  })

  it('carries the five facts alone, never a name, an id or a link', () => {
    const scenarios = trafficScenarios(systemsOf([model([node('secret-api', 'service', { requestsPerSecond: 50, instances: 1 })])]), 100)
    expect(scenarios.every(scenario => Object.keys(scenario).sort().join() === 'aboveTarget,extra,factor,known,unknown')).toBe(true)
    const text = JSON.stringify(scenarios)
    for (const identity of ['secret', 'private-link', 'private-diagram', 'System 0']) expect(text).not.toContain(identity)
  })
})
