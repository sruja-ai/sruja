import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { useDecisionPopover } from './decisionPopoverState.ts'
import { useShowRequest } from './useShowRequest.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
// A server render runs no effects, so the one under test is run as it is met.
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useEffect: (effect: () => void) => effect() }))

afterEach(() => {
  vi.unstubAllGlobals()
  useDecisionPopover.setState({ popover: null, edgeReturn: null })
  useUi.setState(useUi.getInitialState(), true)
})

it('answers a request to show blocks once, so the next diagram with the same ids keeps its view', () => {
  vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 320, clientHeight: 600 } : null) })
  const fitView = vi.fn()
  const flow = { fitView, getZoom: () => 1, getViewport: () => ({ x: 0, y: 0, zoom: 1 }), getNodesBounds: () => ({ x: 900, y: 0, width: 200, height: 64 }) } as unknown as ReactFlowInstance
  function Shown() {
    useShowRequest(flow)
    return null
  }
  useUi.getState().setShowRequest(['svc1'])
  renderToStaticMarkup(<Shown />)
  expect(fitView).toHaveBeenCalledTimes(1)
  expect(useUi.getState().showRequest).toBeNull()
})

it('invalidates saved decisionEdgeReturn when the edge disappears or its ID is reused for different endpoints', () => {
  const setViewport = vi.fn()
  const flow = { setViewport, fitView: vi.fn(), getZoom: () => 1, getViewport: () => ({ x: 0, y: 0, zoom: 1 }), getNodesBounds: () => ({ x: 0, y: 0, width: 200, height: 64 }) } as unknown as ReactFlowInstance
  function Shown() {
    useShowRequest(flow)
    return null
  }
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model([node('a', 'service'), node('b', 'database'), node('c', 'service')], []) })

  // Original edge gone: immediately cleared.
  useDecisionPopover.getState().setReturn({ edgeId: 'e1', from: 'a', to: 'b', viewport: { x: 10, y: 20, zoom: 1.5 } })
  renderToStaticMarkup(<Shown />)
  expect(useDecisionPopover.getState().edgeReturn).toBeNull()

  // Unrelated edge reuses e1 (c -> b): cleared and never selects or restores the old viewport.
  useDiagram.setState({ model: model([node('a', 'service'), node('b', 'database'), node('c', 'service')], [edge('c', 'b', {}, 'e1')]) })
  useDecisionPopover.getState().setReturn({ edgeId: 'e1', from: 'a', to: 'b', viewport: { x: 10, y: 20, zoom: 1.5 }, requested: true })
  renderToStaticMarkup(<Shown />)
  expect(useDecisionPopover.getState().edgeReturn).toBeNull()
  expect(useUi.getState().selected.edges).toEqual([])
  expect(setViewport).not.toHaveBeenCalled()
})
