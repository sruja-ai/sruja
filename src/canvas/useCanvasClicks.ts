import type { MouseEvent as ReactMouseEvent } from 'react'
import { childOfBlock } from '../io/systems.ts'
import { isNote } from '../model/notes.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'
import { narrowWindow } from '../state/layout.ts'
import { recordBlock, stepPresentation } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { connectClick } from './connectTool.ts'

/** Long enough for the second press of a double-click to land on the block rather than on the panel that would cover it. */
const DOUBLE_CLICK_WAIT = 300

let propertiesTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Shows the properties of a clicked block or connection where the panel floats over the canvas and starts hidden.
 * Does nothing when the click began a rename, opened another diagram or left more than one thing selected.
 */
function openPropertiesOf(id: string): void {
  clearTimeout(propertiesTimer)
  if (!narrowWindow()) return
  propertiesTimer = setTimeout(() => {
    const { selected, renaming, presenting, recording, panelsChosen } = useUi.getState()
    const picked = [...selected.nodes, ...selected.edges]
    if (picked.length !== 1 || picked[0] !== id || renaming || presenting || recording) return
    // Not a lasting choice: a saved open panel would cover the diagram on the next visit.
    useUi.setState({ panelOpen: true, tab: 'properties', panelsChosen: { ...panelsChosen, panel: false } })
  }, DOUBLE_CLICK_WAIT)
}

/**
 * What a click on the canvas does: a right click opens the menu of what it was on, and a click on a block goes on with a
 * presentation, adds a step while recording, joins blocks with the connect tool, or opens its properties in a narrow window.
 */
export function useCanvasClicks() {
  // A right click selects what it was on, unless it is part of what is already selected, and opens the menu there.
  const openMenu = (event: Pick<MouseEvent, 'clientX' | 'clientY' | 'preventDefault'>, target: 'node' | 'edge' | 'pane', id?: string) => {
    event.preventDefault()
    const ui = useUi.getState()
    // Nothing is changed while presenting, or when the diagram is only looked at.
    if (ui.presenting || ui.viewOnly) return
    if (id && !ui.selected[target === 'node' ? 'nodes' : 'edges'].includes(id)) ui.select({ nodes: target === 'node' ? [id] : [], edges: target === 'edge' ? [id] : [] })
    ui.setContextMenu({ x: event.clientX, y: event.clientY, target })
  }

  // While recording, a click on a block adds it to the open flow as a step. With the connect tool, one click picks
  // where the link starts and the next, on another block, where it ends.
  const onNodeClick = (event: ReactMouseEvent, node: { id: string }) => {
    const ui = useUi.getState()
    if (ui.presenting) {
      // Both clicks arrive before a double-click opens the child. Reserve them for drill-down.
      const { id, listing } = useDiagrams.getState()
      if (childOfBlock(id, node.id, keptSaved(listing).diagrams)) return
      void stepPresentation('next')
      return
    }
    const thing = useDiagram.getState().model.nodes.find((candidate) => candidate.id === node.id)
    if (!thing) return
    // A note is not part of the story: a scenario is a path through blocks and connections.
    if (ui.recording) {
      if (!isNote(thing)) recordBlock(node.id, event.shiftKey)
      return
    }
    if (ui.tool === 'connect' && !ui.viewOnly) connectClick(node.id)
    else openPropertiesOf(node.id)
  }

  const onEdgeClick = (_event: ReactMouseEvent, edge: { id: string }) => openPropertiesOf(edge.id)

  return { openMenu, onNodeClick, onEdgeClick }
}
