import type { Watching } from '../io/share.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import type { Theme } from '../state/ui.ts'
import { useUi } from '../state/ui.ts'

/*
 * What the More sheet offers, worked out from what is on screen. It is plain data, like the menu of a right click on
 * the canvas (canvas/contextMenuItems.ts): the sheet only has to draw it, and `carryOut` does what a row says.
 */

export type MoreAction =
  | 'examples'
  | 'challenges'
  | 'compare'
  | 'compare-deployed'
  | 'tidy'
  | 'describe'
  | 'custom-blocks'
  | 'policy'
  | 'download'
  | 'export'
  | 'share'
  | 'select-all'
  | 'help'
  | 'review-stats'
  | 'toggle-bands'
  | 'toggle-blocks-panel'
  | 'toggle-review-panel'
  | 'toggle-mini-map'
  | `theme:${Theme}`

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
  title?: string
  items: readonly MoreItem[]
  /** The rows are one choice among several, to be marked, and not things done one at a time. */
  choices?: boolean
  /** The rows not everyone needs: the sheet starts with them put away, under their heading. */
  advanced?: boolean
}

/** What the rows depend on, so they can be worked out without drawing anything. */
export type MoreView = {
  /** Whether the diagram has layers, whose bands can be hidden. */
  hasLayers: boolean
  layersShown: boolean
  paletteOpen: boolean
  panelOpen: boolean
  theme: Theme
  miniMapShown: boolean
  /** Whether this page has a share service to make a link through. */
  canShare: boolean
  /** The file the open diagram is linked to, if any, with its provider's label. */
  file: { name: string; label: string } | null
  /** How many watched links have something not seen yet: what the row that opens My links says. */
  unseen: number
}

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

export function moreItems(view: MoreView): MoreSection[] {
  // A diagram without layers has no bands to hide.
  const showing: MoreItem[] = []
  if (view.hasLayers) showing.push({ label: view.layersShown ? 'Hide the layer bands' : 'Show the layer bands', action: 'toggle-bands' })
  showing.push({ label: view.paletteOpen ? 'Hide the blocks panel' : 'Show the blocks panel', action: 'toggle-blocks-panel' })
  showing.push({ label: view.panelOpen ? 'Hide the review panel' : 'Show the review panel', action: 'toggle-review-panel' })
  showing.push({ label: view.miniMapShown ? 'Hide the mini-map' : 'Show the mini-map', action: 'toggle-mini-map' })

  const saveItem: MoreItem = view.file
    ? { label: 'Save', action: 'download', shortcut: `${CMD}+S`, hint: `To "${view.file.name}" on ${view.file.label}` }
    : { label: 'Download', action: 'download', shortcut: `${CMD}+S`, hint: 'The diagram as a file' }

  return [
    {
      items: [
        { label: 'Examples', action: 'examples' },
        { label: 'Describe a system', action: 'describe', hint: 'A starter drawing from an outline or a Mermaid flowchart' },
        saveItem,
        { label: 'Export', action: 'export', hint: 'A picture, or Mermaid text' },
        // Only where a link can be made: a page without a share service has nothing to offer. Where watched links
        // have something unseen, the row says how many, so My links is opened for a reason.
        ...(view.canShare ? [{ label: 'Share', action: 'share' as const, hint: 'A link for anyone, or for your team', ...(view.unseen > 0 ? { count: view.unseen } : {}) }] : []),
        { label: 'Tidy diagram', action: 'tidy', hint: 'Lay it out left to right, along its connections' },
        { label: 'Select everything', action: 'select-all', shortcut: `${CMD}+A` },
        { label: 'Keyboard shortcuts', action: 'help', shortcut: '?' },
      ],
    },
    {
      // The four that a first visit has no call for: still offered, but not in the way.
      title: 'Advanced',
      advanced: true,
      items: [
        { label: 'Compare designs', action: 'compare', hint: 'What a change settles, keeps and adds' },
        { label: 'Compare with what is deployed…', action: 'compare-deployed', hint: 'Check docker-compose, Kubernetes or Terraform against this diagram' },
        { label: 'Custom blocks', action: 'custom-blocks', hint: 'Block types this drawing defines' },
        { label: 'Check against a policy', action: 'policy', hint: 'Questions from a policy, and what it does not reach' },
        { label: 'Challenges', action: 'challenges', hint: 'Fix a small design until every goal is met' },
        { label: 'Review stats', action: 'review-stats', hint: 'What the review asked here, counted — and sent nowhere' },
      ],
    },
    {
      title: 'Theme',
      choices: true,
      items: THEMES.map((theme) => ({ label: theme.label, action: `theme:${theme.value}`, hint: theme.hint, chosen: theme.value === view.theme })),
    },
    { title: 'Show and hide', items: showing },
  ]
}

/**
 * What the list of diagrams says about where they are kept. A link is named only where one can be made: on a page with
 * no share service, naming one would lead to nothing.
 */
export function whereKept(canShare: boolean): string {
  return canShare ? 'Kept in this browser only. Save one as a file, or share a link, to keep it somewhere else.' : 'Kept in this browser only. Save one as a file to keep it somewhere else.'
}

/**
 * Does what a row says. A row that does one thing closes the sheet, so the diagram is in view to see what was done.
 * The themes and the show-and-hide rows leave it open: each is there to be tried, and then another.
 */
export function carryOut(action: MoreAction): void {
  const ui = useUi.getState()
  if (action === 'examples') {
    ui.setMorePage('examples')
    return
  }
  if (action === 'challenges') {
    ui.setMorePage('challenges')
    return
  }
  if (action === 'review-stats') {
    ui.setMorePage('stats')
    return
  }
  if (action === 'compare') {
    ui.setComparing(true, 'diagrams')
    ui.setMorePage(null)
    return
  }
  if (action === 'compare-deployed') {
    ui.setComparing(true, 'deployed')
    ui.setMorePage(null)
    return
  }
  if (action === 'tidy') {
    ui.setTidying(true)
    ui.setMorePage(null)
    return
  }
  if (action === 'describe') {
    ui.setDescribing(true)
    ui.setMorePage(null)
    return
  }
  if (action === 'custom-blocks') {
    ui.setCustomBlocks(true)
    ui.setMorePage(null)
    return
  }
  if (action === 'policy') {
    ui.setChecking(true)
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
  // Everything on the canvas, chosen at once: a way to it for someone without the keyboard. The tab stays as it is.
  else if (action === 'select-all') {
    const { nodes, edges } = useDiagram.getState().model
    ui.select({ nodes: nodes.map((node) => node.id), edges: edges.map((edge) => edge.id) }, { keepTab: true })
  } else if (action === 'export') ui.setExporting(true)
  // The sheet says itself whether a link can be made, and what became of making one.
  else ui.setSharing(true)
}
