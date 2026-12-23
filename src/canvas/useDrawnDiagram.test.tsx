import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { revealTarget } from './focus.ts'
import { useDrawnDiagram } from './useDrawnDiagram.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

afterEach(() => {
  vi.unstubAllGlobals()
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
})

function marks() {
  useDiagram.setState({
    model: model([node('api', 'service'), node('db', 'database'), node('worker', 'service')], [
      edge('api', 'db'),
      edge('worker', 'db'),
    ]),
  })
  let dimmed: { nodes: string[]; edges: string[] } | undefined
  function Diagram() {
    const { nodes, edges } = useDrawnDiagram()
    dimmed = {
      nodes: nodes.filter((item) => item.className?.split(' ').includes('is-dimmed')).map((item) => item.id),
      edges: edges.filter((item) => item.className?.split(' ').includes('is-dimmed')).map((item) => item.id),
    }
    return null
  }
  renderToStaticMarkup(<Diagram />)
  return dimmed
}

it('dims unrelated items after a Review block jump and restores them on a regular selection', () => {
  useUi.getState().select({ nodes: ['api'] }, { keepTab: true, fromReview: true })
  expect(marks()).toEqual({ nodes: ['db', 'worker'], edges: ['api->db', 'worker->db'] })
  useUi.getState().select({ nodes: ['api'] })
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('keeps the Review connection and both endpoints at full strength until selection is cleared', () => {
  useUi.getState().select({ edges: ['api->db'] }, { keepTab: true, fromReview: true })
  expect(marks()).toEqual({ nodes: ['worker'], edges: ['worker->db'] })
  useUi.getState().select({})
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('keeps full contrast in Projector and when the system requests high contrast', () => {
  useUi.getState().select({ nodes: ['api'] }, { keepTab: true, fromReview: true })
  useUi.getState().setTheme('projector')
  expect(marks()).toEqual({ nodes: [], edges: [] })

  useUi.getState().setTheme('dark')
  vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes('prefers-contrast') }) })
  expect(marks()).toEqual({ nodes: [], edges: [] })
})

it('reveals an offscreen Review target without animating the camera in reduced motion', () => {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === '.react-flow' ? { clientWidth: 100, clientHeight: 100 } : null,
  })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }))
  const fitView = vi.fn()
  const flow = {
    getNodesBounds: () => ({ x: 200, y: 0, width: 100, height: 64 }),
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    getZoom: () => 1,
    fitView,
  } as unknown as ReactFlowInstance

  revealTarget('api', flow, model([node('api', 'service')]), { fromReview: true })

  expect(fitView).toHaveBeenCalledWith(expect.objectContaining({ nodes: [{ id: 'api' }], duration: 0 }))
})
