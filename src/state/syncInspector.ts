import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/** Apply the automatic panel layout before the first canvas render and on later layout or selection changes. */
export function syncInspector(noRoom: boolean, hasDeploymentResult: boolean): void {
  const ui = useUi.getState()
  if (ui.panelsChosen.panel || ui.previewLock) return
  if (ui.drawingChat === 'visible' || ui.askAi === 'visible') return
  if (hasDeploymentResult && ui.tab === 'review' && ui.panelOpen) return
  const picked = ui.selected.nodes.length + ui.selected.edges.length > 0
  // Touch opens properties over the drawing and clears the saved panel preference.
  if (noRoom && picked) return

  const { model } = useDiagram.getState()
  const challenge = Boolean(model.challenge)
  const panelOpen = !noRoom && (model.nodes.length > 0 || challenge) && (ui.reviewMarks || picked || challenge)
  if (panelOpen !== ui.panelOpen) useUi.setState({ panelOpen })
}
