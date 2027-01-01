import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// The mock of react is built on the panel's slots, and it runs while the state modules load, so this
// import stands before theirs.
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { Flow } from '../model/types.ts'
import { addFlow } from '../model/flows.ts'
import { core } from '../packs/core/manifest.ts'
import { exportDiagram } from '../io/exportFile.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { scenarioModel } from '../testing/scenarioFixture.ts'
import { ExportDialog } from './ExportDialog.tsx'

// The file goes to the browser's downloads, which nothing here has. What is asked of the download is what is followed.
vi.mock('../io/exportFile.ts', async (original) => ({
  ...(await original<typeof import('../io/exportFile.ts')>()),
  exportDiagram: vi.fn(),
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

/** The tab of the Flows panel that the sheet hands the focus on to. It is stood in, so what the sheet asks of it can be followed. */
const flowsTab = { focus: vi.fn() }

/** Puts a diagram with these flows on the screen, with the packs of a real session. */
const showing = (flows: Flow[]) => useDiagram.setState({ model: { ...orders.model, flows }, packs: [core] })

/** The screen as the sheet opens on it: the ordering diagram and its one scenario. */
const openOrders = () => showing([orders.flow])

beforeEach(() => {
  panel.reset()
  // The sheet asks the browser two things a server cannot answer: the computer's theme and the reader's
  // wish for less motion. A browser is stood in that answers neither dark nor reduced motion.
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  // The next frame runs at once here, so the focus the sheet asks for on it is seen before the press returns.
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1))
  // The card of the sheet watches the page for the focus, and the picture asks the theme's colours of
  // it. A page is stood in that has neither: the events of a target, and a probe that reads as no colour.
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    activeElement: null,
    getElementById: (id: string) => (id === 'tab-flows' ? flowsTab : undefined),
    createElement: () => ({ style: {}, dataset: {}, remove: () => undefined }),
    body: { append: () => undefined },
  }))
  vi.stubGlobal('HTMLElement', class extends EventTarget {})
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
  flowsTab.focus.mockReset()
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState({ id: 'home', name: 'Orders system' })
  useUi.setState({ exporting: true, toasts: [] })
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
  vi.mocked(exportDiagram).mockReset()
})

