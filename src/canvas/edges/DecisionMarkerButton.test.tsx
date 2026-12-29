import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { useDecisionPopover } from '../decisionPopoverState.ts'
import { DecisionReturnSync } from './DecisionMarkerButton.tsx'

vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useEffect: (effect: () => void) => effect() }))

afterEach(() => {
  useDecisionPopover.setState({ popover: null, edgeReturn: null })
  useUi.setState(useUi.getInitialState(), true)
})

it('invalidates saved decisionEdgeReturn when the edge disappears or its ID is reused for different endpoints', () => {
  const setViewport = vi.fn()
  const flow = { setViewport } as unknown as ReactFlowInstance
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model([node('a', 'service'), node('b', 'database'), node('c', 'service')], []) })

  useDecisionPopover.getState().setReturn({ edgeId: 'e1', from: 'a', to: 'b', viewport: { x: 10, y: 20, zoom: 1.5 } })
  renderToStaticMarkup(<DecisionReturnSync flow={flow} onBuilder={vi.fn()} />)
  expect(useDecisionPopover.getState().edgeReturn).toBeNull()

  useDiagram.setState({ model: model([node('a', 'service'), node('b', 'database'), node('c', 'service')], [edge('c', 'b', {}, 'e1')]) })
  useDecisionPopover.getState().setReturn({ edgeId: 'e1', from: 'a', to: 'b', viewport: { x: 10, y: 20, zoom: 1.5 }, requested: true })
  renderToStaticMarkup(<DecisionReturnSync flow={flow} onBuilder={vi.fn()} />)
  expect(useDecisionPopover.getState().edgeReturn).toBeNull()
  expect(useUi.getState().selected.edges).toEqual([])
  expect(setViewport).not.toHaveBeenCalled()
})
