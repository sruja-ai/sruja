import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { supersedeDecision } from '../model/decisions.ts'
import type { Model } from '../model/types.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { DecisionsSection } from './DecisionsSection.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => current.slots()),
}))
// The binding's part stands in at once, so the decision is drawn the way a server draws a page.
vi.mock('./lazyPart.ts', async () => {
  const part = await import('./DecisionBinding.tsx')
  return { lazyPart: () => part.DecisionBinding }
})

/*
 * Binding a decision where it is recorded (#1124): on an accepted decision in the Decisions section.
 * A person picks the database and the one permitted service, reads what it means for the drawing as
 * it stands, and confirms; nothing is written before that.
 */

type Select = { 'aria-label': string; value: string; onChange: (event: { target: { value: string } }) => void }
type Panel = ReturnType<typeof panelTest>

let current: Panel

const ON_DATABASE = 'db-payments'

function panel(drawing: Model): Panel {
  useDiagram.setState({ model: drawing })
  current = panelTest(() => renderToStaticMarkup(<DecisionsSection target={ON_DATABASE} />))
  current.reset()
  current.draw()
  return current
}

function choose(test: Panel, name: string, value: string) {
  const select = vi.mocked(jsxDEV).mock.calls.filter(([tag]) => tag === 'select').map(([, props]) => props as Select).find((props) => props['aria-label'] === name)
  if (!select) throw new Error(`Missing select: ${name}`)
  select.onChange({ target: { value } })
  return test.draw()
}

const withAccess = paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'writes')])

beforeEach(() => useDiagram.setState(createInitialState(), true))
afterEach(() => vi.restoreAllMocks())