describe('the formats of the export sheet', () => {
  it('offers Animated SVG as the fourth format even when no scenario can play', () => {
    useDiagram.setState({ model: model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]), packs: [core] })
    const html = panel.draw()
    const at = (words: string) => html.indexOf(`>${words}</button>`)
    expect(at('Animated SVG')).toBeGreaterThan(at('Mermaid'))
    expect(html.match(/role="radio"/g)).toHaveLength(4)
    expect(html).not.toContain('An animation needs a scenario')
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
  it('mounts the lazy scenario controls and leaves the rest of the sheet as it was', () => {
    openOrders()
    const plain = panel.draw()
    expect(plain).not.toContain('data-scenario-controls')
    const chosen = panel.click('Animated SVG')
    // The controls arrive as their own fetch. Until they do, the sheet carries the marker of their mount
    // and its own parts as they were; the download stands closed until the controls bring their warnings.
    expect(chosen).toContain('data-scenario-controls')
    expect(chosen).toContain('A scenario that plays by itself. For GitHub READMEs, docs and web pages; not for X, LinkedIn or Slack.')
    expect(chosen).toContain('id="export-scale"')
    expect(chosen).toContain('id="export-legend"')
    expect(chosen).not.toContain('id="export-scenario"')
    expect(panel.button(/Download \.svg/).disabled).toBe(true)
  })

  it('stops announcing progress when the controls report an unavailable preview', () => {
    openOrders()
    panel.draw()
    panel.click('Animated SVG')
    const controls = vi.mocked(jsxDEV).mock.calls
      .map(([, props]) => props as { onPreview?: (url: string | null) => void })
      .findLast(props => props.onPreview)
    controls!.onPreview!(null)
    expect(panel.draw()).not.toContain('Making the preview')
    expect(panel.button(/Download \.svg/).disabled).toBe(true)
  })

  it('closes the download again when the last scenario loses its steps while the sheet is open', () => {
    openOrders()
    panel.draw()
    panel.click('Animated SVG')
    // The controls hand the sheet its download once their preview is on screen.
    const stale = vi.fn(async () => undefined)
    const controls = vi.mocked(jsxDEV).mock.calls
      .map(([, props]) => props as { onDownloadChange?: (handed: { download: () => Promise<void> } | null) => void })
      .findLast(props => props.onDownloadChange)
    controls!.onDownloadChange!({ download: stale })
    panel.draw()
    expect(panel.button(/Download \.svg/).disabled).toBe(false)
    // The scenario loses its last step while the sheet is open, from a live share, a second tab or a collaborator's
    // undo. The controls go with it, but the download they handed over stays with the sheet.
    showing([])
    panel.draw()
    expect(panel.button(/Download \.svg/).disabled).toBe(true)
    // The rule holds in the handler too, not only on the button.
    panel.button(/Download \.svg/).onClick()
    expect(stale).not.toHaveBeenCalled()
    expect(exportDiagram).not.toHaveBeenCalled()
  })

  it('says the preview is on its way, in the room the picture takes', () => {
    openOrders()
    panel.draw()
    const chosen = panel.click('Animated SVG')
    // The picture is asked for as its own fetch. Until it comes, its room is kept and says so, so the
    // sheet neither collapses and jumps back when the picture arrives nor shows nothing where it will be.
    expect(chosen).toMatch(/<(?:figure|div|p)[^>]*class="export__preview[^"]*"[^>]*role="status"/)
    expect(chosen).toContain('Making the preview')
  })

  it('says why nothing can play and offers to add a scenario, with the download closed', () => {
    useDiagram.setState({ model: model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]), packs: [core] })
    panel.draw()
    const chosen = panel.click('Animated SVG')
    expect(chosen).toContain('An animation needs a scenario with at least one step.')
    // Throws if the button is missing.
    panel.button('Add a scenario')
    // Nothing to control, so the controls are not mounted and the emitter is never fetched.
    expect(chosen).not.toContain('data-scenario-controls')
    expect(chosen).not.toContain('id="export-scenario"')
    // Nothing is on its way either, so the preview's waiting place is not kept.
    expect(chosen).not.toContain('Making the preview')
    expect(chosen).not.toContain('export__preview')
    expect(panel.button(/Download \.svg/).disabled).toBe(true)
  })

  it('says the same when every scenario is empty', () => {
    // A scenario with no steps has nothing to play, so the sheet treats it like no scenario at all.
    const withEmpty = addFlow(model([node('svc1', 'service')]))
    showing(withEmpty.flows ?? [])
    panel.draw()
    expect(panel.click('Animated SVG')).toContain('An animation needs a scenario with at least one step.')
  })

  it('closes the sheet and opens Flows in the panel when adding a scenario', () => {
    useDiagram.setState({ model: model([node('svc1', 'service')]), packs: [core] })
    useUi.setState({ panelOpen: false })
    panel.draw()
    panel.click('Animated SVG')
    panel.click('Add a scenario')
    expect(useUi.getState()).toMatchObject({ exporting: false, tab: 'flows', panelOpen: true })
    // Nothing is created from the sheet; the Flows tab offers to record one.
    expect(useDiagram.getState().model.flows ?? []).toHaveLength(0)
  })

  it('leaves an open panel open when adding a scenario', () => {
    useDiagram.setState({ model: model([node('svc1', 'service')]), packs: [core] })
    useUi.setState({ panelOpen: true })
    panel.draw()
    panel.click('Animated SVG')
    panel.click('Add a scenario')
    expect(useUi.getState()).toMatchObject({ exporting: false, tab: 'flows', panelOpen: true })
  })

  it('gives the focus to the Flows tab, where the sheet would otherwise hand it back to More behind the panel', () => {
    useDiagram.setState({ model: model([node('svc1', 'service')]), packs: [core] })
    panel.draw()
    panel.click('Animated SVG')
    expect(flowsTab.focus).not.toHaveBeenCalled()
    panel.click('Add a scenario')
    expect(flowsTab.focus).toHaveBeenCalledOnce()
  })
})

describe('a download that could not be made', () => {
  it('keeps the sheet open and names the format that was chosen', async () => {
    openOrders()
    vi.mocked(exportDiagram).mockRejectedValueOnce(new Error('refused'))
    panel.draw()
    panel.click(/Download \.svg/)
    await vi.waitFor(() => {
      panel.draw()
      expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('The SVG could not be made. A PNG or Mermaid may still work.')
    })
    // The sheet stays, so another format is one press away instead of a reopened sheet.
    expect(useUi.getState().exporting).toBe(true)
    expect(panel.draw()).toContain('>PNG</button>')
  })
})
