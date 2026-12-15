import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The top bar asks the canvas for its view only to move it. Nothing here has a canvas to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The bar is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { shareServiceIs } from '../io/share.ts'
import { moreItems } from './more.ts'
import { Toolbar } from './Toolbar.tsx'

/** A diagram with layers and a scenario to play: everything the top bar can react to is there. */
const full = () => ({
  ...model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]),
  layers: [{ id: 'ingest', name: 'Ingestion', order: 0, orientation: 'column' as const }],
  flows: [{ id: 'nightly', name: 'Nightly load', steps: [{ id: 's1', type: 'process' as const, caption: 'The service calls the store.', nodes: ['svc1'] }] }],
})

/** The name of every button on the bar itself: what is drawn before any sheet it can open. */
const barButtons = (html: string) => [...html.slice(0, html.indexOf('role="dialog"') === -1 ? undefined : html.indexOf('role="dialog"')).matchAll(/<button\b[^>]*\baria-label="([^"]*)"/g)].map((match) => match[1])

/** What each row of the open More sheet is called, in order. */
const rowLabels = (html: string) => [...html.slice(html.indexOf('role="dialog"')).matchAll(/<span class="menu__label">([^<]*)<\/span>/g)].map((match) => match[1])

describe('the top bar', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(full())
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ morePage: null, paletteOpen: true, panelOpen: true, layersShown: true, theme: 'system', sharing: false, viewOnly: false })
    shareServiceIs('')
  })

  it('keeps the bar quiet, with everything a diagram can have on show', () => {
    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.length).toBeLessThanOrEqual(7)
    expect(bar).toEqual(['Diagrams', 'Undo', 'Redo', 'Packs', 'Present a scenario', 'Review panel', 'More'])
  })

  it('has no Present button when there is nothing to play', async () => {
    await useDiagram.getState().open(model())

    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toEqual(['Diagrams', 'Undo', 'Redo', 'Packs', 'Review panel', 'More'])
  })

  // The panel can start put away, in a window too narrow for both beside the canvas, so its button is the way to it.
  it('says with its button whether the review panel is on show', () => {
    const pressed = () => renderToStaticMarkup(<Toolbar />).match(/<button\b[^>]*aria-label="Review panel"[^>]*>/)?.[0].match(/aria-pressed="(\w+)"/)?.[1]

    expect(pressed()).toBe('true')
    useUi.setState({ panelOpen: false })
    expect(pressed()).toBe('false')
  })

  it('lists in its More sheet every action it keeps out of sight', () => {
    // On a page that can share, which is one with a share service set for it.
    shareServiceIs('https://share.example')
    useUi.getState().setMorePage('main')
    const html = renderToStaticMarkup(<Toolbar />)
    const offered = moreItems({ hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: false, canShare: true, file: null, unseen: 0 })

    // The advanced rows start put away: their heading alone stands between the everyday rows and
    // the rest, closed, with the rows behind it — nothing is lost.
    const everyday = offered[0]!
    const rest = offered.slice(2)
    expect(rowLabels(html)).toEqual([...everyday.items.map((item) => item.label), ...rest.flatMap((section) => section.items.map((item) => item.label))])
    expect(html).toContain('>Advanced</button>')
    expect(html).toContain('aria-expanded="false"')

    // With none, there is nothing to share through, and the row is not there to lead to nothing.
    shareServiceIs('')
    expect(rowLabels(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })

  it('offers Share on the bar when the page can share, between Packs and Present', () => {
    shareServiceIs('https://share.example')

    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.indexOf('Share')).toBe(bar.indexOf('Packs') + 1)
    expect(bar.indexOf('Share')).toBe(bar.indexOf('Present a scenario') - 1)
  })

  it('offers Share in view-friendly mode too, and not at all when the page cannot share', () => {
    shareServiceIs('https://share.example')
    useUi.setState({ viewOnly: true })
    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Share')

    shareServiceIs('')
    expect(barButtons(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })

  it('hides editing tools in view-friendly mode and offers a clear switch into editing', () => {
    useUi.setState({ viewOnly: true })
    const html = renderToStaticMarkup(<Toolbar />)
    const bar = barButtons(html)

    expect(bar).toEqual(['Diagrams', 'Present a scenario', 'Review panel', 'Edit diagram', 'More'])
    // The bar says it is for looking, since under 600 wide its rows depend on it.
    expect(html).toMatch(/<header class="topbar topbar--viewing">/)
  })

  it('offers a switch back to view-friendly mode while editing on a phone-sized window', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      useUi.setState({ viewOnly: false })
      const bar = barButtons(renderToStaticMarkup(<Toolbar />))

      expect(bar).toContain('Undo')
      expect(bar).toContain('View only')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
