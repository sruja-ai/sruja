import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsxDEV } from 'react/jsx-dev-runtime'
// The mock of react is built on the panel's slots, and it runs while the state modules load, so this
// import stands before theirs.
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { exportScenarioSvg } from '../io/exportFile.ts'
import type { Flow, Step } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { scenarioModel } from '../testing/scenarioFixture.ts'
import { ExportDialog } from './ExportDialog.tsx'

// The file goes to the browser's downloads, which nothing here has. What is asked of the download is what is followed.
vi.mock('../io/exportFile.ts', async (original) => ({
  ...(await original<typeof import('../io/exportFile.ts')>()),
  exportScenarioSvg: vi.fn(),
}))

// The stores are read as they are now, the way a server reads them. The state and effects of the sheet are kept
// between draws, so that a press on one of its controls can be followed to what it draws next.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

const panel = panelTest(() => renderToStaticMarkup(<ExportDialog />))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
}))

/** The ordering diagram and its outage scenario, the one the export is held to. */
const orders = scenarioModel()

/** A caption long enough that its step holds the full six seconds the talk allows a step. */
const LONG_CAPTION =
  'Orders DB takes no writes while it is down, so every order that arrives during the outage waits on the queue instead of being written, and the team watches the backlog grow until the database comes back and takes over.'

/** Puts a diagram with these flows on the screen, with the packs of a real session. */
const showing = (flows: Flow[]) => useDiagram.setState({ model: { ...orders.model, flows }, packs: [core] })

/** The screen as the sheet opens on it: the ordering diagram and its one scenario. */
const openOrders = () => showing([orders.flow])

/** The drawing of the one picture on the sheet, taken back out of its data address. */
const previewOf = (html: string) => decodeURIComponent(/<img src="([^"]+)"/.exec(html)?.[1] ?? '')

/** Chooses a look on the sheet's Background select, the way a press on it would. */
const chooseLook = (look: string) => {
  const control = vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as { id?: string; onChange?: (event: { target: { value: string } }) => void }).find(({ id }) => id === 'export-background')
  if (!control?.onChange) throw new Error('Missing the background select')
  control.onChange({ target: { value: look } })
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  // The sheet asks the browser two things a server cannot answer: the computer's theme and the reader's
  // wish for less motion. A browser is stood in that answers neither dark nor reduced motion.
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  // The card of the sheet watches the page for the focus, and the picture asks the theme's colours of
  // it. A page is stood in that has neither: the events of a target, and a probe that reads as no colour.
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    activeElement: null,
    createElement: () => ({ style: {}, dataset: {}, remove: () => undefined }),
    body: { append: () => undefined },
  }))
  vi.stubGlobal('HTMLElement', class extends EventTarget {})
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState({ id: 'home', name: 'Orders system' })
  useUi.setState({ exporting: true, toasts: [] })
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
  vi.mocked(exportScenarioSvg).mockReset()
})

describe('the formats of the export sheet', () => {
  it('keeps the three formats it had when no scenario can play', () => {
    useDiagram.setState({ model: model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]), packs: [core] })
    const html = panel.draw()
    expect(html).toContain('>SVG</button>')
    expect(html).toContain('>PNG</button>')
    expect(html).toContain('>Mermaid</button>')
    expect(html).not.toContain('Animated SVG')
    expect(html).not.toContain('Scenario')
  })

  it('offers Animated SVG as the fourth format when a scenario has something to play', () => {
    openOrders()
    const html = panel.draw()
    const at = (words: string) => html.indexOf(`>${words}</button>`)
    expect(at('Animated SVG')).toBeGreaterThan(at('Mermaid'))
    expect(html.match(/role="radio"/g)).toHaveLength(4)
  })
})

