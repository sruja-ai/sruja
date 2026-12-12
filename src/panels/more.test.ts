import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { carryOut, moreItems } from './more.ts'
import type { MoreAction, MoreView } from './more.ts'

const labels = (sections: ReturnType<typeof moreItems>) => sections.flatMap((section) => section.items.map((item) => item.label))
/** A diagram with layers, with everything that can be shown on show. */
const everything: MoreView = { hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: true }
const items = (view: MoreView) => moreItems(view).flatMap((section) => section.items)

describe('what the More sheet offers', () => {
  it('holds everything that was taken off the top bar', () => {
    expect(labels(moreItems(everything))).toEqual([
      'Examples',
      'Download',
      'Export',
      'Select everything',
      'Keyboard shortcuts',
      'Match the computer',
      'Light',
      'Dark',
      'Projector',
      'Hide the layer bands',
      'Hide the blocks panel',
      'Hide the review panel',
      'Hide the mini-map',
    ])
  })

  it('names a row that shows or hides by what it will do now', () => {
    const hidden: MoreView = { ...everything, layersShown: false, paletteOpen: false, panelOpen: false, miniMapShown: false }

    expect(labels(moreItems(hidden)).slice(-4)).toEqual(['Show the layer bands', 'Show the blocks panel', 'Show the review panel', 'Show the mini-map'])
    expect(labels(moreItems({ ...hidden, layersShown: true, paletteOpen: true })).slice(-4)).toEqual(['Hide the layer bands', 'Hide the blocks panel', 'Show the review panel', 'Show the mini-map'])
  })

  it('offers the layer bands only when the diagram has layers', () => {
    expect(labels(moreItems({ ...everything, hasLayers: false }))).not.toContain('Hide the layer bands')
  })

  it('offers to show the small map, which is off until asked for', () => {
    expect(labels(moreItems({ ...everything, miniMapShown: false }))).toContain('Show the mini-map')
    expect(labels(moreItems(everything))).not.toContain('Show the mini-map')
  })

  it('says which theme is in use, and gives the keys where there are any', () => {
    expect(items(everything).filter((item) => item.chosen).map((item) => item.label)).toEqual(['Match the computer'])
    expect(items({ ...everything, theme: 'projector' }).filter((item) => item.chosen).map((item) => item.label)).toEqual(['Projector'])
    expect(items(everything).filter((item) => item.shortcut !== undefined).map((item) => item.label)).toEqual(['Download', 'Select everything', 'Keyboard shortcuts'])
  })
})

describe('doing what a row of the More sheet says', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(
      model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')]),
    )
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({
      morePage: 'main',
      selected: { nodes: [], edges: [] },
      tab: 'flows',
      paletteOpen: true,
      panelOpen: true,
      layersShown: true,
      theme: 'system',
      exporting: false,
      miniMapShown: false,
    })
  })

  const row = (action: MoreAction) => {
    const found = items(everything).find((item) => item.action === action)
    if (!found) throw new Error(`The More sheet has no row "${action}".`)
    return found
  }

  it('opens the examples', () => {
    carryOut(row('examples').action)

    expect(useUi.getState().morePage).toBe('examples')
  })

  it('opens the shortcuts, as the ? key does', () => {
    carryOut(row('help').action)

    expect(useUi.getState().morePage).toBe('shortcuts')
  })

  it('downloads the open diagram as a file, and closes the sheet', () => {
    // Handing a file over needs a browser, so the row is held to calling the one action that does it.
    const saveAs = vi.spyOn(useDiagrams.getState(), 'saveAs').mockImplementation(() => undefined)

    carryOut(row('download').action)

    expect(saveAs).toHaveBeenCalledOnce()
    expect(useUi.getState().morePage).toBeNull()
  })

  it('opens the export sheet over the diagram', () => {
    carryOut(row('export').action)

    expect(useUi.getState().exporting).toBe(true)
    expect(useUi.getState().morePage).toBeNull()
  })

  it('selects every block and connection, and leaves the open tab alone', () => {
    carryOut(row('select-all').action)

    expect(useUi.getState().selected).toEqual({ nodes: ['svc1', 'db1'], edges: ['e1'] })
    expect(useUi.getState().tab).toBe('flows')
    expect(useUi.getState().morePage).toBeNull()
  })

  it('shows and hides, and stays open for the next', () => {
    carryOut(row('toggle-bands').action)
    carryOut(row('toggle-blocks-panel').action)
    carryOut(row('toggle-review-panel').action)

    carryOut(row('toggle-mini-map').action)

    expect(useUi.getState()).toMatchObject({ layersShown: false, paletteOpen: false, panelOpen: false, miniMapShown: true, morePage: 'main' })
  })

  it('changes the theme, and stays open to try another', () => {
    carryOut(row('theme:dark').action)

    expect(useUi.getState()).toMatchObject({ theme: 'dark', morePage: 'main' })
  })
})
