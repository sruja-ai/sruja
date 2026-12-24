import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'

// The panel moves the view to a block that was added. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

// Nothing here has a window to be the width of. Whether it is too narrow for two panels is `narrow`, and whether it is
// 1440 wide or narrower is `tight`; a test sets either.
const window = { narrow: false, tight: false }
vi.mock('../state/layout.ts', async (original) => ({
  ...(await original<typeof import('../state/layout.ts')>()),
  useNarrowWindow: () => window.narrow,
  // A window too narrow for two panels has no room for them either.
  useNoRoomForPanels: () => window.narrow,
  useTightWindow: () => window.tight,
}))

import { Palette } from './Palette.tsx'

const CATEGORIES = ['Compute', 'Data', 'Messaging', 'Traffic', 'People', 'Systems', 'Clients', 'External', 'Containers', 'Annotations']

/** The name of each group of the list, in the order they are drawn. */
const groups = (html: string) => [...html.matchAll(/<h3 class="palette__category">([^<]*)<\/h3>/g)].map((match) => match[1])

/** The name of every block offered in the list, in the order they are drawn. The two tabs of the header name themselves now, for the rail where their text is hidden, and are chrome rather than blocks — so they stand outside this reading. */
const offered = (html: string) => [...html.matchAll(/<button\b[^>]*aria-label="([^"]*)"/g)].map((match) => match[1]).filter((name) => name !== 'Blocks' && name !== 'Map')

const draw = () => renderToStaticMarkup(<Palette />)

// Found by hand: one click on Service added a service, and a second click on the same spot added a database, because two
// groups had appeared above the list and moved it down.
describe('the blocks panel', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service')]))
    useUi.setState({ paletteOpen: true, paletteCompact: false, selected: { nodes: [], edges: [] }, recent: [], viewOnly: false })
  })

  it.each([false, true])('offers no block while the diagram is view-only, says why, and leaves the map as it is (icons only: %s)', (paletteCompact) => {
    useUi.setState({ viewOnly: true, paletteCompact, selected: { nodes: ['svc'], edges: [] }, recent: ['service'] })
    const html = draw()
    expect(groups(html)).toEqual([])
    expect(offered(html).filter((name) => name?.startsWith('Add'))).toEqual([])
    expect(html).not.toContain('draggable')
    expect(html).not.toContain('Find a block')
    expect(html).toContain('Edit diagram')
    if (!paletteCompact) expect(html).toContain('This diagram is view-only, so no block can be added.')

    useUi.setState({ paletteTab: 'map' })
    const map = draw()
    useUi.setState({ paletteTab: 'blocks' })
    expect(map).not.toContain('Edit diagram')
  })

  it('keeps every category where it is when a block is selected and others have been used', () => {
    const idle = draw()
    useUi.setState({ selected: { nodes: ['svc'], edges: [] }, recent: ['service'] })
    const after = draw()

    expect(groups(idle)).toEqual(CATEGORIES)
    // The blocks used lately follow the categories. What comes after the selected block comes last of all, since it is
    // added beside that block and not in the middle of the view.
    expect(groups(after)).toEqual([...CATEGORIES, 'Recently used', 'Likely next'])
  })

  // A first-time user in a window too narrow for two panels must not have to know the icons: opened,
  // the panel shows the names of the blocks and the search, and keeps the rail and the way away.
  it('shows the names of the blocks, and the search, in a window too narrow for two panels', () => {
    window.narrow = true
    const html = draw()
    window.narrow = false

    expect(html).not.toMatch(/palette--compact/)
    expect(html).toMatch(/id="palette-search"/)
    expect(html).toMatch(/palette__label/)
    // The rail is one press away, and so is putting the panel away.
    expect(html).toMatch(/aria-label="Show only icons"/)
    expect(html).toMatch(/aria-label="Hide the blocks panel"/)
  })

  // The names are not folded away by the window at all in one too narrow for two panels, so the
  // header's toggle there is the rail itself, for the visit alone (the P1 review, and the PR
  // review: the rail there does not follow the person to a wider window).
  it('folds to the rail and back from the header in such a window, for the visit', () => {
    const [panel] = Object.values(import.meta.glob<string>('./Palette.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(panel).toMatch(/if \(narrow\) return ui\.togglePaletteNarrowRail\(\)/)
  })

  it('offers the blocks of the categories in the same order, in the same places, whatever else is listed', () => {
    const idle = offered(draw())
    useUi.setState({ selected: { nodes: ['svc'], edges: [] }, recent: ['service'] })

    expect(offered(draw()).slice(0, idle.length)).toEqual(idle)
    // After the one button of the header.
    expect(idle.slice(1, 3)).toEqual(['Add Service', 'Add Job'])
  })

  // The two add actions do a different thing - one lands the block in the middle of the view, the
  // other lands it beside the block picked and joins them - so they say so where a screen reader
  // reads them, in the name of the button itself.
  it('says of what usually comes next that it joins the block picked', () => {
    useUi.setState({ selected: { nodes: ['svc'], edges: [] } })
    const said = offered(draw())

    // A database of the categories is added on its own; a database of what comes next is joined.
    expect(said.filter((label) => label === 'Add Database').length).toBeGreaterThanOrEqual(1)
    expect(said).toContain('Add Database, joined to svc')
  })

  // An icon alone cannot say why its block is listed twice, so the rail leaves out what only repeats the categories.
  it('offers each block of the categories once in the rail of icons, however lately it was used', () => {
    useUi.setState({ paletteCompact: true, recent: ['database', 'service', 'client'] })
    const said = offered(draw())

    expect(said.filter((name) => name === 'Add Service')).toHaveLength(1)
    expect(said.filter((name) => name === 'Add Database')).toHaveLength(1)
    expect(groups(draw())).toEqual(CATEGORIES)
  })

  it('names the group of what comes next in the rail, and says on hover that it joins the block picked', () => {
    useUi.setState({ paletteCompact: true, selected: { nodes: ['svc'], edges: [] }, recent: ['service'] })
    const html = draw()

    expect(groups(html)).toEqual([...CATEGORIES, 'Next'])
    expect(html).toMatch(/title="Add Database, joined to svc\. [^"]+"/)
  })

  it('says in its header, which stays put, where what comes after the selected block is listed', () => {
    expect(draw()).toContain('Drag onto the canvas, or click to add.')

    useUi.setState({ selected: { nodes: ['svc'], edges: [] } })
    const after = draw()

    expect(after).toContain('What usually comes after it is at the end of this list.')
    expect(after).not.toContain('Drag onto the canvas, or click to add.')
  })

  it('goes back to its usual hint when the block selected has nothing that comes after it', () => {
    useDiagram.setState({ model: model([node('db', 'database')]) }, false)
    useUi.setState({ selected: { nodes: ['db'], edges: [] } })

    expect(draw()).toContain('Drag onto the canvas, or click to add.')
  })
})

