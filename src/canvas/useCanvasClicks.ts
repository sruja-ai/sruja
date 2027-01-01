import { useRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { childOfBlock } from '../io/systems.ts'
import { focusPatch } from '../model/brief.ts'
import { isNote } from '../model/notes.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'
import { narrowWindow } from '../state/layout.ts'
import { recordBlock, stepPresentation } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { editingLocked } from '../state/editingLock.ts'
import { useUi } from '../state/ui.ts'
import { connectClick } from './connectTool.ts'

/** Long enough for the second press of a double-click to land on the block rather than on the panel that would cover it. */
const DOUBLE_CLICK_WAIT = 300

let clickTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Shows the properties of a clicked block or connection where the panel floats over the canvas and is hidden. Where a
 * double-click has a meaning of its own it waits for it, and then does nothing if the click began a rename, opened another
 * diagram, left more than one thing selected, or the reader has opened the panel since.
 */
function openPropertiesOf(id: string, awaitDoubleClick: boolean): void {
  clearTimeout(clickTimer)
  if (!narrowWindow()) return
  const open = () => {
    const { selected, renaming, presenting, recording, panelOpen, panelsChosen } = useUi.getState()
    const picked = [...selected.nodes, ...selected.edges]
    if (panelOpen || picked.length !== 1 || picked[0] !== id || renaming || presenting || recording) return
    // Not a lasting choice: a saved open panel would cover the diagram on the next visit.
    useUi.setState({ panelOpen: true, tab: 'properties', panelsChosen: { ...panelsChosen, panel: false } })
  }
  if (awaitDoubleClick) clickTimer = setTimeout(open, DOUBLE_CLICK_WAIT)
  else open()
}

/**
 * Returns to the full diagram after a click on the block it is already faded around. Where a double-click has a meaning of
 * its own it waits for it, and then does nothing if the click began a rename or the selection has changed since.
 */
function clearFocusOnRepeatClick(id: string, awaitDoubleClick: boolean): void {
  clearTimeout(clickTimer)
  const clear = () => {
    const { selected, renaming, select } = useUi.getState()
    if (selected.nodes.length === 1 && selected.nodes[0] === id && renaming === null) select({})
  }
  if (awaitDoubleClick) clickTimer = setTimeout(clear, DOUBLE_CLICK_WAIT)
  else clear()
}

/**
 * What a click on the canvas does: a right click opens the menu of what it was on, and a click on a block goes on with a
 * presentation, adds a step while recording, joins blocks with the connect tool, or opens its properties in a narrow window.
 * A click on `fadedAround`, the block the rest of the diagram is faded around, returns to the full diagram.
 */
export function useCanvasClicks(fadedAround: string | null = null) {
  // React Flow selects a block before it reports the click, so whether the block was already focused is read at the press.
  const fadedAroundAtPress = useRef<string | null>(null)
  const onPointerDownCapture = () => {
    fadedAroundAtPress.current = fadedAround
  }

  // A right click selects what it was on, unless it is part of what is already selected, and opens the menu there.
  const openMenu = (event: Pick<MouseEvent, 'clientX' | 'clientY' | 'preventDefault'>, target: 'node' | 'edge' | 'pane', id?: string) => {
    event.preventDefault()
    const ui = useUi.getState()
    // Nothing is changed while presenting, or when the diagram is only looked at.
    if (ui.presenting || editingLocked(ui)) return
    if (id && !ui.selected[target === 'node' ? 'nodes' : 'edges'].includes(id)) ui.select({ nodes: target === 'node' ? [id] : [], edges: target === 'edge' ? [id] : [] })
    ui.setContextMenu({ x: event.clientX, y: event.clientY, target })
  }

  // While recording, a click on a block adds it to the open flow as a step. With the connect tool, one click picks
  // where the link starts and the next, on another block, where it ends.
  const pickSceneTarget = (id: string, edge: boolean) => {
    const ui = useUi.getState()
    const store = useDiagram.getState()
    const flow = store.model.flows?.find((own) => own.id === ui.flowId)
    if (!ui.recording || !flow?.brief || ui.recordingContext) return false
    const step = flow.steps.find((own) => own.id === ui.stepId)
    if (step?.scene && !editingLocked(ui)) {
      const nodes = [...new Set([...(step.nodes ?? []), id])]
      store.updateStep(flow.id, step.id, edge ? focusPatch(step, undefined, id) : focusPatch(step, nodes))
    }
    return true
  }
  const onNodeClick = (event: ReactMouseEvent, node: { id: string }) => {
    const ui = useUi.getState()
    const hasInside = () => {
      const { id, listing } = useDiagrams.getState()
      return Boolean(childOfBlock(id, node.id, keptSaved(listing).diagrams))
    }
    if (ui.presenting) {
      // Both clicks arrive before a double-click opens the child. Reserve them for drill-down.
      if (hasInside()) return
      void stepPresentation('next')
      return
    }
    const thing = useDiagram.getState().model.nodes.find((candidate) => candidate.id === node.id)
    if (!thing) return
    // A note is not part of the story: a scenario is a path through blocks and connections.
    if (ui.recording) {
      if (!isNote(thing) && !pickSceneTarget(node.id, false)) recordBlock(node.id, event.shiftKey)
      return
    }
    if (ui.tool === 'connect' && !editingLocked(ui)) connectClick(node.id)
    else {
      const awaitDoubleClick = !editingLocked(ui) || hasInside()
      // The second click of a double-click is not a repeat: its first click may be what focused the block.
      if (fadedAroundAtPress.current === node.id && !(event.detail > 1)) clearFocusOnRepeatClick(node.id, awaitDoubleClick)
      else openPropertiesOf(node.id, awaitDoubleClick)
    }
  }

  const onEdgeClick = (_event: ReactMouseEvent, edge: { id: string }) => {
    if (!pickSceneTarget(edge.id, true)) openPropertiesOf(edge.id, false)
  }

  return { openMenu, onPointerDownCapture, onNodeClick, onEdgeClick }
}
