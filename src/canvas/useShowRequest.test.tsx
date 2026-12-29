import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { useShowRequest } from './useShowRequest.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
// A server render runs no effects, so the one under test is run as it is met.
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useEffect: (effect: () => void) => effect() }))

afterEach(() => {
  vi.unstubAllGlobals()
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
