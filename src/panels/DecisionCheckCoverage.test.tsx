import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { DecisionCheckCoverage } from './DecisionCheckCoverage.tsx'

/* What the review says about the bound decisions of a drawing (#1124): how much was checked, that code is not, and each check it could not settle. */

const htmlOf = (check: ReturnType<typeof decisionCheckOf>, onViewDecision: (decisionId: string) => void = () => undefined) =>
  renderToStaticMarkup(<DecisionCheckCoverage check={check} onViewDecision={onViewDecision} />)

describe('the decision checks of the review', () => {
  it('says how many decisions and connections are checked and that code is not', () => {
    const check = decisionCheckOf(withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'writes')]), [bindingFor()]))
    const html = htmlOf(check)
    expect(html).toContain('1 decision checked against the drawing')
    expect(html).toContain('2 connections checked')
    expect(html).toContain('code is not checked')
    expect(html).not.toContain('cannot be checked')
  })

  it('lists each unresolved record with its reason, and opens the decision it names', () => {
    const viewed: string[] = []
    const check = decisionCheckOf(withBindings(paymentsDrawing(), [bindingFor({ serviceId: 'svc-gone' }), { ...bindingFor({ decisionId: 'd9' }), version: 2 }]))
    const html = htmlOf(check, (decisionId) => viewed.push(decisionId))
    expect(html).toContain('2 unresolved decision checks')
    expect(html).toContain('Decision d1 cannot be checked: The permitted service is not in this drawing.')
    expect(html).toContain('Record 1 cannot be checked: This binding was written for a newer version of Sruja, so it cannot be checked here. It is kept as written.')
    // The decision a check names is a click away; a record that does not read names none, so it has none.
    expect(html.match(/>View decision d1<\/button>/g)).toHaveLength(1)
    expect(html).not.toContain('View decision d9')
    expect(viewed).toEqual([])
  })

  it('says nothing without a binding', () => {
    expect(htmlOf(decisionCheckOf(paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')])))).toBe('')
  })
})
