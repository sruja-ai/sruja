import { ACCESS, decision, ledgerModel, restrictedEvidence } from '../testing/policyRecords.ts'
import { recordFingerprint } from '../rules/policyRecordStanding.ts'
import { describe, expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { findingKey } from '../rules/types.ts'
import { mergeFindings, questionKey, runRules } from '../rules/engine.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { portfolioScan, portfolioFacts, portfolioReport, withServiceTargets } from './portfolio.ts'

const now = Date.parse('2026-10-01')
function each(...models: Model[]) {
  const scan = portfolioScan(now, true)
  for (const [i, root] of models.entries()) {
    scan.add({ id: 'private-link-' + i, name: 'System ' + i }, root, [{ id: 'private-diagram', name: 'API', model: root }], packsOfModel)
  }
  return scan.finish()
}
const policy: Policy = {
  schemaVersion: 1, id: 'risk', name: 'Backups', version: '1', maintainer: 'Risk', description: '',
  rules: [{ id: 'owner', appliesTo: ['database'], severity: 'warn', question: 'Owner?', why: 'Routing' }],
}
const store = { ...model([node('db', 'database')]), policies: [policy] }

describe('system portfolio', () => {
  it('keeps put-aside invariants in the blocker count and flags missing evidence separately', () => {
    const drawing = model([node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', { retries: 2, timeoutMs: 4000 }), { ...edge('b', 'c', { retries: 2, timeoutMs: 1000 }), evidence: { retries: { origin: 'inferred' } } }])
    drawing.dismissed = runRules(drawing, packsOfModel(drawing)).filter(f => f.kind === 'invariant').map(findingKey)
    expect(drawing.dismissed).toEqual(expect.arrayContaining(['core-retry-amplification:b->c', 'core-unconfirmed-evidence:b->c']))
    expect(each(drawing).systems[0]?.drawings[0]).toMatchObject({ blockers: 2, unverified: 2, setAside: 2 })
  })

  it('flags conflicting definitions on each affected system and excludes answered policy findings', () => {
    const asked = mergeFindings(runRules(store, packsOfModel(store))).find(q => q.packId === 'policy/risk')!
    const answered = { ...store, comments: [{ id: 'one', author: 'QA', at: '2026-01-01', text: 'private words', target: questionKey(asked) }] }
    const report = each(answered, { ...store, policies: [{ ...policy, name: 'Changed' }] }, { ...store, policies: [{ ...policy, version: '2' }] })
    const rows = portfolioFacts(report, 1, 100)
    expect(rows.map(row => row.flags['Policy definition conflict'])).toEqual([true, true, false])
    expect(rows.map(row => row.system.drawings[0]?.policyFindings)).toEqual([0, 1, 1])
    const exported = JSON.stringify(portfolioReport(report, rows.slice(0, 1), 1, 100))
    for (const secret of ['private-link', 'private-diagram', 'private words', 'System 1', 'Owner?', 'Routing']) expect(exported).not.toContain(secret)
  })

  it('does not count an incomplete deployment comparison, untrusted date or missing pack as current coverage', () => {
    const report = each({ ...store, about: { owner: '   ' }, checked: { by: 'A', at: 'invalid' },
      deployed: { scope: 'prod', mappings: {}, ignored: [], last: { at: '2026-01-02', partial: true, unresolved: 0 } },
      packs: [{ id: 'core', version: '999' }] })
    expect(report.complete).toBe(false)
    expect(portfolioFacts(report, 1, 100)[0]?.flags).toMatchObject({
      'No owner': true, 'Review due or changed': true, 'Missing or partial deployment': true, 'Deployment differences': false,
    })
  })

  it('rounds up per service and separates zero from absent or unconfirmed sizing', () => {
    const sized = model([
      node('one', 'service', { requestsPerSecond: 101, instances: 2 }),
      node('none', 'service', { requestsPerSecond: 0, instances: 2 }),
      node('missing', 'service', { requestsPerSecond: 100 }),
      { ...node('guess', 'service', { requestsPerSecond: 100, instances: 1 }), evidence: { instances: { origin: 'generated' } } },
    ])
    const row = portfolioFacts(each(sized), 3, 100)[0]!
    expect(row.plans[0]?.map(plan => plan.extra)).toEqual([2, 0, undefined, undefined])
    expect(row.flags['More instances needed']).toBe(true)
    expect(row.flags['Unknown service load']).toBe(true)
  })

  it('plans from the exact decimals, so demand on an instance boundary needs nothing more', () => {
    const sized = model([
      node('tenths', 'service', { requestsPerSecond: 0.1, instances: 3 }),
      node('fifths', 'service', { requestsPerSecond: 0.2, instances: 6 }),
      node('just under', 'service', { requestsPerSecond: 0.0999999999, instances: 3 }),
    ])
    const row = portfolioFacts(each(sized), 3, 0.1)[0]!
    expect(row.plans[0]).toEqual([
      { name: 'tenths', demand: 0.3, instances: 3, extra: 0 },
      { name: 'fifths', demand: 0.6, instances: 6, extra: 0 },
      { name: 'just under', demand: 0.2999999997, instances: 3, extra: 0 },
    ])
    expect(row.flags).toMatchObject({ 'More instances needed': false, 'Unknown service load': false, 'No recorded services': false })
  })

  it('still rounds up demand that is genuinely above what the recorded instances carry', () => {
    const sized = model([
      node('above', 'service', { requestsPerSecond: 0.1000000001, instances: 3 }),
      node('short', 'service', { requestsPerSecond: 0.1, instances: 2 }),
      node('spare', 'service', { requestsPerSecond: 0.1, instances: 4 }),
    ])
    const row = portfolioFacts(each(sized), 3, 0.1)[0]!
    expect(row.plans[0]).toEqual([
      { name: 'above', demand: 0.3000000003, instances: 3, extra: 1 },
      { name: 'short', demand: 0.3, instances: 2, extra: 1 },
      { name: 'spare', demand: 0.3, instances: 4, extra: 0 },
    ])
    expect(row.flags['More instances needed']).toBe(true)
  })

  it('flags a system that records no services, apart from one whose services meet the target', () => {
    const report = each(model([node('db', 'database')]), model([node('api', 'service', { requestsPerSecond: 30, instances: 1 })]))
    const rows = portfolioFacts(report, 3, 100)
    const capacity = (name: string) => {
      const { plans, flags } = rows.find(row => row.system.name === name)!
      return [plans[0]?.length, flags['More instances needed'], flags['Unknown service load'], flags['No recorded services']]
    }
    expect(capacity('System 0')).toEqual([0, false, false, true])
    expect(capacity('System 1')).toEqual([1, false, false, false])
    const attention = portfolioReport(report, rows, 3, 100).systems.map(system => system.attention)
    expect(attention[0]).toContain('No recorded services')
    expect(attention[1]).not.toContain('No recorded services')
    expect(JSON.stringify(attention)).not.toContain('private-')
  })

  it('treats an unusable scenario or service figure as unknown instead of as meeting the target', () => {
    const sized = model([
      node('api', 'service', { requestsPerSecond: 50, instances: 1 }),
      node('idle', 'service', { requestsPerSecond: 0, instances: 1 }),
      node('half', 'service', { requestsPerSecond: 100, instances: 1.5 }),
      { ...node('guess', 'service', { requestsPerSecond: 100, instances: 1 }), evidence: { requestsPerSecond: { origin: 'generated' } } },
      node('debt', 'service', { requestsPerSecond: -5, instances: 1 }),
      node('vast', 'service', { requestsPerSecond: 1e21, instances: 1 }),
    ])
    const report = each(sized)
    expect(portfolioFacts(report, 3, 100)[0]?.plans[0]?.map(plan => plan.extra)).toEqual([1, 0, undefined, undefined, undefined, undefined])
    for (const [factor, limit] of [[3, 0], [3, -100], [3, NaN], [3, Infinity], [0, 100], [-1, 100], [NaN, 100], [Infinity, 100]] as const) {
      const scenario = factor + 'x at ' + limit
      const row = portfolioFacts(report, factor, limit)[0]!
      expect(row.plans[0]?.map(plan => plan.extra), scenario).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
      expect(row.flags, scenario).toMatchObject({ 'More instances needed': false, 'Unknown service load': true })
    }
  })
})

it('tracks control deadlines even when there are no applicable targets, without exporting evidence instructions', () => {
  const date = new Date(2026, 9, 1, 23, 59)
  const control = { owner: 'Risk', reviewBy: '2026-10-01', evidence: 'Sensitive internal location' }
  const source = { ...model([node('api', 'service')]), policies: [{ ...policy, rules: [
    { ...policy.rules[0]!, control }, { ...policy.rules[0]!, id: 'due', control: { reviewBy: '2026-09-30' } },
  ] }] }
  const scan = portfolioScan(date.getTime(), false)
  scan.add({ id: 'root', name: 'System' }, source, [{ id: 'x', name: 'API', model: source }], packsOfModel)
  const result = scan.finish()
  const rows = portfolioFacts(result, 1, 100)
  expect(rows[0]?.flags).toMatchObject({ 'Control review overdue': true, 'Open policy findings': false, 'Control owner missing': true })
  expect(rows[0]?.system.drawings[0]?.controls.map(c => c.overdue)).toEqual([false, true])
  expect(JSON.stringify(portfolioReport(result, rows, 1, 100))).not.toContain(control.evidence)
})

it('reports expired exceptions and detached records without exporting author names, reasons or restricted contacts', () => {
  const drawing = ledgerModel()
  const about = recordFingerprint(drawing, ACCESS.rules[0]!, 'ledger')
  const result = each({ ...drawing, policyRecords: [
    decision({ at: '2026-09-01T09:00:00Z', about, decision: 'exception', until: '2026-09-15', reason: 'Private reason' }),
    restrictedEvidence({ about, ask: 'Private contact' }),
    decision({ id: 'orphan', target: 'gone' }),
  ] })
  const rows = portfolioFacts(result, 1, 100)
  expect(rows[0]?.flags).toMatchObject({ 'Expired policy exception': true, 'Detached or unreadable record': true, 'Active policy exception': false })
  const text = JSON.stringify(portfolioReport(result, rows, 1, 100))
  for (const secret of ['Private reason', 'Private contact', 'Asha']) expect(text).not.toContain(secret)
})

it('applies measured limits per service occurrence and exports only the selected cohort at each peak', () => {
  const service = () => model([node('api', 'service', { requestsPerSecond: 160, instances: 2 }), node('unknown', 'service')])
  const portfolio = each(service(), service())
  const first = portfolio.systems[0]!.drawings[0]!.services[0]!
  const targets = new Map([[first, 240]])
  const planned = withServiceTargets(portfolio, targets)
  const rows = portfolioFacts(planned, 3, 100)
  expect(rows.map(row => row.plans[0]![0]!.extra)).toEqual([0, 3])
  expect(rows.map(row => row.flags['More instances needed'])).toEqual([false, true])
  expect(first).not.toHaveProperty('target')
  const report = portfolioReport(planned, rows.slice(0, 1), 3, 100)
  expect(report.systems[0]?.diagrams[0]?.plan?.[0]).toMatchObject({ name: 'api', target: 240, demand: 480, extra: 0 })
  expect(report.trafficScenarios).toEqual([1, 2, 3, 5, 10].map((factor, i) => ({
    factor, known: 1, unknown: 1, aboveTarget: factor > 3 ? 1 : 0, extra: [0, 0, 0, 2, 5][i],
  })))
  expect(JSON.stringify(report)).not.toMatch(/private-|System 1/)
  const rescanned = withServiceTargets(each(service()), targets)
  expect(portfolioFacts(rescanned, 3, 100)[0]?.plans[0]![0]!.extra).toBe(3)
})