// Found by hand: beside both panels in a window 1440 wide or narrower, a diagram was drawn small, with 420 pixels of it off
// screen once the review was opened after the load.
describe('the blocks panel in a window 1440 wide or narrower', () => {
  /** The class of the panel and the name of the button in its header, which says what pressing it does. */
  const look = (html: string) => ({ icons: html.includes('palette palette--compact'), button: offered(html)[0] })

  beforeEach(() => {
    window.tight = true
    useUi.setState({ paletteOpen: true, paletteCompact: false, paletteNamesByHand: false, panelOpen: true })
  })
  afterEach(() => {
    window.tight = false
  })

  it('is down to icons while the right panel is open, and offers the names', () => {
    expect(look(draw())).toEqual({ icons: true, button: 'Show block names' })

    // With the panel closed there is room for the names, and the button offers icons as it always did.
    useUi.setState({ panelOpen: false })
    expect(look(draw())).toEqual({ icons: false, button: 'Show only icons' })
  })

  it('shows the names for the rest of the visit once they are asked for, with the panel closed and opened again', () => {
    useUi.getState().setPaletteNamesByHand(true)

    expect(look(draw())).toEqual({ icons: false, button: 'Show only icons' })
    useUi.setState({ panelOpen: false })
    useUi.setState({ panelOpen: true })
    expect(look(draw())).toEqual({ icons: false, button: 'Show only icons' })
  })

  it('is down to icons where the person set it so, and offers the names there too', () => {
    useUi.setState({ paletteCompact: true })

    expect(look(draw())).toEqual({ icons: true, button: 'Show block names' })
  })
})

// The Map tab, folded to icons, is not the compact blocks column but a rail of the way down.
describe('the Map tab folded to icons', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ paletteOpen: true, paletteTab: 'map', paletteCompact: false, mapFolded: {} })
  })

  it('renders the rail where the person set it to icons, and the compact palette on Blocks', () => {
    useUi.setState({ paletteCompact: true })
    const map = draw()
    expect(map).toContain('palette palette--rail')
    expect(map).toContain('class="map-rail"')

    useUi.setState({ paletteTab: 'blocks' })
    const blocks = draw()
    expect(blocks).toContain('palette palette--compact')
    expect(blocks).not.toContain('map-rail')
  })

  it('wires the Blocks and Map tabs to a tabpanel with roving tabIndex', () => {
    useUi.setState({ paletteTab: 'blocks', paletteCompact: false })
    const blocks = draw()
    expect(blocks).toContain('id="palette-tab-blocks"')
    expect(blocks).toContain('aria-controls="palette-tabpanel"')
    expect(blocks).toContain('id="palette-tabpanel" role="tabpanel" aria-labelledby="palette-tab-blocks"')
    expect(blocks).toMatch(/id="palette-tab-blocks"[^>]*tabindex="0"/)
    expect(blocks).toMatch(/id="palette-tab-map"[^>]*tabindex="-1"/)

    useUi.setState({ paletteTab: 'map' })
    const map = draw()
    expect(map).toContain('id="palette-tabpanel" role="tabpanel" aria-labelledby="palette-tab-map"')
    expect(map).toMatch(/id="palette-tab-blocks"[^>]*tabindex="-1"/)
    expect(map).toMatch(/id="palette-tab-map"[^>]*tabindex="0"/)
  })
})
