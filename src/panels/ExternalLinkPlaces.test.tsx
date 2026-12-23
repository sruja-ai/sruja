import { ReactFlowProvider } from '@xyflow/react'
import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { ExternalLinkPlaces } from './ExternalLinkPlaces.tsx'
import { showLinkPlaces } from './linkPlaces.ts'
import { scrollEdgesOf } from './scrollCue.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const URL = 'https://tracker.internal/42'
const externalLinks = [{ url: URL }]
const BLOCK = { kind: 'block', id: 'svc1' } as const
const CONNECTION = { kind: 'connection', id: 'e1' } as const

const draw = (target: ExternalLinkTarget) =>
  renderToStaticMarkup(
    <ReactFlowProvider>
      <ExternalLinkPlaces url={URL} name="PAY-42" target={target} />
    </ReactFlowProvider>,
  )

beforeEach(() => useDiagram.setState(createInitialState(), true))

describe('the other places of a link', () => {
  it('draws nothing for a link used once', () => {
    useDiagram.setState({ model: model([{ ...node('svc1', 'service'), externalLinks }]) })
    expect(draw(BLOCK)).toBe('')
  })

  it('counts the place itself among those to show', () => {
    useDiagram.setState({ model: model([{ ...node('svc1', 'service'), externalLinks }, { ...node('db1', 'database'), externalLinks }]) })
    const html = draw(BLOCK)
    expect(html.match(/<li>/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Show all 2 on the diagram, for PAY-42"')
  })

  it('offers no way to show all when only one place is drawn', () => {
    useDiagram.setState({ model: { ...model([{ ...node('svc1', 'service'), externalLinks }]), externalLinks } })
    expect(draw(BLOCK)).toContain('The diagram itself')
    expect(draw(BLOCK)).not.toContain('Show all')
    expect(draw({ kind: 'diagram' })).not.toContain('Show all')
  })

  it('reports scroll cues only when places overflow above or below the visible frame', () => {
    expect(scrollEdgesOf({ scrollTop: 0, clientHeight: 200, scrollHeight: 180 })).toEqual({ above: false, below: false })
    expect(scrollEdgesOf({ scrollTop: 0, clientHeight: 253, scrollHeight: 528 })).toEqual({ above: false, below: true })
    expect(scrollEdgesOf({ scrollTop: 100, clientHeight: 253, scrollHeight: 528 })).toEqual({ above: true, below: true })
    expect(scrollEdgesOf({ scrollTop: 275, clientHeight: 253, scrollHeight: 528 })).toEqual({ above: true, below: false })
  })
})

describe('showing every place on the diagram', () => {
  const focus = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 390, clientHeight: 700 } : selector === 'main.app__canvas' ? { focus } : null), querySelectorAll: () => [] })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useUi.setState(useUi.getInitialState(), true)
  })

  it('selects them, looks at them and both ends of a connection, and moves the focus to the canvas', () => {
    const getNodesBounds = vi.fn(() => ({ x: 5000, y: 0, width: 200, height: 64 }))
    const setViewport = vi.fn(async () => true)
    const flow = { getNodesBounds, setViewport, getZoom: () => 1, getViewport: () => ({ x: 0, y: 0, zoom: 1 }) } as unknown as ReactFlowInstance
    showLinkPlaces([BLOCK, CONNECTION], flow, model([node('svc1', 'service'), node('svc2', 'service'), node('db1', 'database'), node('far1', 'service')], [edge('svc2', 'db1', {}, 'e1')]))
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: ['e1'] })
    expect(getNodesBounds).toHaveBeenLastCalledWith(['svc1', 'svc2', 'db1'])
    expect(setViewport).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalled()
  })
})
