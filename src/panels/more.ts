import type { Watching } from '../io/share.ts'
import type { Translate } from '../i18n/catalog.ts'
import { switchLocale } from '../i18n/boot.ts'
import { LOCALES, type Locale } from '../i18n/locales.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { Theme, UiState } from '../state/ui.ts'
import { useUi } from '../state/ui.ts'
import { viewOnlyChrome } from '../state/editingLock.ts'

/*
 * What the More sheet offers, worked out from what is on screen. It is plain data, like the menu of a right click on
 * the canvas (canvas/contextMenuItems.ts): the sheet only has to draw it, and `carryOut` does what a row says.
 */

export type MoreAction =
  | 'search'
  | 'compare'
  | 'timeline'
  | 'discussion'
  | 'version-review'
  | 'compare-deployed'
  | 'dossier'
  | 'backstage'
  | 'tidy'
  | 'describe'
  | 'custom-blocks'
  | 'policy'
  | 'file-links'
  | 'download'
  | 'save-drive'
  | 'export'
  | 'illustrate'
  | 'help'
  | 'share'
  | 'publish'
  | 'edit-mode'
  | 'account'
  | 'toggle-bands'
  | 'toggle-blocks-panel'
  | 'toggle-review-panel'
  | 'toggle-mini-map'
  | `theme:${Theme}`
  | `language:${Locale}`

export type MoreItem = {
  label: string
  action: MoreAction
  /** The keys that do the same thing. */
  shortcut?: string
  /** A few words more, under the label. */
  hint?: string
  /** For one of several choices, such as the themes: whether this one is in use. */
  chosen?: boolean
  /** How many watched links have something unseen, said in a pill beside the label where there is any. */
  count?: number
}

/** A group of rows. One with a title stands apart from the actions above it. */
export type MoreSection = {
  /** The identity React tells the sheet's sections apart by: unique across them, since more than one can go untitled. */
  key: string
  title?: string
  items: readonly MoreItem[]
  /** The rows are one choice among several, to be marked, and not things done one at a time. */
  choices?: boolean
  /** The heading folds its rows, so the menu stays short until they are wanted. */
  fold?: boolean
}

/** What the rows depend on, so they can be worked out without drawing anything. */
export type MoreView = {
  hasFileLinks?: boolean
  /** Whether the diagram has layers, whose bands can be hidden. */
  hasLayers: boolean
  layersShown: boolean
  paletteOpen: boolean
  panelOpen: boolean
  theme: Theme
  miniMapShown: boolean
  /** The file the open diagram is linked to, if any, with its provider's label. */
  file: { name: string; label: string } | null
  /** Whether Google Drive (or another place to keep files) is set up on this page. */
  hasDriveProvider?: boolean
  /** The window is phone-sized, where the bar leaves out what it cannot name and this sheet holds it. */
  phone?: boolean
  /** The diagram is only being looked at, so the phone's switch offers editing. */
  viewOnly: boolean
  /** The overview is on show: the bar hides the drawing's controls there, and so does this sheet. */
  overviewOpen?: boolean
  /** The page has a service to share through, whose button the bar carries on a wide window. */
  sharing?: boolean
  /** The open diagram's team link is this person's own, so the phone's row offers Publish rather than Share. */
  publishOffer?: boolean
  /** The open diagram came from a team link, whose readers can discuss it. */
  discussion?: boolean
  /** The open diagram came from a team link, whose versions can be reviewed. */
  versionReview?: boolean
  /** What the account row says, where the bar has no room for the account button. */
  account?: { label: string; hint?: string }
  /** The active interface language. */
  locale?: Locale
}

/** Language names stay in their own language, so anyone can find theirs. */
const LOCALE_NAMES: Record<Locale, string> = { en: 'English', es: 'Español' }

export const CMD = 'Ctrl/Cmd'

/** How many of the watched links have something not seen yet: the count that sits on the row that opens My links. */
export function unseenCount(watching: Watching[]): number {
  return watching.filter((one) => one.latestVersion > one.lastSeenVersion).length
}

/** How the app looks. It follows the computer until something else is chosen. */
const THEMES: readonly { value: Theme; label: string; hint?: string }[] = [
  { value: 'system', label: 'Match the computer', hint: 'Light or dark, as the computer is set.' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'projector', label: 'Projector', hint: 'Strong contrast, for a bright room.' },
]

