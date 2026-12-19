import type { OverviewTab } from '../io/navLink.ts'
import { currentSystemId, useDiagrams } from './diagrams.ts'
import { remember } from './navHistory.ts'
import { openFlowOf } from './playback.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import type { UiState } from './ui.ts'

// Each visit is one history entry. Moving between tabs updates that entry, so Back
// returns to the tab that opened a drawing without replaying every tab click.

/** The journey the Flows tab is showing, and its step: what Back and Forward reopen. */
function journeyOf(ui: Pick<UiState, 'tab' | 'flowId' | 'stepId'>): { journey?: string; journeyStep?: string } {
  if (ui.tab !== 'flows') return {}
  // The tab shows the first flow when none is named, so the entry names that one too.
  const flow = openFlowOf(useDiagram.getState().model, ui.flowId)
  if (!flow) return {}
  return { journey: flow.id, ...(ui.stepId === null ? {} : { journeyStep: ui.stepId }) }
}

export function visitOverview(tab: OverviewTab = 'home', switching = false): void {
  const { id, trail } = useDiagrams.getState()
  const ui = useUi.getState()
  const systemId = currentSystemId() ?? undefined
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  if (!ui.overview && !switching) remember({ id, trail, systemId, pick, ...journeyOf(ui) }, true)
  remember({ id, trail, systemId, pick, overview: tab }, ui.overview && !switching)
  ui.setOverview(true, tab)
}

export async function visitSystem(systemId: string): Promise<void> {
  const switching = currentSystemId() !== systemId
  if (switching) await useDiagrams.getState().openSystem(systemId, { history: 'none' })
  if (currentSystemId() === systemId) visitOverview('home', switching)
}

export function resumeDiagram(): void {
  const ui = useUi.getState()
  if (!ui.overview) return
  const { id, trail } = useDiagrams.getState()
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  remember({ id, trail, systemId: currentSystemId() ?? undefined, pick, ...journeyOf(ui) })
  ui.setOverview(false)
}
