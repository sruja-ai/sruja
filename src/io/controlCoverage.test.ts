import { describe, expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { model, node } from '../testing/fixtures.ts'
import { controlCoverage } from './controlCoverage.ts'
import { portfolioFacts, portfolioReport, portfolioScan } from './portfolio.ts'

/** One control as a report holds it, with a review date, an owner and an evidence request unless the fields say otherwise. */
const control = (fields: Record<string, unknown> = {}) => ({ check: 'risk/owner', owner: 'Risk', reviewBy: '2027-02-28', evidenceRequested: true, ...fields })
/** One system of a report, with a diagram for each list of controls. */
const system = (...controls: Record<string, unknown>[][]) => ({ name: 'Orders', diagrams: controls.map(list => ({ name: 'API', controls: list })) })
/** The same value written as JSON and read back, which leaves out a field that holds undefined. */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
/** The coverage of a system with one control that differs from a whole one only in `fields`, read back from JSON. */
const coverageOf = (fields: Record<string, unknown>) => controlCoverage(asJson(system([control(fields)])))

/** One control, with nothing missing. */
const whole = { total: 1, missingDate: 0, missingOwner: 0, missingEvidence: 0 }
const only = (gap: 'missingDate' | 'missingOwner' | 'missingEvidence') => ({ ...whole, [gap]: 1 })

describe('the control coverage of one system of a portfolio report', () => {
  it('counts each control of each diagram on its own, whatever its check and whichever diagram holds it', () => {
    const coverage = { total: 3, missingDate: 0, missingOwner: 1, missingEvidence: 0 }
    // The same check is applied in both diagrams, and each is read on its own.
    const applied = system([control()], [control({ owner: '   ' }), control({ owner: '  SRE  ' })])

    expect(controlCoverage(applied)).toEqual(coverage)
    expect(controlCoverage(asJson(applied))).toEqual(coverage)
  })

  it('counts a system with no diagram, or with none that has controls, as nothing missing', () => {
    const none = { total: 0, missingDate: 0, missingOwner: 0, missingEvidence: 0 }
    expect(controlCoverage(system())).toEqual(none)
    expect(controlCoverage(system([]))).toEqual(none)
  })

  it.each(['2027-02-28', '2028-02-29', '2000-02-29', '1999-12-31'])('takes %s as a review date', (reviewBy) => {
    expect(coverageOf({ reviewBy })).toEqual(whole)
  })

  it.each([undefined, null, '', '   ', 'soon', 20270228, '2027-2-28', '2027-02-28T00:00:00Z', ' 2027-02-28', '2027-02-29', '1900-02-29', '2027-04-31', '2027-13-01', '2027-00-10'])(
    'takes a review date of %j as missing: it is absent, blank or not a calendar date that exists',
    (reviewBy) => {
      expect(coverageOf({ reviewBy })).toEqual(only('missingDate'))
    },
  )

  it('takes an owner with spaces around it as an owner', () => {
    expect(coverageOf({ owner: '  SRE  ' })).toEqual(whole)
  })

  it.each([undefined, null, '', ' \t ', 42, true, { name: 'Risk' }])('takes an owner of %j as missing: it is absent, blank or not text', (owner) => {
    expect(coverageOf({ owner })).toEqual(only('missingOwner'))
  })

  it('takes evidenceRequested true as an evidence request', () => {
    expect(coverageOf({ evidenceRequested: true })).toEqual(whole)
  })

  it.each([undefined, null, false, 'true', 1])('takes evidenceRequested of %j as missing: only true says an evidence request was written', (evidenceRequested) => {
    expect(coverageOf({ evidenceRequested })).toEqual(only('missingEvidence'))
  })

  it('counts each gap of one control on its own, and all three together', () => {
    const every = { total: 1, missingDate: 1, missingOwner: 1, missingEvidence: 1 }
    expect(coverageOf({ reviewBy: '2027-02-30', owner: '', evidenceRequested: false })).toEqual(every)
    // A check without a control, as the report holds it in memory and as the same control reads back after JSON.
    const bare = { check: 'risk/owner', owner: undefined, reviewBy: undefined, overdue: false, evidenceRequested: false }
    expect(controlCoverage(system([bare]))).toEqual(every)
    expect(coverageOf({ owner: undefined, reviewBy: undefined, evidenceRequested: false })).toEqual(every)
  })

  it.each<[unknown]>([[undefined], [null], ['Orders'], [42], [[]], [{}], [{ systems: [] }], [{ diagrams: 'none' }], [{ diagrams: null }], [{ diagrams: {} }]])(
    'returns null for %j: not a system with a diagrams list, so there is no inventory to count',
    (value) => {
      expect(controlCoverage(value)).toBeNull()
    },
  )

  it.each([undefined, null, 'API', {}, { name: 'API', controls: null }, { name: 'API', controls: {} }, { name: 'API', controls: [control(), null] }, { name: 'API', controls: ['risk/owner'] }])(
    'returns null for a diagram or control written as %j, beside whole ones and in either order',
    (broken) => {
      const read = { name: 'API', controls: [control()] }
      expect(controlCoverage({ diagrams: [read, broken] })).toBeNull()
      expect(controlCoverage({ diagrams: [broken, read] })).toBeNull()
    },
  )

  it('reads what portfolioReport writes of a system, in memory and after JSON, and agrees with the flags beside it', () => {
    const rule = (id: string, written?: Policy['rules'][number]['control']) =>
      ({ id, appliesTo: ['database'], severity: 'warn' as const, question: 'Who?', why: 'Routing', ...(written ? { control: written } : {}) })
    const source = { ...model([node('api', 'service')]), policies: [{
      schemaVersion: 1, id: 'risk', name: 'Recovery', version: '1', maintainer: 'Risk', description: '',
      rules: [
        rule('full', { owner: 'Risk', reviewBy: '2027-02-28', evidence: 'Runbook' }),
        rule('ownerless', { reviewBy: '2027-02-28' }),
        // A date that does not exist and blank evidence are not written into the report.
        rule('undated', { owner: 'SRE', reviewBy: '2027-02-29', evidence: '   ' }),
        rule('bare'),
      ],
    } satisfies Policy] }
    const scan = portfolioScan(Date.parse('2026-12-26'), true)
    scan.add({ id: 'root', name: 'Orders' }, source, [{ id: 'x', name: 'API', model: source }], packsOfModel)
    const portfolio = scan.finish()
    const { systems } = portfolioReport(portfolio, portfolioFacts(portfolio, 1, 100), 1, 100)
    const reported = systems[0]

    expect(reported?.attention).toEqual(expect.arrayContaining(['Control owner missing', 'Control review date missing', 'Evidence request missing']))
    expect(reported?.diagrams[0]?.controls).toHaveLength(4)
    expect(controlCoverage(reported)).toEqual({ total: 4, missingDate: 2, missingOwner: 2, missingEvidence: 3 })
    expect(controlCoverage(asJson(reported))).toEqual({ total: 4, missingDate: 2, missingOwner: 2, missingEvidence: 3 })
  })
})
