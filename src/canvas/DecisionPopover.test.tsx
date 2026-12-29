import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDecision } from '../model/decisions.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { access, bindingFor, paymentsDrawing, withBindings, PAYMENTS, PAYMENTS_DB, REPORTING } from '../testing/decisionBindingsFixture.ts'
import { edge } from '../testing/fixtures.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { useDecisionPopover } from './decisionPopoverState.ts'
import { DecisionPopover } from './DecisionPopover.tsx'

const anchor = {
  isConnected: true,
  closest: () => null,
} as unknown as Element

describe('DecisionPopover (#1125)', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDecisionPopover.setState({ popover: null, edgeReturn: null })
  })

  it('explains a violated decision with rationale, conflicting endpoints, ADR link, and next actions', async () => {
    const base = addDecision(
      paymentsDrawing([access(REPORTING, PAYMENTS_DB, 'writes', 'bad-edge')]),
      PAYMENTS_DB,
      {
        statement: 'Only Payments may directly access the Payments DB.',
        context: 'Isolates payment data behind one audited boundary.',
        tradeoffs: 'Reporting reads slightly delayed events.',
        link: 'https://example.com/adr/7',
      },
    )
    // Add a second binding that references a missing service so unresolved coverage shows alongside the violation.
    const drawing = withBindings(base, [
      { version: 1, decisionId: 'd2', serviceId: PAYMENTS, databaseId: PAYMENTS_DB },
      { version: 1, decisionId: 'd9', serviceId: 'svc-gone', databaseId: PAYMENTS_DB },
    ])
    await useDiagram.getState().open(drawing)
    useDecisionPopover.setState({ popover: { edgeId: 'bad-edge', anchor } })

    const html = renderToStaticMarkup(<DecisionPopover />)
    expect(html).toContain('Violates a decision')
    expect(html).toContain('Only Payments may directly access the Payments DB.')
    expect(html).toContain('Conflict: Reporting → Payments DB · permitted: Payments')
    expect(html).toContain('Why: Isolates payment data behind one audited boundary.')
    expect(html).toContain('Trade-offs: Reporting reads slightly delayed events.')
    expect(html).toContain('https://example.com/adr/7')
    expect(html).toContain('1 other decision check in this drawing could not be settled.')
    expect(html).toContain('Explore alternative')
    expect(html).toContain('View decision')
    expect(html).toContain('Keep drawing')
    expect(html).toContain('aria-modal="false"')
  })

  it('explains an unknown connection with the actual reason instead of a clean result', async () => {
    const drawing = withBindings(
      paymentsDrawing([edge(REPORTING, PAYMENTS_DB, { interaction: 'unspecified' }, 'u-edge')]),
      [bindingFor()],
    )
    await useDiagram.getState().open(drawing)
    useDecisionPopover.setState({ popover: { edgeId: 'u-edge', anchor } })

    const html = renderToStaticMarkup(<DecisionPopover />)
    expect(html).toContain('Unknown · connection type not set')
    expect(html).toContain('The connection does not say whether it reaches the data.')
  })

  it('shows clean unverified summary for an allowed direct access', async () => {
    const drawing = withBindings(
      paymentsDrawing([access(PAYMENTS, PAYMENTS_DB, 'reads', 'ok-edge')]),
      [bindingFor()],
    )
    await useDiagram.getState().open(drawing)
    useDecisionPopover.setState({ popover: { edgeId: 'ok-edge', anchor } })

    const html = renderToStaticMarkup(<DecisionPopover />)
    expect(html).toContain('No conflict in this drawing · 1 decision checked · code unverified')
  })

  it('uses connection-specific wording when another connection conflicts with the same decision', async () => {
    const drawing = withBindings(
      paymentsDrawing([
        access(PAYMENTS, PAYMENTS_DB, 'reads', 'ok-edge'),
        access(REPORTING, PAYMENTS_DB, 'writes', 'bad-edge'),
      ]),
      [bindingFor()],
    )
    await useDiagram.getState().open(drawing)
    useDecisionPopover.setState({ popover: { edgeId: 'ok-edge', anchor } })

    const html = renderToStaticMarkup(<DecisionPopover />)
    expect(html).toContain('Allowed by decision · other checks open · code unverified')
    expect(html).not.toContain('No conflict in this drawing')
  })

  it('explicitly opens Properties on View decision and guards Escape against stale, menu, dialog, or input focus', () => {
    const [source] = Object.values(import.meta.glob<string>('./DecisionPopover.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(source).toContain("useUi.setState({ panelOpen: true, tab: 'properties', panelsChosen: { ...ui.panelsChosen, panel: true } })")
    expect(source).toMatch(/if \(popover && !detail\) useDecisionPopover\.getState\(\)\.close\(popover\.edgeId\)/)
    expect(source).toContain('[role="dialog"]:not(#decision-popover), [role="menu"], [role="listbox"]')
    expect(source).toContain('input, textarea, select, [contenteditable="true"]')
  })

  it('never stacks popovers and dismissal hides the explanation without waiving the decision or calling the network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      const drawing = withBindings(
        paymentsDrawing([
          access(REPORTING, PAYMENTS_DB, 'writes', 'e1'),
          access(PAYMENTS, PAYMENTS_DB, 'reads', 'e2'),
        ]),
        [bindingFor()],
      )
      await useDiagram.getState().open(drawing)

      useDecisionPopover.getState().open('e1', anchor)
      expect(useDecisionPopover.getState().popover?.edgeId).toBe('e1')

      // Opening another edge replaces the open popover rather than stacking.
      useDecisionPopover.getState().open('e2', anchor)
      expect(useDecisionPopover.getState().popover?.edgeId).toBe('e2')

      // Dismissal hides only the popover; model.dismissed and decisionBindings remain untouched.
      useDecisionPopover.getState().close('e2')
      expect(useDecisionPopover.getState().popover).toBeNull()
      expect(useDiagram.getState().model.dismissed).toEqual([])
      expect(useDiagram.getState().model.decisionBindings).toEqual([bindingFor()])
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
