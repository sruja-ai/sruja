import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Watching } from '../io/share.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { installCatalog, resetCatalogs, translatorFor } from '../i18n/catalog.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { enMessages } from '../i18n/messages.en.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { carryOut, moreItems as moreItemsWith, unseenCount } from './more.ts'
import type { MoreAction, MoreView } from './more.ts'

const en = translatorFor('en')
const moreItems = (view: MoreView) => moreItemsWith(view, en)
const labels = (sections: ReturnType<typeof moreItems>) => sections.flatMap((section) => section.items.map((item) => item.label))
/** A diagram with layers, with everything that can be shown on show, on a page that can share, with nothing unseen. */
const everything: MoreView = { hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: true, file: null, hasDriveProvider: true, viewOnly: false }
const items = (view: MoreView) => moreItems(view).flatMap((section) => section.items)

describe('what the More sheet offers', () => {
  it('holds everything that was taken off the top bar', () => {
    expect(labels(moreItems(everything))).toEqual([
      'Download',
      'Save to Google Drive…',
      'Illustrate',
      'Export',
      'Describe a system',
      'Tidy diagram',
      'Compare designs',
      'Version history',
      'Compare with what is deployed…',
      'System dossier',
      'Import from Backstage…',
      'Check against a policy',
      'Custom blocks',
      'Challenges',
      'Walkthrough',
      'Help and shortcuts',
      'Match the computer',
      'Light',
      'Dark',
      'Projector',
      'English',
      'Español',
      'Hide the layer bands',
      'Hide diagrams',
      'Hide the review panel',
      'Hide the mini-map',
    ])
  })

  it('folds advanced tools and themes independently', () => {
    const sections = moreItems(everything)

    expect(sections.map((section) => section.title)).toEqual(['File', 'Tools', 'Advanced tools', 'Learn', 'Theme', 'Language', undefined])
    expect(labels([sections[0]!])).toEqual(['Download', 'Save to Google Drive…', 'Illustrate', 'Export'])
    expect(labels([sections[1]!])).toEqual(['Describe a system', 'Tidy diagram', 'Compare designs', 'Version history'])
    expect(labels([sections[2]!])).toEqual(['Compare with what is deployed…', 'System dossier', 'Import from Backstage…', 'Check against a policy', 'Custom blocks'])
    expect(labels([sections[3]!])).toEqual(['Challenges', 'Walkthrough', 'Help and shortcuts'])
    expect(labels([sections[5]!])).toEqual(['English', 'Español'])
    expect(sections.filter((section) => section.fold).map((section) => section.key)).toEqual(['advanced', 'theme', 'language'])
    expect(sections[6]!.title).toBeUndefined()
  })

  it('has an account row last among what the bar has no room for, and opens it as a page', () => {
    const account = { label: 'Sign in' }
    expect(moreItems({ ...everything, account })[0]!.items).toEqual([{ label: 'Sign in', action: 'account' }])
    expect(labels(moreItems({ ...everything, phone: true }))).not.toContain('Sign in')
    expect(moreItems({ ...everything, phone: true, account })[0]!.items.at(-1)).toEqual({ label: 'Sign in', action: 'account' })
    carryOut('account')
    expect(useUi.getState().morePage).toBe('account')
  })

  it('leaves nothing out: every action of the sheet is still on it', () => {
    const actions = moreItems(everything).flatMap((section) => section.items.map((item) => item.action))

    for (const action of ['describe', 'download', 'save-drive', 'export', 'tidy', 'help', 'compare', 'custom-blocks', 'policy', 'challenges', 'theme:light', 'toggle-mini-map'] as const) {
      expect(actions).toContain(action)
    }
  })

  it('names a row that shows or hides by what it will do now', () => {
    const hidden: MoreView = { ...everything, layersShown: false, paletteOpen: false, panelOpen: false, miniMapShown: false }

    expect(labels(moreItems(hidden)).slice(-4)).toEqual(['Show the layer bands', 'Show diagrams', 'Show the review panel', 'Show the mini-map'])
    expect(labels(moreItems({ ...hidden, layersShown: true, paletteOpen: true })).slice(-4)).toEqual(['Hide the layer bands', 'Hide diagrams', 'Show the review panel', 'Show the mini-map'])
  })

  it('offers the layer bands only when the diagram has layers', () => {
    expect(labels(moreItems({ ...everything, hasLayers: false }))).not.toContain('Hide the layer bands')
  })

  it('omits the drawing\u2019s own actions while the overview is on show, and keeps them on the drawing', () => {
    // The overview is not the drawing: there is nothing to tidy there, and no bands, blocks panel, review panel or small
    // map to show or hide. The bar hides the drawing's controls there, and so does the sheet.
    const own = ['Tidy diagram', 'Hide the layer bands', 'Hide diagrams', 'Hide the review panel', 'Hide the mini-map']
    const overview = labels(moreItems({ ...everything, overviewOpen: true }))
    for (const label of own) expect(overview).not.toContain(label)
    // Everything else stands: the file, the other tools, the learning and the themes.
    expect(overview).toEqual(labels(moreItems(everything)).filter((label) => !own.includes(label)))
    // The untitled section of show-and-hide rows goes with them, and is not left empty.
    expect(moreItems({ ...everything, overviewOpen: true }).some((section) => section.key === 'showing')).toBe(false)
    // On the drawing the same sheet still lists them.
    expect(labels(moreItems(everything))).toEqual(expect.arrayContaining(own))
  })

  it('offers to show the small map, which is off until asked for', () => {
    expect(labels(moreItems({ ...everything, miniMapShown: false }))).toContain('Show the mini-map')
    expect(labels(moreItems(everything))).not.toContain('Show the mini-map')
  })

  it('says which theme is in use, and gives the keys where there are any', () => {
    expect(items(everything).filter((item) => item.chosen).map((item) => item.label)).toEqual(['Match the computer', 'English'])
    expect(items({ ...everything, theme: 'projector' }).filter((item) => item.chosen).map((item) => item.label)).toEqual(['Projector', 'English'])
    expect(items(everything).filter((item) => item.shortcut !== undefined).map((item) => item.label)).toEqual(['Download', 'Help and shortcuts'])
  })

  it('offers the pilot languages as autonyms, marks the active one, and translates only the section title', () => {
    installCatalog('es', esMessages)
    try {
      expect(labels([moreItemsWith({ ...everything, locale: 'es' }, translatorFor('es'))[5]!])).toEqual(['English', 'Español'])
      expect(moreItemsWith({ ...everything, locale: 'es' }, translatorFor('es'))[5]!.title).toBe('Idioma')
    } finally {
      resetCatalogs()
      installCatalog('en', enMessages)
    }
    expect(items({ ...everything, locale: 'es' }).filter((item) => item.chosen).map((item) => item.label)).toEqual(['Match the computer', 'Español'])
  })

  it('changes the language from the row, loads its catalog first, and says so in the language it changed to', async () => {
    useLocale.setState({ locale: 'en' })
    useUi.setState({ toasts: [] })
    carryOut('language:es')

    await vi.waitFor(() => expect(useLocale.getState().locale).toBe('es'))
    expect(useUi.getState().toasts.at(-1)).toMatchObject({ tone: 'info', message: 'Idioma cambiado' })
    // The row of the language now on show is the one marked.
    expect(items({ ...everything, locale: 'es' }).filter((item) => item.chosen).map((item) => item.label)).toEqual(['Match the computer', 'Español'])
  })

  it('says a challenge is finished by its goals, and not by a review gone silent', () => {
    expect(items(everything).find((item) => item.action === 'challenges')?.hint).toBe('Fix a small design until every goal is met')

    // The page of the challenges promises the same: a challenge clears when its goals are met, though the review may
    // still have questions the challenge never took on. The sheet is drawn in a page, so its words are read from the source.
    const [menu] = Object.values(import.meta.glob<string>('./MoreMenu.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(menu).toContain('Fix a small system until every goal is met, then read why it matters.')
    expect(menu).not.toContain('nothing left to ask')
  })

  it('offers the looking-or-drawing switch on a phone, where the bar has no room to name it', () => {
    expect(labels(moreItems({ ...everything, phone: true, viewOnly: true }))).toContain('Edit diagram')
    expect(labels(moreItems({ ...everything, phone: true, viewOnly: false }))).toContain('View only')
    // On a wide window the bar has the switch itself, so the sheet does not say it twice.
    expect(labels(moreItems(everything))).not.toContain('Edit diagram')
    expect(labels(moreItems(everything))).not.toContain('View only')
    // The overview is not the drawing: the bar hides the drawing's controls there, and so does the sheet.
    expect(labels(moreItems({ ...everything, phone: true, viewOnly: true, overviewOpen: true }))).not.toContain('Edit diagram')
  })

  it('offers Share on a phone, where the bar cannot name it, and Publish to the owner of the team link', () => {
    expect(items({ ...everything, phone: true, viewOnly: true, sharing: true })).toContainEqual(expect.objectContaining({ label: 'Share', action: 'share' }))
    expect(items({ ...everything, phone: true, viewOnly: false, sharing: true, publishOffer: true })).toContainEqual(expect.objectContaining({ label: 'Publish', action: 'publish' }))
    // The offer decides the row: Publish stands alone, so the sheet does not offer Share beside it.
    expect(items({ ...everything, phone: true, viewOnly: false, sharing: true, publishOffer: true })).not.toContainEqual(expect.objectContaining({ action: 'share' }))
    // Where the page has no service to share through, or the bar has the button itself, the sheet does not say it twice.
    expect(items({ ...everything, phone: true, viewOnly: true })).not.toContainEqual(expect.objectContaining({ action: 'share' }))
    expect(items({ ...everything, phone: true, viewOnly: true })).not.toContainEqual(expect.objectContaining({ action: 'publish' }))
    expect(items({ ...everything, sharing: true })).not.toContainEqual(expect.objectContaining({ action: 'share' }))
    // On a phone, Share/Publish remains reachable on Overview too (the phone lands on Overview and the header omits Share).
    expect(items({ ...everything, phone: true, viewOnly: true, overviewOpen: true, sharing: true })).toContainEqual(expect.objectContaining({ label: 'Share', action: 'share' }))
    expect(items({ ...everything, phone: true, viewOnly: true, overviewOpen: true, sharing: true, publishOffer: true })).toContainEqual(expect.objectContaining({ label: 'Publish', action: 'publish' }))
    expect(items({ ...everything, phone: true, viewOnly: true, overviewOpen: true, sharing: true, publishOffer: true })).not.toContainEqual(expect.objectContaining({ action: 'share' }))
    expect(items({ ...everything, phone: true, viewOnly: true, overviewOpen: true, sharing: true })).not.toContainEqual(expect.objectContaining({ action: 'edit-mode' }))
    expect(items({ ...everything, phone: true, viewOnly: true, overviewOpen: true, sharing: false })).not.toContainEqual(expect.objectContaining({ action: 'share' }))
  })

  it('keys each section of the sheet on its own, untitled ones included', () => {
    const views: MoreView[] = [
      everything,
      { ...everything, phone: true, viewOnly: true },
      { ...everything, phone: true, viewOnly: true, sharing: true, publishOffer: true },
    ]
    for (const view of views) {
      const keys = moreItems(view).map((section) => section.key)
      // More than one section can go untitled, so the title alone cannot be the key React tells sections apart by.
      expect(keys.every((key) => key !== undefined)).toBe(true)
      expect(new Set(keys).size).toBe(keys.length)
    }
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

  it('does not sit on a row of the More sheet on a wide window: Share is the top bar\u2019s there, and the count is the name button\u2019s', () => {
    expect(items(everything).find((item) => (item.action as string) === 'share')).toBeUndefined()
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

  it('opens the sheet that saves the diagram to Google Drive', () => {
    carryOut(row('save-drive').action)

    expect(useUi.getState().driveSaving).toBe(true)
    expect(useUi.getState().morePage).toBe(null)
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

  it('opens the shortcuts, as the ? key does', () => {
    carryOut(row('help').action)

    expect(useUi.getState().morePage).toBe('shortcuts')
  })

  it('brings the walkthrough back, and closes the sheet so the offer and the diagram are in view', () => {
    useUi.setState({ tips: false, morePage: 'main' })
    useWalkthrough.getState().end()

    carryOut(row('walkthrough').action)

    expect(useUi.getState()).toMatchObject({ tips: true, morePage: null })
    // Asked for by name, so the bar offers over any diagram, not only over the sample.
    expect(useWalkthrough.getState().askedFor).toBe(true)
  })

  it('downloads the open diagram as a file, and closes the sheet', () => {
    // Handing a file over needs a browser, so the row is held to calling the one action that does it.
    const saveAs = vi.spyOn(useDiagrams.getState(), 'saveAs').mockReturnValue(true)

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

  it('opens Illustrate independently of the ordinary export controls', () => {
    carryOut('illustrate')
    expect(useUi.getState().illustration).toEqual({})
    useUi.getState().setExporting(false)
    carryOut('export')
    expect(useUi.getState().illustration).toBeUndefined()
  })

  it('opens the export sheet over the diagram', () => {
    carryOut(row('export').action)

    expect(useUi.getState().exporting).toBe(true)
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

  it('switches between looking and drawing, and closes the sheet', () => {
    useUi.setState({ viewOnly: true, morePage: 'main' })

    carryOut('edit-mode')

    expect(useUi.getState().viewOnly).toBe(false)
    expect(useUi.getState().morePage).toBe(null)
  })

  it('opens the Share or the Publish sheet, and closes the More sheet so the diagram is in view', () => {
    useUi.setState({ sharing: false, publishing: false, morePage: 'main' })

    carryOut('share')

    expect(useUi.getState()).toMatchObject({ sharing: true, publishing: false, morePage: null })
    useUi.setState({ sharing: false, morePage: 'main' })

    carryOut('publish')

    expect(useUi.getState()).toMatchObject({ publishing: true, sharing: false, morePage: null })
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

describe('a row that opens a sheet', () => {
  it.each(['save-drive', 'export', 'share', 'publish', 'discussion', 'version-review', 'describe', 'tidy', 'compare', 'timeline', 'compare-deployed', 'dossier', 'backstage', 'policy', 'custom-blocks'] as const)('gives More the focus before %s opens, so the sheet gives it back there', (action) => {
    useUi.setState({ morePage: 'main' })
    const before = useUi.getState()
    const focus = vi.fn(() => expect(useUi.getState()).toBe(before))
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === 'button[aria-label="More"]' ? { focus } : null) })

    carryOut(action)

    vi.unstubAllGlobals()
    expect(focus).toHaveBeenCalledOnce()
    expect(useUi.getState().morePage).toBeNull()
    useUi.setState(before, true)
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

it('offers a file with chosen links only when the drawing contains outside records', () => {
  const label = 'Choose links for a copy…'
  expect(labels(moreItems(everything))).not.toContain(label)
  expect(labels(moreItems({ ...everything, hasFileLinks: true }))).toContain(label)
  carryOut('file-links')
  expect(useUi.getState().morePage).toBe('file-links')
})
