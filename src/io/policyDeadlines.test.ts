import { expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { recordFingerprint } from '../rules/policyRecordStanding.ts'
import { ACCESS, decision, ledgerModel } from '../testing/policyRecords.ts'
import { policyDeadlines } from './policyDeadlines.ts'
import { portfolioFacts, portfolioReport, portfolioScan } from './portfolio.ts'
import { comparePortfolio, readPortfolioSnapshot } from './portfolioSnapshot.ts'

function review(day: number) {
  const at = new Date(2028, 1, day, 23, 30).getTime()
  const scan = portfolioScan(at, false)
  const model = ledgerModel()
  const rule = { ...ACCESS.rules[0]!, control: { owner: 'Risk', reviewBy: '2028-03-07' } }
  model.policies = [{ ...ACCESS, rules: [rule] }]
  model.policyRecords = ['ledger', 'archive'].map(target => decision({
    target, id: 'private-' + target, about: recordFingerprint(model, rule, target), decision: 'exception', until: '2028-02-29',
  }))
  scan.add({ id: 'sys', name: 'Billing' }, model, [{ id: 'diagram', name: 'Payments', model }], packsOfModel)
  const result = scan.finish()
  const rows = portfolioFacts(result, 1, 100)
  return { at, rows, report: portfolioReport(result, rows, 1, 100) }
}

it('groups distinct exceptions through their last local day and includes exactly the horizon', () => {
  const { rows, at, report } = review(29)
  expect(policyDeadlines(rows, at, 7)).toMatchObject({ today: '2028-02-29', through: '2028-03-07', items: [
    { count: 2, check: 'access/readers', owner: 'Risk', overdue: false, due: '2028-02-29' },
    { count: 0, check: 'access/readers', owner: 'Risk', overdue: false, due: '2028-03-07' },
  ] })
  expect(policyDeadlines(rows, at, 6).items).toHaveLength(1)
  expect(JSON.stringify(report)).not.toMatch(/exceptionDates|private-ledger|private-archive|Asha/)
  const next = review(30)
  expect(policyDeadlines(next.rows, next.at, 7).items[0]?.overdue).toBe(true)
  expect(comparePortfolio(readPortfolioSnapshot(report)!, readPortfolioSnapshot(next.report)!)).toMatchObject({
    changes: [{ details: ['Active exceptions · 2 → 0', 'Expired exceptions · 0 → 2'] }],
  })
})

it('distinguishes absent record counts from zero and rejects invalid or overflowing aggregates', () => {
  const { report } = review(28)
  const diagrams = report.systems[0]!.diagrams
  const first = diagrams[0]!
  diagrams.push({ ...first, evidence: { ...first.evidence } })
  const snapshot = () => readPortfolioSnapshot(report)
  expect(snapshot()?.systems[0]?.evidence?.exceptions).toBe(4)
  for (const n of [NaN, -1, 0.5, Number.MAX_SAFE_INTEGER]) {
    first.evidence.exceptions = n
    expect(snapshot()).toBeNull()
  }
  Reflect.deleteProperty(first, 'evidence')
  expect(snapshot()?.systems[0]?.evidence).toBeUndefined()
  expect(comparePortfolio(snapshot()!, readPortfolioSnapshot(review(29).report)!)).toMatchObject({
    changes: [{ details: expect.arrayContaining(['Policy record counts unavailable in the earlier report.']) }],
  })
})
