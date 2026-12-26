import { expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { model, node } from '../testing/fixtures.ts'
import { portfolioScan, portfolioReport, portfolioFacts, withServiceTargets } from './portfolio.ts'
import { comparePortfolio, readPortfolioSnapshot } from './portfolioSnapshot.ts'
import { portfolioBrief } from './portfolioBrief.ts'

function scan(at: string, names = ['Secret system']) {
  const portfolio = portfolioScan(Date.parse(at), true)
  for (const [i, name] of names.entries()) {
    const drawing = model([node('Secret service', 'service', { requestsPerSecond: 160, instances: 2 }), node('Secret load', 'service')])
    drawing.about = { owner: 'Secret owner' }
    portfolio.add({
      id: 'Secret link ' + i, name, version: 1, standing: i ? null : { outcome: 'approved', total: 2, approved: 2, changes: 0, lastApproved: 1 },
      tasks: i ? null : [{ owner: 'Secret task owner', due: '2026-01-02', thread: 'Secret thread', version: 1 }],
    }, drawing, [{ id: 'Secret diagram', name: 'Secret flow', model: drawing }], packsOfModel)
  }
  const result = portfolio.finish()
  const service = result.systems[0]!.drawings[0]!.services[0]!
  const rows = portfolioFacts(withServiceTargets(result, new Map([[service, 240]])), 3, 100)
  return portfolioReport(result, rows, 3, 100)
}

const first = '2026-01-01T12:00:00Z'
const later = '2026-01-05T12:00:00Z'

it('keeps names and untrusted labels out of a filtered, incomplete leadership brief', () => {
  const report = scan(later, ['Secret A', 'Secret B'])
  report.complete = false
  report.total = 3
  report.unavailable = 2
  report.systems[0]!.attention.push('Secret alert')
  const text = portfolioBrief(report, null, null)
  expect(text).not.toContain('Secret')
  for (const value of ['2 of 3', 'Incomplete scan · 2 unavailable', 'Filtered selection', 'Approval data available for 1 of 2',
    'Task data available for 1 of 2', '1 open task · 1 overdue', '1 individual target', '2 service entries sized · 2 unknown',
    '3 additional instances', 'Validate service targets']) expect(text).toContain(value)
})

it('shows unknown coverage without claiming zero work or zero approvals', () => {
  const report = scan(later)
  const row = report.systems[0]!
  Object.assign(row, { standing: undefined, openFollowUps: undefined, overdueFollowUps: undefined })
  const text = portfolioBrief(report, null, null)
  expect(text).toContain('Task data available for 0 of 1')
  expect(text).not.toMatch(/0 open tasks|0 approved/)
  expect(portfolioBrief({ ...report, systems: [] }, null, null)).toContain('No systems selected')
})

it('compares identical inventories only, with a separate denominator for each available measure', () => {
  const names = ['Secret A', 'Secret B', 'Secret C', 'Secret D', 'Secret D']
  const old = scan(first, names)
  const current = scan(later, names)
  old.systems[0]!.owner = 'Secret\nPretend approved'
  old.systems[0]!.diagrams[0]!.blockers = 3
  old.systems[1]!.diagrams[0]!.name = 'Different'
  Reflect.deleteProperty(old.systems[2]!.diagrams[0]!, 'evidence')
  const left = readPortfolioSnapshot(old)!
  const right = readPortfolioSnapshot(current)!
  const text = portfolioBrief(current, left, comparePortfolio(left, right))
  expect(text).not.toMatch(/Secret|Pretend|Different/)
  expect(text).toContain('3 unique name matches')
  expect(text).toContain('With blockers · 1 → 0 of 2 compared')
  expect(text).toContain('With expired exceptions · 0 → 0 of 1 compared')
  expect(text).toContain('With overdue tasks · 0 → 1 of 1 compared')
})

it('omits cross-source trends and distinguishes unknown sizing from zero additional instances', () => {
  const old = readPortfolioSnapshot(scan(first))!
  old.scope = 'On this device'
  const report = scan(later)
  report.trafficScenarios = [{ factor: 3, known: 0, unknown: 2, aboveTarget: 0, extra: null }]
  const text = portfolioBrief(report, old, comparePortfolio(old, readPortfolioSnapshot(report)!))
  expect(text).toContain('Comparison unavailable')
  expect(text).toContain('Additional instances unknown')
  expect(text).not.toMatch(/→|0 additional instances/)
})
