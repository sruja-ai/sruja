import type { OverviewTab } from '../io/navLink.ts'
import { currentSystemId, rememberCurrentVisit, useDiagrams } from './diagrams.ts'
import { journeyOf, remember, screenOf } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

// Each visit is one history entry. Moving between tabs updates that entry, so Back
// returns to the tab that opened a drawing without replaying every tab click.

export function visitOverview(tab: OverviewTab = 'home', switching = false): void {
  const { id, trail } = useDiagrams.getState()
  const ui = useUi.getState()
  const systemId = currentSystemId() ?? undefined
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  if (!ui.overview && !switching) remember({ id, trail, systemId, pick, ...journeyOf(ui, useDiagram.getState().model), ...screenOf(ui) }, true)
  // The overview entry keeps the journey too: returning to it (and resuming from there) restores
  // the preview the diagram was left with, step and all.
  remember({ id, trail, systemId, pick, overview: tab, ...journeyOf(ui, useDiagram.getState().model), ...screenOf(ui) }, ui.overview && !switching)
  ui.setOverview(true, tab)
}

export async function visitSystem(systemId: string): Promise<void> {
  const switching = currentSystemId() !== systemId
  if (switching) {
    // The switch clears the screen state as it opens the other system, so the departing diagram's
    // entry keeps its selection, tab and journey step before anything changes.
    rememberCurrentVisit()
    await useDiagrams.getState().openSystem(systemId, { history: 'none' })
  }
  if (currentSystemId() === systemId) visitOverview('home', switching)
}

export function resumeDiagram(): void {
  const ui = useUi.getState()
  if (!ui.overview) return
  const { id, trail } = useDiagrams.getState()
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  remember({ id, trail, systemId: currentSystemId() ?? undefined, pick, ...journeyOf(ui, useDiagram.getState().model), ...screenOf(ui) })
  ui.setOverview(false)
}
