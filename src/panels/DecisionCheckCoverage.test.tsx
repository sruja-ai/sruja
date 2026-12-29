import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { DecisionCheckCoveragePart } from './DecisionCheckCoveragePart.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

/* What the review says about the bound decisions of a drawing (#1124): how much was checked, that code is not, and each check it could not settle. */

const htmlOf = (check: ReturnType<typeof decisionCheckOf>, onViewDecision: (decisionId: string) => void = () => undefined, onRemoveRecord: (at: number) => void = () => undefined) =>
  renderToStaticMarkup(<DecisionCheckCoveragePart check={check} onViewDecision={onViewDecision} onRemoveRecord={onRemoveRecord} />)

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

  it('offers to remove a record that does not read, and only that, and counts the connections it could not read', () => {
    const removed: number[] = []
    const check = decisionCheckOf(withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'writes')]), ['words', bindingFor(), { ...bindingFor({ decisionId: 'd9' }), version: 2 }]))
    const html = renderToStaticMarkup(<DecisionCheckCoveragePart check={check} onViewDecision={() => undefined} onRemoveRecord={(at) => removed.push(at)} />)
    expect(html.match(/>Remove this record<\/button>/g)).toHaveLength(2)
    expect(html).not.toContain('View decision d9')
    expect(removed).toEqual([])
  })

  it('a connection it could not read is counted here and left to its card', () => {
    const takes = access('svc-reporting', 'db-payments', 'reads', 'rpt-takes')
    const drawing = withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), { ...takes, props: { interaction: 'takes' } }]), [bindingFor()])
    const html = htmlOf(decisionCheckOf(drawing))
    expect(html).toContain('1 connection could not be read')
    expect(html).not.toContain('direction-ambiguous')
    expect(html).not.toContain('Remove this record')
  })

  it('offers no removal while the diagram is only looked at', () => {
    useUi.setState({ viewOnly: true })
    try {
      const html = htmlOf(decisionCheckOf(withBindings(paymentsDrawing(), ['words', bindingFor()])))
      expect(html).toContain('Record 0 cannot be checked')
      expect(html).not.toContain('Remove this record')
    } finally {
      useUi.setState({ viewOnly: false })
    }
  })

  it('offers a way to stop duplicate bindings even when their decision is reachable', () => {
    const previous = useDiagram.getState().model
    const model = withBindings(paymentsDrawing(), [bindingFor(), bindingFor()])
    useDiagram.setState({ model })
    try {
      const html = htmlOf(decisionCheckOf(model))
      expect(html).toContain('View decision d1')
      expect(html).toContain('Stop checking this decision')
    } finally {
      useDiagram.setState({ model: previous })
    }
  })

  it('offers to stop checking a decision whose recorded target was deleted, and hides it when view-only', () => {
    const previous = useDiagram.getState().model
    const deletedDb = withBindings({ ...paymentsDrawing(), nodes: paymentsDrawing().nodes.filter((one) => one.id !== 'db-payments') }, [bindingFor()])
    useDiagram.setState({ model: deletedDb })
    try {
      const check = decisionCheckOf(deletedDb)
      const html = renderToStaticMarkup(<DecisionCheckCoveragePart check={check} />)
      expect(html).toContain('Stop checking this decision')
      expect(html).not.toContain('View decision d1')

      useUi.setState({ viewOnly: true })
      expect(renderToStaticMarkup(<DecisionCheckCoveragePart check={check} />)).not.toContain('Stop checking this decision')
    } finally {
      useUi.setState({ viewOnly: false })
      useDiagram.setState({ model: previous })
    }
  })
})
