import { resumeDiagram } from '../state/overviewNavigation.ts'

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
  { id: 'journeys', label: 'Journeys' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'ownership', label: 'Ownership' },
  { id: 'review', label: 'Review' },
  { id: 'changes', label: 'Changes' },
] as const

export type TabId = (typeof TABS)[number]['id']

/** Left and right walk the tabs, the way a row of tabs is walked. */
export function walkTabs(event: React.KeyboardEvent, at: TabId, go: (tab: TabId) => void): void {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  const at_ = TABS.findIndex((one) => one.id === at)
  const next = event.key === 'ArrowRight' ? (at_ + 1) % TABS.length : (at_ + TABS.length - 1) % TABS.length
  go(TABS[next]!.id)
  document.getElementById(`overview-tab-${TABS[next]!.id}`)?.focus()
  event.preventDefault()
}