const advancedTools: readonly MoreItem[] = [
  { label: 'Compare with what is deployed…', action: 'compare-deployed', hint: 'Check docker-compose, Kubernetes or Terraform against this diagram' },
  { label: 'System dossier', action: 'dossier', hint: 'Owners, runbooks, docs and open questions, diagram by diagram' },
  { label: 'Import from Backstage…', action: 'backstage', hint: 'Owners and links from a catalog-info.yaml' },
  { label: 'Check against a policy', action: 'policy', hint: 'Questions from a policy, and what it does not reach' },
  { label: 'Custom blocks', action: 'custom-blocks', hint: 'Block types this drawing defines' },
]

const comparisonTools: readonly MoreItem[] = [
  { label: 'Compare designs', action: 'compare' },
  { label: 'Version history', action: 'timeline' },
]

const describeTool: MoreItem = { label: 'Describe a system', action: 'describe', hint: 'From an outline or Mermaid flowchart' }

const tidyTool: MoreItem = { label: 'Tidy diagram', action: 'tidy' }

const illustrateTool: MoreItem = { label: 'Illustrate', action: 'illustrate', hint: 'Isometric diagrams and animated SVGs' }
const exportTool: MoreItem = { label: 'Export', action: 'export', hint: 'A picture, or Mermaid text' }

