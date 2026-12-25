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
