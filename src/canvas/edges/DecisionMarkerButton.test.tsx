import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { useDecisionPopover } from '../decisionPopoverState.ts'
import type { Route } from '../routing.ts'
import { DecisionMarkerButton, DecisionReturnSync } from './DecisionMarkerButton.tsx'

vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useEffect: (effect: () => void) => effect() }))

afterEach(() => {
  useDecisionPopover.setState({ popover: null, edgeReturn: null })
  useUi.setState(useUi.getInitialState(), true)
})

it('invalidates saved decisionEdgeReturn when the edge disappears or its ID is reused for different endpoints', () => {
  const setViewport = vi.fn()
  const flow = { setViewport, getEdges: () => [] } as unknown as ReactFlowInstance
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model([node('a', 'service'), node('b', 'database'), node('c', 'service')], []) })

  useDecisionPopover.getState().setReturn({ edgeId: 'e1', from: 'a', to: 'b', viewport: { x: 10, y: 20, zoom: 1.5 } })
  renderToStaticMarkup(<DecisionReturnSync flow={flow} />)
  expect(useDecisionPopover.getState().edgeReturn).toBeNull()

  useDiagram.setState({ model: model([node('a', 'service'), node('b', 'database'), node('c', 'service')], [edge('c', 'b', {}, 'e1')]) })
  useDecisionPopover.getState().setReturn({ edgeId: 'e1', from: 'a', to: 'b', viewport: { x: 10, y: 20, zoom: 1.5 }, requested: true })
  renderToStaticMarkup(<DecisionReturnSync flow={flow} />)
  expect(useDecisionPopover.getState().edgeReturn).toBeNull()
  expect(useUi.getState().selected.edges).toEqual([])
  expect(setViewport).not.toHaveBeenCalled()
})

it('renders distinct marker shapes and symbols for violated, unknown, and allowed connections', () => {
  const route = { d: 'M 0 0 L 100 0', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], lines: [], whole: { x: 0, y: -10, w: 100, h: 20 }, badge: { x: 40, y: -10, w: 20, h: 20 } } as unknown as Route

  const violated = renderToStaticMarkup(<DecisionMarkerButton id="e1" kind="violated" label="Violates decision" route={route} hasPairedBadge={false} badgeReach={16} />)
  expect(violated).toContain('link__decision-marker is-violated')
  expect(violated).toContain('>!</text>')
  expect(violated).toContain('aria-label="Violates decision"')

  const unknown = renderToStaticMarkup(<DecisionMarkerButton id="e1" kind="unknown" label="Cannot be checked" route={route} hasPairedBadge={false} badgeReach={16} />)
  expect(unknown).toContain('link__decision-marker is-unknown')
  expect(unknown).toContain('>?</text>')

  const allowed = renderToStaticMarkup(<DecisionMarkerButton id="e1" kind="allowed" label="No conflict in this drawing" route={route} hasPairedBadge={false} badgeReach={16} />)
  expect(allowed).toContain('link__decision-marker is-allowed')
  expect(allowed).toContain('>✓</text>')
})
