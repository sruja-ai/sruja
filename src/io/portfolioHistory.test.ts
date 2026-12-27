import { describe, expect, it } from 'vitest'
import { portfolioHistory } from './portfolioHistory.ts'
import type { PortfolioSnapshot } from './portfolioSnapshot.ts'

type SnapshotRow = PortfolioSnapshot['systems'][number]

const D1 = '2026-01-01T00:00:00.000Z'
const D2 = '2026-02-01T00:00:00.000Z'
const D3 = '2026-03-01T00:00:00.000Z'
const D4 = '2026-04-01T00:00:00.000Z'

const DEFAULT_INVENTORY = JSON.stringify([['Flow', ['["sec","1"]']]])

const evidence = (expired: number) => ({
  exceptions: 0,
  expired,
  reopen: 0,
  changeNeeded: 0,
  disputed: 0,
  detached: 0,
  unreadable: 0,
})

const row = (name: string, overrides: Partial<SnapshotRow> = {}): SnapshotRow => ({
  name,
  owner: 'PrivateOwner',
  inventory: DEFAULT_INVENTORY,
  blockers: 0,
  unverified: 0,
  policyFindings: 0,
  setAside: 0,
  controls: 1,
  missingOwner: 0,
  missingDate: 0,
  missingEvidence: 0,
  overdueControls: 0,
  openFollowUps: 0,
  overdueFollowUps: 0,
  evidence: evidence(0),
  ...overrides,
})

const snapshot = (
  scannedAt: string,
  systems: SnapshotRow[],
  overrides: Partial<Omit<PortfolioSnapshot, 'scannedAt' | 'systems'>> = {},
): PortfolioSnapshot => ({
  scannedAt,
  scope: 'Listed Workspace links',
  complete: true,
  total: systems.length,
  systems,
  ...overrides,
})

