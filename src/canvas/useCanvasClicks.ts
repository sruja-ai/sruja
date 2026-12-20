import type { MouseEvent as ReactMouseEvent } from 'react'
import { childOfBlock } from '../io/systems.ts'
import { isNote } from '../model/notes.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'
import { recordBlock, stepPresentation } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { connectClick } from './connectTool.ts'

/**
 * What a click on the canvas does: a right click opens the menu of what it was on, and a click on a block goes on with a
 * presentation, adds a step while recording, or joins blocks with the connect tool.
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
    if (ui.tool !== 'connect' || ui.viewOnly) return
    connectClick(node.id)
  }

  return { openMenu, onNodeClick }
}