describe('choosing Animated SVG', () => {
  it('shows the scenario, the looks without a clear background, the hint and a preview that plays', async () => {
    openOrders()
    panel.draw()
    panel.click('Animated SVG')
    const chosen = await vi.waitFor(() => {
      const html = panel.draw()
      expect(previewOf(html)).toContain('<animateMotion')
      return html
    })
    expect(chosen).toContain('>Scenario</span>')
    expect(chosen).toContain('Place an order')
    expect(chosen).toContain('>Light</option>')
    expect(chosen).toContain('>Dark</option>')
    expect(chosen).toContain('>Auto</option>')
    expect(chosen).not.toContain('Transparent')
    expect(chosen).toContain('A scenario that plays by itself. For GitHub READMEs, docs and web pages; not for X, LinkedIn or Slack.')
    // Two parts of its steps play in another diagram, and the sheet says so before anything is saved.
    expect(chosen).toContain('2 steps happen in another diagram and are shown as words.')
    expect(previewOf(chosen)).toContain('<animateMotion')
    // The reduced-motion limit is the format's own, said whatever the reader's setting is, and the
    // auto look follows the viewer's computer, not this page. React writes an apostrophe escaped.
    expect(chosen).toContain('may still see it move when it is shown as an image')
    expect(chosen).toContain('Auto follows the viewer&#x27;s system appearance, not the web page&#x27;s own theme.')
  })

  it('says the auto note only while the auto look is chosen', () => {
    openOrders()
    panel.draw()
    const chosen = panel.click('Animated SVG')
    expect(chosen).toContain('Auto follows the viewer&#x27;s system appearance, not the web page&#x27;s own theme.')
    const lit = chooseLook('light')
    expect(lit).not.toContain('Auto follows')
  })

  it('shows a still with its note when the reader has asked for less motion', async () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }) })
    openOrders()
    panel.draw()
    panel.click('Animated SVG')
    const chosen = await vi.waitFor(() => {
      const html = panel.draw()
      expect(html).toContain('may still see it move when it is shown as an image')
      return html
    })
    expect(previewOf(chosen)).not.toContain('<animate')
  })

  it('says step for the one part that plays in another diagram', async () => {
    showing([
      {
        id: 'one-away',
        name: 'One away',
        steps: [
          { id: 'a1', type: 'message', edge: 'gateway->orders', caption: 'The gateway asks Orders API to place the order.' },
          { id: 'a2', type: 'note', diagram: 'other', caption: 'Another team walks their own runbook.' },
        ],
      },
    ])
    panel.draw()
    panel.click('Animated SVG')
    const chosen = await vi.waitFor(() => {
      const html = panel.draw()
      expect(html).toContain('1 step happens in another diagram and is shown as words.')
      return html
    })
    expect(chosen).toContain('1 step happens in another diagram and is shown as words.')
  })

  it('says when the minute of the file trims a long scenario', async () => {
    const steps = Array.from({ length: 12 }, (_, at): Step => ({ id: `s${at + 1}`, type: 'note', caption: LONG_CAPTION }))
    showing([{ id: 'long', name: 'The whole outage', steps }])
    panel.draw()
    panel.click('Animated SVG')
    const trimmed = await vi.waitFor(() => {
      const html = panel.draw()
      expect(html).toContain('Long scenario: the file shows the first 10 of 12 steps (60 s).')
      return html
    })
    expect(trimmed).toContain('Long scenario: the file shows the first 10 of 12 steps (60 s).')
  })
})

describe('the download of an Animated SVG', () => {
  it('asks for the file with the diagram, the packs, the scenario and the choices made', () => {
    openOrders()
    panel.draw()
    panel.click('Animated SVG')
    panel.click(/Download \.svg/)
    const state = useDiagram.getState()
    expect(vi.mocked(exportScenarioSvg)).toHaveBeenCalledOnce()
    expect(vi.mocked(exportScenarioSvg)).toHaveBeenCalledWith(state.model, 'home', state.packs, orders.flow, { look: 'auto', scale: 2, legend: true }, 'Orders system')
  })
})