describe('portfolioHistory', () => {
  it('returns errors for no earlier reports, mismatched scope, duplicate timestamps, and non-earlier files', () => {
    const base = snapshot(D1, [row('Checkout')])
    const mid = snapshot(D2, [row('Checkout')])
    const current = snapshot(D3, [row('Checkout')])

    expect(portfolioHistory([], current)).toEqual({ error: expect.any(String) })
    expect(portfolioHistory([snapshot(D1, [row('Checkout')], { scope: 'On this device' })], current)).toEqual({
      error: expect.any(String),
    })
    expect(portfolioHistory([base, snapshot(D1, [row('Checkout')])], current)).toEqual({
      error: expect.any(String),
    })
    // Same instant in a different ISO string representation is also a duplicate timestamp.
    expect(portfolioHistory([snapshot('2026-01-01T00:00:00Z', [row('Checkout')]), base], current)).toEqual({
      error: expect.any(String),
    })
    expect(portfolioHistory([base, current], current)).toEqual({ error: expect.any(String) })
    expect(portfolioHistory([mid, snapshot(D4, [row('Checkout')])], current)).toEqual({
      error: expect.any(String),
    })
  })

  it('orders unsorted earlier snapshots ascending with current last and aligns affected counts', () => {
    const s1 = snapshot(D1, [
      row('Alpha', { blockers: 2, overdueControls: 1, evidence: evidence(0), overdueFollowUps: 0 }),
      row('Beta', { blockers: 0, overdueControls: 0, evidence: evidence(3), overdueFollowUps: 2 }),
    ])
    const s2 = snapshot(D2, [
      row('Alpha', { blockers: 0, overdueControls: 2, evidence: evidence(1), overdueFollowUps: 1 }),
      row('Beta', { blockers: 1, overdueControls: 1, evidence: evidence(0), overdueFollowUps: 0 }),
    ])
    const current = snapshot(D3, [
      row('Alpha', { blockers: 3, overdueControls: 0, evidence: evidence(0), overdueFollowUps: 0 }),
      row('Beta', { blockers: 4, overdueControls: 0, evidence: evidence(2), overdueFollowUps: 1 }),
    ])

    const result = portfolioHistory([s2, s1], current)
    expect(result).toEqual({
      dates: [D1, D2, D3],
      matched: 2,
      partial: false,
      filtered: false,
      series: {
        blockers: { compared: 2, affected: [1, 1, 2] },
        overdueControls: { compared: 2, affected: [1, 2, 0] },
        expired: { compared: 2, affected: [1, 1, 1] },
        overdueFollowUps: { compared: 2, affected: [1, 1, 1] },
      },
    })
  })

  it('matches only unique exact nonblank names with unchanged inventory on every date', () => {
    const altInventory = JSON.stringify([['Flow', ['["sec","2"]']]])
    const s1 = snapshot(D1, [
      row('Valid', { blockers: 1 }),
      row('InventoryChanged', { blockers: 1 }),
      row('Dup', { blockers: 1 }),
      row('Dup', { blockers: 1 }),
      row('   ', { blockers: 1 }),
      row('', { blockers: 1 }),
      row('OnlyEarly', { blockers: 1 }),
      row('CaseCheck', { blockers: 1 }),
      row('TrimCheck', { blockers: 1 }),
    ])
    const s2 = snapshot(D2, [
      row('Valid', { blockers: 0 }),
      row('InventoryChanged', { blockers: 1, inventory: altInventory }),
      row('Dup', { blockers: 1 }),
      row('   ', { blockers: 1 }),
      row('', { blockers: 1 }),
      row('casecheck', { blockers: 1 }),
      row('TrimCheck ', { blockers: 1 }),
    ])
    const current = snapshot(D3, [
      row('Valid', { blockers: 2 }),
      row('InventoryChanged', { blockers: 1 }),
      row('Dup', { blockers: 1 }),
      row('   ', { blockers: 1 }),
      row('', { blockers: 1 }),
      row('CaseCheck', { blockers: 1 }),
      row('TrimCheck', { blockers: 1 }),
      row('OnlyCurrent', { blockers: 1 }),
    ])

    const result = portfolioHistory([s1, s2], current)
    expect(result).toEqual({
      dates: [D1, D2, D3],
      matched: 1,
      partial: false,
      filtered: false,
      series: {
        blockers: { compared: 1, affected: [1, 0, 1] },
        overdueControls: { compared: 1, affected: [0, 0, 0] },
        expired: { compared: 1, affected: [0, 0, 0] },
        overdueFollowUps: { compared: 1, affected: [0, 0, 0] },
      },
    })
  })

  it('excludes a system from a metric across all dates when any date is missing that metric', () => {
    const s1 = snapshot(D1, [
      row('Complete', { blockers: 1, overdueControls: 1, evidence: evidence(1), overdueFollowUps: 1 }),
      row('NoEvidenceMid', { blockers: 1, overdueControls: 0, evidence: evidence(2), overdueFollowUps: 1 }),
      row('NullTasksEnd', { blockers: 0, overdueControls: 1, evidence: evidence(1), overdueFollowUps: 2 }),
      row('AllMissing', { blockers: 1, overdueControls: 1, evidence: undefined, overdueFollowUps: null, openFollowUps: null }),
    ])
    const s2 = snapshot(D2, [
      row('Complete', { blockers: 0, overdueControls: 1, evidence: evidence(0), overdueFollowUps: 0 }),
      row('NoEvidenceMid', { blockers: 1, overdueControls: 1, evidence: undefined, overdueFollowUps: 0 }),
      row('NullTasksEnd', { blockers: 1, overdueControls: 0, evidence: evidence(0), overdueFollowUps: 0 }),
      row('AllMissing', { blockers: 0, overdueControls: 0, evidence: evidence(1), overdueFollowUps: 1, openFollowUps: 1 }),
    ])
    const current = snapshot(D3, [
      row('Complete', { blockers: 1, overdueControls: 0, evidence: evidence(1), overdueFollowUps: 1 }),
      row('NoEvidenceMid', { blockers: 0, overdueControls: 1, evidence: evidence(1), overdueFollowUps: 1 }),
      row('NullTasksEnd', { blockers: 1, overdueControls: 1, evidence: evidence(1), overdueFollowUps: null, openFollowUps: null }),
      row('AllMissing', { blockers: 1, overdueControls: 0, evidence: evidence(1), overdueFollowUps: 1, openFollowUps: 1 }),
    ])

    const result = portfolioHistory([s1, s2], current)
    expect(result).toEqual({
      dates: [D1, D2, D3],
      matched: 4,
      partial: false,
      filtered: false,
      series: {
        blockers: { compared: 4, affected: [3, 2, 3] },
        overdueControls: { compared: 4, affected: [3, 2, 2] },
        expired: { compared: 2, affected: [2, 0, 2] },
        overdueFollowUps: { compared: 2, affected: [2, 0, 2] },
      },
    })
  })

  it('sets partial when any snapshot is incomplete and filtered when any snapshot is a subset', () => {
    const complete = snapshot(D1, [row('Checkout')])
    const partialMid = snapshot(D2, [row('Checkout')], { complete: false })
    const filteredEnd = snapshot(D3, [row('Checkout')], { total: 5 })

    expect(portfolioHistory([complete, partialMid], snapshot(D3, [row('Checkout')]))).toMatchObject({
      partial: true,
      filtered: false,
    })
    expect(portfolioHistory([complete], filteredEnd)).toMatchObject({
      partial: false,
      filtered: true,
    })
    expect(portfolioHistory([partialMid], filteredEnd)).toMatchObject({
      partial: true,
      filtered: true,
    })
  })

  it('handles 100 systems deterministically with mixed inventory, evidence, and follow-up availability', () => {
    const makeSystems = (dateIndex: number) => Array.from({ length: 100 }, (_, i) => {
      const name = `System-${String(i).padStart(3, '0')}`
      const inventory = i >= 90 && dateIndex === 1
        ? JSON.stringify([['Flow', ['["sec","2"]']]])
        : DEFAULT_INVENTORY
      const hasEvidence = !(i < 20 && dateIndex === 1)
      const hasTasks = !(i >= 20 && i < 30 && dateIndex === 2)
      return row(name, {
        inventory,
        blockers: i % 2 === 0 ? 1 : 0,
        overdueControls: i % 4 === 0 ? 1 : 0,
        evidence: hasEvidence ? evidence(i % 5 === 0 ? 1 : 0) : undefined,
        openFollowUps: hasTasks ? 1 : null,
        overdueFollowUps: hasTasks ? (i % 3 === 0 ? 1 : 0) : null,
      })
    })

    const result = portfolioHistory(
      [snapshot(D1, makeSystems(0)), snapshot(D2, makeSystems(1))],
      snapshot(D3, makeSystems(2)),
    )
    expect('error' in result).toBe(false)
    if ('error' in result) return

    // Systems 90..99 changed inventory on D2 -> 90 matched systems (indices 0..89).
    expect(result.matched).toBe(90)
    // Even indices in 0..89 -> 45 systems with blockers.
    expect(result.series.blockers).toEqual({ compared: 90, affected: [45, 45, 45] })
    // Multiples of 4 in 0..89 -> 23 systems (0, 4, ..., 88).
    expect(result.series.overdueControls).toEqual({ compared: 90, affected: [23, 23, 23] })
    // Indices 20..89 have evidence every date (70); multiples of 5 in 20..89 -> 14 systems.
    expect(result.series.expired).toEqual({ compared: 70, affected: [14, 14, 14] })
    // Indices 0..19 and 30..89 have tasks every date (80); multiples of 3 -> 7 + 20 = 27 systems.
    expect(result.series.overdueFollowUps).toEqual({ compared: 80, affected: [27, 27, 27] })
  })

  it('returns only aggregate allowlisted fields without leaking names, owners, or inventories', () => {
    const s1 = snapshot(D1, [
      row('SecretProjectAlpha', {
        owner: 'SecretTeamOwner',
        inventory: JSON.stringify([['SecretDiagram', ['["secret-policy","9"]']]]),
        blockers: 2,
      }),
    ])
    const current = snapshot(D2, [
      row('SecretProjectAlpha', {
        owner: 'SecretTeamOwner',
        inventory: JSON.stringify([['SecretDiagram', ['["secret-policy","9"]']]]),
        blockers: 0,
      }),
    ])

    const result = portfolioHistory([s1], current)
    expect('error' in result).toBe(false)
    if ('error' in result) return

    expect(Object.keys(result).sort()).toEqual(['dates', 'filtered', 'matched', 'partial', 'series'])
    expect(Object.keys(result.series).sort()).toEqual(['blockers', 'expired', 'overdueControls', 'overdueFollowUps'])
    for (const metric of Object.values(result.series)) {
      expect(Object.keys(metric).sort()).toEqual(['affected', 'compared'])
    }
    const serialized = JSON.stringify(result)
    for (const secret of ['SecretProjectAlpha', 'SecretTeamOwner', 'SecretDiagram', 'secret-policy']) {
      expect(serialized).not.toContain(secret)
    }
  })
})
