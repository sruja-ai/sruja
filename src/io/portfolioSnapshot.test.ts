import { expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { model, node } from '../testing/fixtures.ts'
import { portfolioFacts, portfolioReport, portfolioScan } from './portfolio.ts'
import { comparePortfolio, readPortfolioSnapshot } from './portfolioSnapshot.ts'

const baseline = '2026-01-01T00:00:00.000Z'
const later = '2026-02-01T00:00:00.000Z'
function report(scannedAt = baseline) {
  const scan = portfolioScan(Date.parse(scannedAt), true)
  const drawing = model([node('svc', 'service')])
  scan.add({ name: 'Checkout', id: 'private-id' }, drawing, [{ id: 'private-diagram', name: 'Flow', model: drawing }], packsOfModel)
  const result = scan.finish()
  return portfolioReport(result, portfolioFacts(result, 1, 100), 1, 100)
}

it('compares the actual exported schema and distinguishes missing task counts from zero', () => {
  const early = report()
  const current = report(later)
  Object.assign(current.systems[0]!, { openFollowUps: 0, overdueFollowUps: 0, owner: 'Platform' })
  const left = readPortfolioSnapshot(JSON.parse(JSON.stringify(early)))!
  const right = readPortfolioSnapshot(current)!
  expect(comparePortfolio(left, right)).toMatchObject({ matched: 1, changes: [{ name: 'Checkout', details: [
    'Owner · Unassigned → Platform', 'Open follow-ups · unknown → 0', 'Overdue follow-ups · unknown → 0',
  ] }] })
  expect(comparePortfolio(right, left)).toHaveProperty('error')
  expect(comparePortfolio(left, left)).toHaveProperty('error')
  expect(comparePortfolio(left, { ...right, scope: 'On this device' })).toHaveProperty('error')
})

it('marks missing controls, incomplete scans and changes in policy scope', () => {
  const old = report()
  const current = report(later)
  const control = { check: 'risk/backup', owner: 'Risk', reviewBy: '2025-12-01', overdue: true, evidenceRequested: true }
  old.systems[0]!.diagrams[0]!.controls.push(control)
  current.systems[0]!.diagrams[0]!.controls.push({ ...control, reviewBy: undefined, overdue: false, owner: '', evidenceRequested: false })
  const left = readPortfolioSnapshot(old)!
  const right = readPortfolioSnapshot({ ...current, complete: false, total: 2 })!
  expect(comparePortfolio(left, right)).toMatchObject({ partial: true, filtered: true, changes: [{ details: [
    'Overdue controls · 1 → 0', 'Controls without owner · 0 → 1', 'Controls without review date · 0 → 1', 'Controls without evidence request · 0 → 1',
  ] }] })
  const removed = readPortfolioSnapshot(report(later))!
  expect(comparePortfolio(left, removed)).toMatchObject({ changes: [{ details: expect.arrayContaining([expect.stringContaining('coverage changed')]) }] })
})

it('never matches ambiguous or blank names and separates unmatched names', () => {
  const earlier = readPortfolioSnapshot(report())!
  const current = readPortfolioSnapshot(report(later))!
  const row = earlier.systems[0]!
  earlier.systems.push(row, { ...row, name: '' }, { ...row, name: 'Before' })
  current.systems.push({ ...row, name: 'After' })
  expect(comparePortfolio(earlier, current)).toMatchObject({
    matched: 0, changes: [], ambiguous: ['(unnamed)', 'Checkout'], earlierOnly: ['Before'], currentOnly: ['After'],
  })
})

it('rejects malformed dates, counts, scopes and inventories without retaining unrelated content', () => {
  const base = report()
  const system = base.systems[0]!
  const diagram = system.diagrams[0]!
  expect(JSON.stringify(readPortfolioSnapshot({ ...base, secret: 'sensitive' }))).not.toContain('sensitive')
  for (const invalid of [{ total: 0 }, { scope: 'unknown' }, { scannedAt: '2026-02-30T00:00:00Z' },
    { systems: [{ ...system, openFollowUps: 0, overdueFollowUps: 1 }] },
    ...[{ blockers: -1 }, { unverified: 0.1 }, { policyFindings: '3' }, { controls: null }, { policies: [{}] }]
      .map(fields => ({ systems: [{ ...system, diagrams: [{ ...diagram, ...fields }] }] })),
  ]) expect(readPortfolioSnapshot({ ...base, ...invalid })).toBeNull()
})

it('shows a new publication awaiting its own review after an approval', () => {
  const early = report()
  const current = report(later)
  Object.assign(early.systems[0]!, { version: 1, standing: { outcome: 'approved', total: 2, approved: 2, changes: 0, lastApproved: 1 } })
  Object.assign(current.systems[0]!, { version: 2, standing: { outcome: 'unrequested', total: 0, approved: 0, changes: 0, lastApproved: 1 } })
  const result = comparePortfolio(readPortfolioSnapshot(early)!, readPortfolioSnapshot(current)!)
  expect(result).toMatchObject({ changes: [{ details: [expect.stringContaining('→ v2 · No review requested · Last approved v1')] }] })
  current.systems[0]!.standing!.outcome = 'approved'
  expect(readPortfolioSnapshot(current)).toBeNull()
})

it('compares capacity only with matching targets, peak multiplier, service inventory and complete inputs', () => {
  const at = (time: string, extra: number | undefined, target?: number, name = 'Store', peakMultiplier = 3) => {
    const base = report(time)
    base.scenario.peakMultiplier = peakMultiplier
    Object.assign(base.systems[0]!.diagrams[0]!, { plan: [{ name, extra, target }] })
    return readPortfolioSnapshot(base)!
  }
  const early = at(baseline, 4)
  expect(comparePortfolio(early, at(later, 1))).toMatchObject({ changes: [{ details: ['Extra instances at the selected peak · 4 → 1'] }] })
  for (const next of [at(later, 1, 250), at(later, 1, 100, 'Checkout'), at(later, 1, 100, 'Store', 5)]) {
    expect(comparePortfolio(early, next)).toMatchObject({ changes: [{ details: [expect.stringContaining('not comparable')] }] })
  }
  expect(comparePortfolio(early, at(later, undefined))).toMatchObject({ changes: [{ details: [expect.stringContaining('Unknown service loads · 0 → 1')] }] })
  expect(comparePortfolio(early, at(later, -1))).toMatchObject({ changes: [{ details: [expect.stringContaining('unavailable')] }] })
})

it('keeps affected-system trends but skips incompatible legacy blocker counts', () => {
  const before = { ...report(), blockerUnit: undefined }
  before.systems[0]!.diagrams[0]!.blockers = 8
  const after = report(later)
  after.systems[0]!.diagrams[0]!.blockers = 2
  const result = comparePortfolio(readPortfolioSnapshot(before)!, readPortfolioSnapshot(after)!)
  expect(result).toMatchObject({ trend: { blockers: { before: 1, after: 1 } }, changes: [
    { details: ['Blocker totals use different units (places and cards).'] },
  ] })
  expect(readPortfolioSnapshot({ ...after, blockerUnit: 'unknown' })).toBeNull()
})