describe('checking a decision against the drawing', () => {
  it('an accepted decision offers to check it against the drawing, and a superseded one does not', () => {
    expect(panel(paymentsDrawing()).draw()).toContain('Check this decision against the drawing')
    const superseded = supersedeDecision(paymentsDrawing(), 'd1', { statement: 'Ledger may reach it too.' })
    const html = panel(superseded).draw()
    expect(html).toContain('(superseded, kept for its reasoning)')
    expect(html.match(/Check this decision against the drawing/g)).toHaveLength(1)
  })

  it('the preview names the sentence, the connections it affects and what is not checked', () => {
    const test = panel(withAccess)
    const form = test.click('Check this decision against the drawing')
    expect(form).toContain('Choose a database')
    expect(form).not.toContain('Only Payments may reach')

    choose(test, 'Database', 'db-payments')
    const preview = choose(test, 'The one service permitted', 'svc-payments')
    expect(preview).toContain('Only Payments may reach straight into Payments DB.')
    expect(preview).toContain('Payments → Payments DB (reads) is allowed.')
    expect(preview).toContain('Reporting → Payments DB (writes) conflicts with this decision.')
    expect(preview).toContain('Calls to Payments, other databases and code are not checked.')
    expect(useDiagram.getState().model.decisionBindings).toBeUndefined()
  })

  it('confirm writes the binding once, and the decision then says what is checked', () => {
    const test = panel(withAccess)
    test.click('Check this decision against the drawing')
    choose(test, 'Database', 'db-payments')
    const ready = choose(test, 'The one service permitted', 'svc-payments')
    expect(ready).toContain('Confirm')

    const bound = test.click('Confirm')
    expect(useDiagram.getState().model.decisionBindings).toEqual([bindingFor()])
    expect(bound).toContain('Checked against the drawing')
    expect(bound).toContain('Only Payments may reach straight into Payments DB.')
    expect(bound).toContain('2 connections checked, 1 conflict')
    expect(test.draw()).not.toContain('Choose a database')
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.decisionBindings).toBeUndefined()
  })

  it('a bound decision stops being checked only on a second click', () => {
    const test = panel(withBindings(withAccess, [bindingFor()]))
    const asked = test.click('Stop checking this decision')
    expect(asked).toContain('Stop checking who reaches straight into Payments DB?')
    expect(useDiagram.getState().model.decisionBindings).toEqual([bindingFor()])

    const stopped = test.click('Stop the check')
    expect(useDiagram.getState().model.decisionBindings).toBeUndefined()
    expect(stopped).toContain('Check this decision against the drawing')
  })

  it('a binding to a superseded decision is unresolved until the replacement is bound or the check stopped', () => {
    const superseded = supersedeDecision(withBindings(withAccess, [bindingFor()]), 'd1', { statement: 'Only Ledger may reach it.' })
    const test = panel(superseded)
    const html = test.draw()
    expect(html).toContain('This decision was superseded, so its check is unresolved.')
    expect(html).toContain('Check the replacement decision')

    test.click('Check the replacement decision')
    choose(test, 'Database', 'db-payments')
    choose(test, 'The one service permitted', 'svc-payments')
    test.click('Confirm')
    expect(useDiagram.getState().model.decisionBindings).toEqual([bindingFor({ decisionId: 'd2' })])
  })

  it('a bound decision says when its check is unresolved, and why', () => {
    const html = panel(withBindings(paymentsDrawing(), [bindingFor()])).draw()
    expect(html).toContain('Checked against the drawing')
    expect(html).toContain('No connection reaches straight into the database, so there is nothing to check yet.')
  })

  it('offers nothing to change while the diagram is only looked at, and still says what is checked', () => {
    useUi.setState({ viewOnly: true })
    try {
      const looked = panel(paymentsDrawing()).draw()
      expect(looked).toContain('This diagram is view-only.')
      expect(looked).not.toContain('Check this decision against the drawing')
      const bound = panel(withBindings(withAccess, [bindingFor()])).draw()
      expect(bound).toContain('Checked against the drawing')
      expect(bound).toContain('2 connections checked, 1 conflict')
      expect(bound).not.toContain('Stop checking this decision')
    } finally {
      useUi.setState({ viewOnly: false })
    }
  })

  it('two blocks with one name are told apart by their ids in the picks and in the preview', () => {
    const drawn = paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')])
    const sameNames = { ...drawn, nodes: drawn.nodes.map((one) => (one.id === 'svc-reporting' ? { ...one, name: 'Payments' } : one)) }
    const test = panel(sameNames)
    const form = test.click('Check this decision against the drawing')
    expect(form).toContain('Payments (svc-payments)')
    expect(form).toContain('Payments (svc-reporting)')
    choose(test, 'Database', 'db-payments')
    const preview = choose(test, 'The one service permitted', 'svc-payments')
    expect(preview).toContain('Only Payments (svc-payments) may reach straight into Payments DB.')
    expect(preview).toContain('Payments (svc-reporting) → Payments DB (writes) conflicts with this decision.')
  })

  it('binding the replacement from its own row takes the superseded decision’s record away', () => {
    const superseded = supersedeDecision(withBindings(withAccess, [bindingFor()]), 'd1', { statement: 'Only Reporting may reach it.' })
    const test = panel({ ...superseded, decisions: [...superseded.decisions!].toReversed() })
    test.click('Check this decision against the drawing')
    choose(test, 'Database', 'db-payments')
    choose(test, 'The one service permitted', 'svc-reporting')
    test.click('Confirm')
    expect(useDiagram.getState().model.decisionBindings).toEqual([bindingFor({ decisionId: 'd2', serviceId: 'svc-reporting' })])
  })

  it('a decision that only claims to replace another, while both stand accepted, takes no record away', () => {
    // A file edited by hand can say d2 supersedes d1 without d1 being marked superseded: the team has not replaced d1, so its check stands.
    const drawing = withBindings(withAccess, [bindingFor()])
    const claimed = { ...drawing, decisions: [...drawing.decisions!, { id: 'd2', target: 'db-payments', statement: 'Only Reporting may reach it.', status: 'accepted' as const, supersedes: 'd1' }] }
    const test = panel({ ...claimed, decisions: [...claimed.decisions].toReversed() })
    test.click('Check this decision against the drawing')
    choose(test, 'Database', 'db-payments')
    choose(test, 'The one service permitted', 'svc-reporting')
    test.click('Confirm')
    expect(useDiagram.getState().model.decisionBindings).toEqual([bindingFor(), bindingFor({ decisionId: 'd2', serviceId: 'svc-reporting' })])
  })
})
