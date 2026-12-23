import { ReactFlowProvider } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { ExternalLinkPlaces } from './ExternalLinkPlaces.tsx'
import { showLinkPlaces } from './linkPlaces.ts'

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
})

describe('showing every place on the diagram', () => {
  const focus = vi.fn()
  beforeEach(() => vi.stubGlobal('document', { querySelector: () => ({ focus }) }))
  afterEach(() => {
    vi.unstubAllGlobals()
    useUi.setState(useUi.getInitialState(), true)
  })

  it('selects them, asks for both ends of a connection in view, and moves the focus to the canvas', () => {
    showLinkPlaces([BLOCK, CONNECTION], model([node('svc1', 'service'), node('svc2', 'service'), node('db1', 'database')], [edge('svc2', 'db1', {}, 'e1')]))
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: ['e1'] })
    expect(useUi.getState().showRequest).toEqual(['svc1', 'svc2', 'db1'])
    expect(focus).toHaveBeenCalled()
  })
})
