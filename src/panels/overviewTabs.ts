import { visitLens } from '../state/lensNavigation.ts'
import { resumeDiagram, visitOverview } from '../state/overviewNavigation.ts'

/** Scrolls the row sideways until the selected tab is whole. The page itself never moves, as scrollIntoView could make it. */
export function revealSelectedTab(row: HTMLElement): void {
  const shown = row.getBoundingClientRect()
  const { left, right } = row.querySelector('[aria-selected="true"]')?.getBoundingClientRect() ?? shown
  row.scrollLeft += Math.min(0, left - shown.left) + Math.max(0, right - shown.right)
}

/** Lands the reader back on the drawing, where the switch that opened the page waits for the focus. */
export function backToDiagram(): void {
  resumeDiagram()
  requestAnimationFrame(() => document.getElementById('topbar-overview')?.focus())
}
export const TABS = [
  { id: 'home', label: 'Overview' },
  { id: 'review', label: 'Review' },
  { id: 'changes', label: 'Changes' },
  { id: 'journeys', label: 'Journeys' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'ownership', label: 'Ownership' },
] as const

export type TabId = (typeof TABS)[number]['id']

/** Shortcuts replace their own panel. Keep keyboard focus on the destination tab. */
export function openOverviewTab(tab: TabId): void {
  if (tab === 'changes' || tab === 'review') visitLens(tab === 'changes' ? 'changes' : 'questions')
  else visitOverview(tab)
  globalThis.document?.getElementById(`overview-tab-${tab}`)?.focus()
}

export function walkTabs(event: React.KeyboardEvent, at: TabId): void {
  const index = TABS.findIndex(one => one.id === at)
  let next: number
  switch (event.key) {
    case 'Home': next = 0; break
    case 'End': next = TABS.length - 1; break
    case 'ArrowLeft': next = (index + TABS.length - 1) % TABS.length; break
    case 'ArrowRight': next = (index + 1) % TABS.length; break
    default: return
  }
  event.preventDefault()
  const tab = TABS[next]!.id
  // Traversing the row with arrow keys should not add a history entry per key.
  visitOverview(tab)
  document.getElementById(`overview-tab-${tab}`)?.focus()
}
