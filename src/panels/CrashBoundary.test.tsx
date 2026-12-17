import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as files from '../io/importExport.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { downloadOpenDiagram } from './crashActions.ts'
import { crashWords } from './crashWords.ts'
import { CrashBoundary } from './CrashBoundary.tsx'

/** The markup a component draws, as words, the way the other panels are read. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

beforeEach(() => {
  useUi.setState({ toasts: [], saved: 'idle', staleTab: null })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.getState().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
  useDiagram.getState().open(model([node('svc1', 'service')]))
})

describe('CrashBoundary', () => {
  it('offers only reload if startup crashed before a diagram opened', () => {
    useDiagrams.setState(createDiagramsState(), true)
    const boundary = new CrashBoundary({ children: null })
    boundary.state = CrashBoundary.getDerivedStateFromError(new Error('Startup crashed'))
    const html = renderToStaticMarkup(boundary.render())
    expect(html).not.toContain('Download it')
    expect(html).toContain('Reload')
  })

  it('shows recovery even when a component throws null', () => {
    const boundary = new CrashBoundary({ children: 'broken tree' })
    boundary.state = CrashBoundary.getDerivedStateFromError(null)
    expect(renderToStaticMarkup(boundary.render())).toContain('role="alert"')
  })

  it('records a render error', () => {
    const error = new Error('The page went wrong while it was being drawn.')
    expect(CrashBoundary.getDerivedStateFromError(error)).toEqual({ crashed: true })
  })

  it('stands in the place of the page, says what is still here, and offers the two ways past it', () => {
    const boundary = new CrashBoundary({ children: null })
    boundary.state = { crashed: true }
    const html = renderToStaticMarkup(boundary.render())
    expect(html).toContain('role="alert"')
    const drawn = words(html)
    expect(drawn).toContain('The page went wrong')
    expect(drawn).toContain(crashWords('Orders'))
    expect(drawn).toContain('Download it')
    expect(drawn).toContain('Reload')
  })

  it('hands over the diagram as it stands on screen, the unsaved edit included', () => {
    const handed = vi.spyOn(files, 'downloadDiagram').mockImplementation(() => undefined)
    const drawn = useDiagram.getState().addBlock('database', { x: 400, y: 0 })

    downloadOpenDiagram()

    expect(handed).toHaveBeenCalledOnce()
    expect(handed.mock.calls[0]?.[0].nodes.map((one) => one.id)).toEqual(['svc1', drawn])
    expect(handed.mock.calls[0]?.[1]).toBe('Orders')
  })
})