/** Only commands that open a sheet. Searching never runs a change or downloads a file. */
export function findTools(query: string, overview: boolean): readonly MoreItem[] {
  const tools = [exportTool, ...comparisonTools, illustrateTool, describeTool, ...(overview ? [] : [tidyTool]), ...advancedTools]
  const words = query.trim().toLowerCase()
  if (!words) return tools.slice(0, 3)
  const terms = words.replace(/^>/, '').trim().split(/\s+/)
  return tools.filter(tool => {
    const text = [tool.label, tool.hint].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
}

export function moreItems(view: MoreView, t: Translate): MoreSection[] {
  // A diagram without layers has no bands to hide.
  const showing: MoreItem[] = []
  if (view.hasLayers) showing.push({ label: view.layersShown ? 'Hide the layer bands' : 'Show the layer bands', action: 'toggle-bands' })
  showing.push({ label: view.paletteOpen ? 'Hide diagrams' : 'Show diagrams', action: 'toggle-blocks-panel' })
  showing.push({ label: view.panelOpen ? 'Hide the review panel' : 'Show the review panel', action: 'toggle-review-panel' })
  showing.push({ label: view.miniMapShown ? 'Hide the mini-map' : 'Show the mini-map', action: 'toggle-mini-map' })

  const saveItem: MoreItem = view.file
    ? { label: 'Save', action: 'download', shortcut: `${CMD}+S`, hint: `To "${view.file.name}" on ${view.file.label}` }
    : { label: 'Download', action: 'download', shortcut: `${CMD}+S`, hint: 'The diagram as a file' }

  const offTheBar: MoreItem[] = [
    ...(view.phone ? [{ label: 'Find a block or tool', action: 'search' as const }] : []),
    ...(view.phone && view.sharing ? [view.publishOffer
      ? { label: 'Publish', action: 'publish' as const }
      : { label: 'Share', action: 'share' as const }] : []),
    ...(view.phone && !view.overviewOpen ? [{ label: viewOnlyChrome(view) ? 'Edit diagram' : 'View only', action: 'edit-mode' as const }] : []),
    ...(view.account ? [{ ...view.account, action: 'account' as const }] : []),
  ]

  // Keep advanced tools and themes folded until requested. Starting and opening are the Library's,
  // documentation is in Help, Share is the top bar's on a wide window — the phone's row above
  // offers it on both Diagram and Overview — and what selects everything on the canvas is the canvas menu's
  // and Ctrl/Cmd+A's: none of them are said twice here.
  return [
    // On a phone the bar has no room to name Share, and Publish has no other opener, so Share/Publish stays
    // in this sheet on both Diagram and Overview. The switch between looking and drawing belongs only to the drawing.
    ...(offTheBar.length > 0 ? [{ key: 'phone', items: offTheBar }] : []),
    {
      key: 'file',
      title: 'File',
      items: [
        saveItem,
        ...(view.hasFileLinks ? [{ label: 'Choose links for a copy…', action: 'file-links' as const }] : []),
        // Where a place to keep files is set up: the sheet asks which folder, and links the diagram to what it made.
        ...(view.hasDriveProvider ? [{ label: 'Save to Google Drive…', action: 'save-drive' as const }] : []),
        illustrateTool,
        exportTool,
      ],
    },
    {
      key: 'tools',
      title: 'Tools',
      items: [
        describeTool,
        // Tidying lays out the drawing, which is not on show under the overview.
        ...(view.overviewOpen ? [] : [tidyTool]),
        ...comparisonTools,
        ...(view.discussion ? [{ label: 'Team discussion', action: 'discussion' as const, hint: 'What the readers of its team link ask and answer' }] : []),
        ...(view.versionReview ? [{ label: 'Version review', action: 'version-review' as const, hint: 'Which version of its team link is approved, and by whom' }] : []),
      ],
    },
    {
      key: 'advanced',
      title: 'Advanced tools',
      fold: true,
      items: [
        ...advancedTools,
      ],
    },
    {
      key: 'help',
      items: [
        { label: 'Help and shortcuts', action: 'help', shortcut: '?' },
      ],
    },
    {
      key: 'theme',
      title: 'Theme',
      // One row that opens its four choices where it stands, so the menu is short.
      fold: true,
      choices: true,
      items: THEMES.map((theme) => ({ label: theme.label, action: `theme:${theme.value}`, hint: theme.hint, chosen: theme.value === view.theme })),
    },
    {
      key: 'language',
      title: t('language.title'),
      // Folded like the view, so the sheet stays short: two languages are a setting, not a doorway.
      fold: true,
      choices: true,
      items: LOCALES.map((code) => ({ label: LOCALE_NAMES[code], action: `language:${code}`, chosen: (view.locale ?? 'en') === code })),
    },
    // The bands, the panels and the small map are the drawing's, which is not on show under the overview: the section goes
    // with them there, rather than standing empty.
    ...(view.overviewOpen ? [] : [{ key: 'showing', items: showing }]),
  ]
}

/** The rows that open a sheet over the diagram. */
const SHEETS: Partial<Record<MoreAction, (ui: UiState) => void>> = {
  // Asks which folder, then links what it made to this diagram.
  'save-drive': (ui) => ui.setDriveSaving(true),
  search: (ui) => ui.setSearchOpen(true),
  illustrate: (ui) => ui.setExporting(true, {}),
  export: (ui) => ui.setExporting(true),
  share: (ui) => ui.setSharing(true),
  publish: (ui) => ui.setPublishing(true),
  discussion: (ui) => ui.setDiscussion(true),
  'version-review': (ui) => ui.setVersionReview(true),
  describe: (ui) => ui.setDescribing(true),
  tidy: (ui) => ui.setTidying(true),
  compare: (ui) => ui.setComparing(true, 'diagrams'),
  timeline: (ui) => ui.setTimeline(true),
  'compare-deployed': (ui) => ui.setComparing(true, 'deployed'),
  dossier: (ui) => ui.setDossier(true),
  backstage: (ui) => ui.setBackstage(true),
  policy: (ui) => ui.setChecking(true),
  'custom-blocks': (ui) => ui.setCustomBlocks(true),
}

/**
 * Does what a row says. A row that does one thing closes the sheet, so the diagram is in view to see what was done.
 * The themes and the show-and-hide rows leave it open: each is there to be tried, and then another.
 */
export function carryOut(action: MoreAction): void {
  const ui = useUi.getState()
  if (action === 'file-links') {
    ui.setMorePage('file-links')
    return
  }
  if (action === 'account') {
    ui.setMorePage(action)
    return
  }
  const openSheet = SHEETS[action]
  if (openSheet) {
    // The row is gone once its sheet is open. The sheet gives the focus back to what had it, so More has to have it first.
    if (typeof document !== 'undefined') document.querySelector<HTMLButtonElement>('button[aria-label="More"]')?.focus()
    openSheet(ui)
    ui.setMorePage(null)
    return
  }
  if (action === 'help') {
    ui.setMorePage('shortcuts')
    return
  }
  if (action.startsWith('theme:')) {
    ui.setTheme(action.slice('theme:'.length) as Theme)
    return
  }
  if (action.startsWith('language:')) {
    void switchLocale(action.slice('language:'.length) as Locale)
    return
  }
  if (action === 'edit-mode') {
    ui.toggleViewOnly()
    ui.setMorePage(null)
    return
  }
  if (action === 'toggle-bands') {
    ui.setLayersShown(!ui.layersShown)
    return
  }
  if (action === 'toggle-blocks-panel') {
    ui.togglePalette()
    return
  }
  if (action === 'toggle-review-panel') {
    ui.togglePanel()
    return
  }
  if (action === 'toggle-mini-map') {
    ui.setMiniMapShown(!ui.miniMapShown)
    return
  }

  ui.setMorePage(null)
  if (action === 'download') void useDiagrams.getState().save()
}
