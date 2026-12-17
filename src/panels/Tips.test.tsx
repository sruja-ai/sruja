import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putTipsAway } from '../io/tips.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Tips } from './Tips.tsx'
import { TIPS, putTheTipsAway, startANewSystem } from './tips.ts'

vi.mock('../io/tips.ts', () => ({ putTipsAway: vi.fn() }))

// The bar is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

/** What the bar says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ')

describe('the tips of a first visit', () => {
  beforeEach(() => {
    vi.mocked(putTipsAway).mockClear()
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage({
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    })
    useUi.setState({ tips: true })
  })

  it('are four, each a few words: a block, a connection, the review, and a scenario that goes wrong', () => {
    expect(TIPS).toHaveLength(4)
    expect(TIPS.map(([name]) => name)).toEqual(['Add a block', 'Connect two', 'Review', 'See it go wrong'])
    for (const [, said] of TIPS) expect(said.length).toBeLessThan(80)
  })

  it('say them in a bar with the way to a blank canvas and the way to put them away', () => {
    const html = renderToStaticMarkup(<Tips />)

    for (const [name, said] of TIPS) expect(words(html)).toContain(`${name} ${said}`)
    expect(html).toMatch(/<section class="tips" aria-label="Tips for getting started">/)
    expect(html).toMatch(/<button[^>]*>New system<\/button>/)
    expect(html).toMatch(/<button[^>]*aria-label="Put the tips away"/)
  })

  it('are put away for good by their own button, and no longer shown', () => {
    putTheTipsAway()

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)
  })

  it('lead to a blank canvas that is a diagram of its own, leaving what was there kept', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Orders system example', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))

    await startANewSystem()

    expect(useDiagrams.getState().name).toBe('Untitled system overview')
    expect(useDiagram.getState().model.nodes).toHaveLength(0)
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual(['Orders system example', 'Untitled system overview'])
  })

  // Where the window is too narrow for the panels, the review floats over the canvas; on a blank
  // diagram there is nothing to read in it, and the way in is what starting blank asks for.
  it('put the review away on a blank canvas where the panels have no room, until the window has room again', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Orders system example', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ panelOpen: true, panelsChosen: { palette: false, panel: false } })
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 1099px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    try {
      await startANewSystem()

      expect(useUi.getState().panelOpen).toBe(false)
      // Not the person's own choice, so it follows the window again: given room, it comes back.
      useUi.getState().followWindow(false)
      expect(useUi.getState().panelOpen).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('leave the review as it is on a blank canvas where there is room for the panels', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Orders system example', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ panelOpen: true })

    await startANewSystem()

    expect(useUi.getState().panelOpen).toBe(true)
  })

  // A window too narrow for the blocks panel puts it away, so the tip can no longer say to click in
  // it: it says the way that works there, which is to type.
  it('say the way to a block that works while the blocks panel is put away', () => {
    useUi.setState({ paletteOpen: false })
    const html = words(renderToStaticMarkup(<Tips />))

    expect(html).not.toContain('Click one in the blocks panel')
    expect(html).toContain('Add a block Type anywhere on the canvas to find one, or drag it on.')
  })

  it('still say of the blocks panel while it is on show', () => {
    useUi.setState({ paletteOpen: true })
    const html = words(renderToStaticMarkup(<Tips />))

    expect(html).toContain('Add a block Click one in the blocks panel, or drag it on.')
  })

  // In view-friendly mode (a phone, by default) typing on the canvas is put away, so the way in is
  // the switch to editing on the bar (the PR review).
  it('say the way to a block that works while the diagram is only looked at', () => {
    useUi.setState({ paletteOpen: false, viewOnly: true })
    const html = words(renderToStaticMarkup(<Tips />))

    expect(html).not.toContain('Type anywhere on the canvas')
    expect(html).toMatch(/Add a block Press the pencil on the bar/)
  })

  // The chosen start is an answer to the tips: they go away for good, and the drawing area takes the
  // keys. Both happen in a page, which a server that draws one once has none of, so where the focus
  // lands is read from the source.
  it('are put away for good by the blank canvas too, and the drawing area takes the focus', async () => {
    await startANewSystem()

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)

    const [tips] = Object.values(import.meta.glob<string>('./tips.ts', { eager: true, query: '?raw', import: 'default' }))
    expect(tips).toMatch(/app__canvas/)
  })
})
