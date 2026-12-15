import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Watching } from '../io/share.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { carryOut, moreItems, unseenCount, whereKept } from './more.ts'
import type { MoreAction, MoreView } from './more.ts'

const labels = (sections: ReturnType<typeof moreItems>) => sections.flatMap((section) => section.items.map((item) => item.label))
/** A diagram with layers, with everything that can be shown on show, on a page that can share, with nothing unseen. */
const everything: MoreView = { hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: true, canShare: true, file: null, unseen: 0 }
const items = (view: MoreView) => moreItems(view).flatMap((section) => section.items)

describe('what the More sheet offers', () => {
  it('holds everything that was taken off the top bar', () => {
    expect(labels(moreItems(everything))).toEqual([
      'Examples',
      'Describe a system',
      'Download',
      'Export',
      'Share',
      'Tidy diagram',
      'Select everything',
      'Keyboard shortcuts',
      // The four that not everyone needs stand under Advanced, and are still offered.
      'Compare designs',
      'Compare with what is deployed…',
      'Custom blocks',
      'Check against a policy',
      'Challenges',
      'Review stats',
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

  it('stands the four that not everyone needs apart, under a heading of their own', () => {
    const sections = moreItems(everything)

    expect(sections.map((section) => section.title)).toEqual([undefined, 'Advanced', 'Theme', 'Show and hide'])
    expect(labels([sections[0]!])).toEqual(['Examples', 'Describe a system', 'Download', 'Export', 'Share', 'Tidy diagram', 'Select everything', 'Keyboard shortcuts'])
    // The sheet starts with the advanced rows put away, so it says so.
    expect(sections[1]!.advanced).toBe(true)
    expect(labels([sections[1]!])).toEqual(['Compare designs', 'Compare with what is deployed…', 'Custom blocks', 'Check against a policy', 'Challenges', 'Review stats'])
  })

  it('leaves nothing out: every action of the sheet is still on it', () => {
    const actions = moreItems(everything).flatMap((section) => section.items.map((item) => item.action))

    for (const action of ['examples', 'describe', 'download', 'export', 'share', 'tidy', 'select-all', 'help', 'compare', 'custom-blocks', 'policy', 'challenges', 'theme:light', 'toggle-mini-map'] as const) {
      expect(actions).toContain(action)
    }
  })

  it('names a row that shows or hides by what it will do now', () => {
    const hidden: MoreView = { ...everything, layersShown: false, paletteOpen: false, panelOpen: false, miniMapShown: false }

    expect(labels(moreItems(hidden)).slice(-4)).toEqual(['Show the layer bands', 'Show the blocks panel', 'Show the review panel', 'Show the mini-map'])
    expect(labels(moreItems({ ...hidden, layersShown: true, paletteOpen: true })).slice(-4)).toEqual(['Hide the layer bands', 'Hide the blocks panel', 'Show the review panel', 'Show the mini-map'])
  })

  it('offers to share only where a page has a service to share through', () => {
    expect(labels(moreItems(everything))).toContain('Compare designs')
    expect(labels(moreItems(everything))).toContain('Share')

    expect(labels(moreItems({ ...everything, canShare: false }))).not.toContain('Share')
  })

  it('has the list of diagrams name a link only where one can be made', () => {
    expect(whereKept(false)).toBe('Kept in this browser only. Save one as a file to keep it somewhere else.')
    expect(whereKept(true)).toBe('Kept in this browser only. Save one as a file, or share a link, to keep it somewhere else.')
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
    expect(items(everything).find((item) => item.action === 'share')?.hint).toBe('A link for anyone, or for your team')
  })

  it('says a challenge is finished by its goals, and not by a review gone silent', () => {
    expect(items(everything).find((item) => item.action === 'challenges')?.hint).toBe('Fix a small design until every goal is met')

    // The page of the challenges promises the same: a challenge clears when its goals are met, though the review may
    // still have questions the challenge never took on. The sheet is drawn in a page, so its words are read from the source.
    const [menu] = Object.values(import.meta.glob<string>('./MoreMenu.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(menu).toContain('Fix a small system until every goal is met, then read why it matters.')
    expect(menu).not.toContain('nothing left to ask')
  })

  it('offers Save with the linked file when the diagram is linked, and Download otherwise', () => {
    const unlinked = items({ ...everything, file: null }).find((item) => item.action === 'download')
    expect(unlinked).toEqual({ label: 'Download', action: 'download', shortcut: 'Ctrl/Cmd+S', hint: 'The diagram as a file' })

    const linked = items({ ...everything, file: { name: 'orders.json', label: 'this computer' } }).find((item) => item.action === 'download')
    expect(linked).toEqual({ label: 'Save', action: 'download', shortcut: 'Ctrl/Cmd+S', hint: 'To "orders.json" on this computer' })
  })
})

describe('the count of the watched links with something unseen', () => {
  /** One row as the watching list says it: how far the link has come, and how far this person has seen. */
  const watched = (latestVersion: number, lastSeenVersion: number): Watching => ({
    id: 'abcdefghijklmnop',
    title: 'Orders platform',
    latestVersion,
    lastSeenVersion,
    summary: '',
    publishedAt: '',
  })

  it('counts only the links whose latest is past what this person has seen: none, some, and all', () => {
    expect(unseenCount([])).toBe(0)
    expect(unseenCount([watched(3, 3), watched(9, 9)])).toBe(0)
    expect(unseenCount([watched(3, 3), watched(9, 7), watched(4, 2)])).toBe(2)
    expect(unseenCount([watched(9, 7)])).toBe(1)
  })

  it('sits on the row that opens My links, and only where there is something to see', () => {
    const share = (view: MoreView) => items(view).find((item) => item.action === 'share')

    expect(share({ ...everything, unseen: 3 })?.count).toBe(3)
    expect(share({ ...everything, unseen: 0 })?.count).toBeUndefined()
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
      sharing: false,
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

  it('opens the sheet that checks the drawing against a policy', () => {
    carryOut(row('policy').action)

    expect(useUi.getState().checking).toBe(true)
    expect(useUi.getState().morePage).toBe(null)
  })

  it('opens the challenges', () => {
    carryOut(row('challenges').action)

    expect(useUi.getState().morePage).toBe('challenges')
  })

  it('opens the counts the review has made in this browser', () => {
    carryOut(row('review-stats').action)

    expect(useUi.getState().morePage).toBe('stats')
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

  it('saves back through the diagrams store when Save is chosen', () => {
    const save = vi.spyOn(useDiagrams.getState(), 'save').mockResolvedValue(true)

    carryOut(row('download').action)

    expect(save).toHaveBeenCalledOnce()
    expect(useUi.getState().morePage).toBeNull()
  })

  it('opens the export sheet over the diagram', () => {
    carryOut(row('export').action)

    expect(useUi.getState().exporting).toBe(true)
    expect(useUi.getState().morePage).toBeNull()
  })

  it('opens the share sheet over the diagram', () => {
    carryOut(row('share').action)

    expect(useUi.getState().sharing).toBe(true)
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

describe('comparing designs from the More sheet', () => {
  it('opens the comparison sheet, and closes the More sheet so both designs can be seen', () => {
    useUi.setState({ comparing: false, morePage: 'main' })

    carryOut('compare')

    expect(useUi.getState().comparing).toBe(true)
    expect(useUi.getState().morePage).toBe(null)
    useUi.setState({ comparing: false })
  })
})

describe('tidying from the More sheet', () => {
  it('opens the tidy sheet, and closes the More sheet so the drawing is in view', () => {
    useUi.setState({ tidying: false, morePage: 'main' })

    carryOut('tidy')

    expect(useUi.getState().tidying).toBe(true)
    expect(useUi.getState().morePage).toBe(null)
    useUi.setState({ tidying: false })
  })
})

describe('describing a system from the More sheet', () => {
  it('opens the describe sheet, and closes the More sheet', () => {
    useUi.setState({ describing: false, morePage: 'main' })

    carryOut('describe')

    expect(useUi.getState().describing).toBe(true)
    expect(useUi.getState().morePage).toBe(null)
    useUi.setState({ describing: false })
  })
})
