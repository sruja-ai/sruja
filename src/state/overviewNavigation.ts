import type { OverviewTab } from '../io/navLink.ts'
import { currentSystemId, useDiagrams } from './diagrams.ts'
import { remember } from './navHistory.ts'
import { useUi } from './ui.ts'

// Each visit is one history entry. Moving between tabs updates that entry, so Back
// returns to the tab that opened a drawing without replaying every tab click.
export function visitOverview(tab: OverviewTab = 'home', switching = false): void {
  const { id, trail } = useDiagrams.getState()
  const ui = useUi.getState()
  const systemId = currentSystemId() ?? undefined
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  if (!ui.overview && !switching) {
    const journey = ui.tab === 'flows' ? ui.flowId ?? undefined : undefined
    remember({ id, trail, systemId, pick, journey }, true)
  }
  remember({ id, trail, systemId, pick, overview: tab }, ui.overview && !switching)
  ui.setOverview(true, tab)
}

export async function visitSystem(systemId: string): Promise<void> {
  const switching = currentSystemId() !== systemId
  if (switching) await useDiagrams.getState().openSystem(systemId, { history: 'none' })
  if (currentSystemId() === systemId) visitOverview('home', switching)
}

export function resumeDiagram(): void {
  if (!useUi.getState().overview) return
  const { id, trail } = useDiagrams.getState()
  const { selected } = useUi.getState()
  remember({ id, trail, systemId: currentSystemId() ?? undefined, pick: selected.nodes.length === 1 ? selected.nodes[0] : null })
  useUi.getState().setOverview(false)
}
