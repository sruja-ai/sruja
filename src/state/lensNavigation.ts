import { lensForTab, overviewForLens, type Lens } from '../io/navLink.ts'
import { currentSystemId, rememberCurrentVisit, useDiagrams } from './diagrams.ts'
import { phoneWindow } from './layout.ts'
import { journeyOf, remember, screenOf } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { useUi, type UiState } from './ui.ts'

/** The visible tab is the source of truth, including when a badge or a block opens it. */
export function currentLens(ui: UiState): Lens | undefined {
  if (ui.overview) return lensForTab(ui.overviewTab)
  return ui.panelOpen ? lensForTab(ui.tab) : undefined
}

/** Switch the question being asked without reopening the diagram or changing the selection. */
export function visitLens(lens: Lens, replace = false) {
  const ui = useUi.getState()
  const { id, trail } = useDiagrams.getState()
  const same = currentLens(ui) === lens
  if (!replace && !same) rememberCurrentVisit()
  if (ui.overview) ui.setOverview(true, overviewForLens(ui.overviewTab, lens))
  else {
    // Return to the drawing from a full-screen sheet. On the canvas, Diagram opens its settings.
    const panelOpen = !(lens === 'about' && !replace && ui.panelOpen && phoneWindow())
    ui.setTab(lens === 'questions' ? 'review' : lens === 'changes' ? 'changes' : lens === 'flows' ? 'flows' : 'properties')
    useUi.setState({ panelOpen, panelsChosen: { ...ui.panelsChosen, panel: panelOpen } })
  }
  const here = useUi.getState()
  if (!id) return
  remember({
    id, trail, lens: currentLens(here), systemId: currentSystemId() ?? undefined,
    ...(here.overview && { overview: here.overviewTab }),
    pick: here.selected.nodes.length === 1 ? here.selected.nodes[0] : null,
    ...journeyOf(here, useDiagram.getState().model), ...screenOf(here),
  }, replace || same)
}
