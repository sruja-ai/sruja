import { usePresentFocus } from './presentFocus.ts'
import { useReactFlow } from '@xyflow/react'
import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect } from 'react'
import { clipboardText, clipboardToPaste } from '../io/systemClipboard.ts'
import type { Clipboard } from '../model/clipboard.ts'
import { fitWhole, withFootRoom, FIT_ROOM, ZOOM_LIMITS } from './focus.ts'
import { toggleAutoPlay } from '../state/autoPlay.ts'
import { openSelected, peekSelected, present, stepPresentation, stopPresenting } from '../state/playback.ts'
import { useDiagrams, diagramsKept } from '../state/diagrams.ts'
import { childOfBlock } from '../io/systems.ts'
import { joinsLikeBlock } from '../model/groups.ts'
import { useDiagram } from '../state/store.ts'
import { copiedInTab, forgetCut, markCut } from '../state/copied.ts'
import { editingLocked } from '../state/editingLock.ts'
import { useUi } from '../state/ui.ts'
import { focusMapFilter } from '../panels/mapFilter.ts'
import { deferToFocusedItem, focusBlock, keepItemFocus } from './focusedItem.ts'
import { chooseTool, connectClick } from './connectTool.ts'
import { openContextMenuAtSelection } from './openMenu.ts'
import { requestRemoval, requestUngroup } from './remove.ts'
import { pasteBlocks, showPasted } from './pasteBlocks.ts'
import { stepBackAny, stepForwardAny } from '../state/structural.ts'
import { TYPING_GAP, TOOL_KEYS, WAY_KEYS, arrowsAreFor, keyWhileHeld, shiftCountsFor } from './toolKeys.ts'
import type { HeldTool, Way } from './toolKeys.ts'
import type { Tool } from '../state/ui.ts'

/** Where the pointer last was on the screen, so the quick-add box opens there. */
let pointer: { x: number; y: number } | null = null

/**
 * A tool key pressed with Shift, held for a moment to see whether a word is being typed with a
 * capital, such as the B of "BigQuery". Until it is committed the tool is not changed, so nothing
 * flickers while a word is typed. It is committed by a letter that follows too late, by any other
 * key, by the pointer, or by the time running out.
 */
let heldTool: (HeldTool & { timer: ReturnType<typeof setTimeout> }) | null = null
/** A way key (U or M) held, to see whether a word is being typed with a capital. It is committed and dropped exactly as a tool key is. */
let heldWay: { way: Way; letter: string; at: number; timer: ReturnType<typeof setTimeout> } | null = null

function holdTool(tool: Tool, letter: string, at: number): void {
  commitHeldKey()
  heldTool = { tool, letter, at, timer: setTimeout(commitHeldTool, TYPING_GAP) }
}

function holdWay(way: Way, letter: string, at: number): void {
  commitHeldKey()
  heldWay = { way, letter, at, timer: setTimeout(commitHeldWay, TYPING_GAP) }
}

/** The tool key that was held was a tool key after all. */
function commitHeldTool(): void {
  if (!heldTool) return
  clearTimeout(heldTool.timer)
  if (heldTool.tool) chooseTool(heldTool.tool)
  heldTool = null
}

/** The way key that was held was a way key after all: go up, or show and hide the map. */
function commitHeldWay(): void {
  if (!heldWay) return
  clearTimeout(heldWay.timer)
  const { way } = heldWay
  heldWay = null
  if (way === 'up') void useDiagrams.getState().up()
  else useUi.getState().togglePalette()
}

/** Commits whichever key is held, a tool key or a way key. At most one is: each hold commits the one before it. */
function commitHeldKey(): void {
  commitHeldTool()
  commitHeldWay()
}

/** Forgets the key that is held without committing it: a word is being typed, so its first letter was a capital and not a key. */
function dropHeldKey(): void {
  clearTimeout(heldTool?.timer)
  clearTimeout(heldWay?.timer)
  heldTool = null
  heldWay = null
}

/**
 * True when the key is a letter that follows a held key at once, a tool key or a way key: the rest of a word being
 * typed with a capital. The tool stays as it was, and the search opens with both letters.
 */
function typedAfterTool(event: KeyboardEvent): boolean {
  const held = heldTool ?? heldWay
  if (!held || event.isComposing || isTyping(event.target)) return false
  return keyWhileHeld(event.key, event.shiftKey, event.timeStamp, held, event.metaKey || event.ctrlKey || event.altKey) === 'word'
}

const ARROWS: Readonly<Record<string, { dx: number; dy: number }>> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
}

/**
 * Whether a key pressed on the canvas, outside a field and a sheet, would change the diagram: start a block, choose a tool,
 * rename, nudge, or open the menu of what is selected. The keys that move the view, open a sheet, leave the selection or go
 * into another diagram are not among them. Read while the diagram is only looked at, when none of these is read.
 */
export function editsTheDiagram(event: { key: string; shiftKey: boolean }): boolean {
  const { key, shiftKey } = event
  // Leaving the selection, the help sheet, the panels, a fit, and the zoom keys, with Shift as without. A tool letter
  // and the menu key are their edits only with Shift held, and a zoom key the same key with it, so the table is read
  // as Shift makes the key when nobody takes it as pressed.
  if (['Escape', '?', '\\', '1', '!', '+', '=', '-', '_', '0'].includes(key)) return false
  const ui = useUi.getState()
  // What a key does is the table's to say: the first handler that takes it says whether it would change the drawing.
  const taken = (pressed: PressedKey) => KEY_HANDLERS.find((handler) => handler.matches(pressed, ui))
  const asPressed = taken(event as PressedKey)
  if (asPressed) return asPressed.edits
  if (shiftKey) return false
  return taken({ key, shiftKey: true } as PressedKey)?.edits ?? false
}

/** In the connect tool, the arrows carry the choice to the next block that can be joined, and back: the link is picked from the keyboard. */
function chooseJoinable(direction: { dx: number; dy: number }): void {
  const { model } = useDiagram.getState()
  const joinables = model.nodes.filter((node) => joinsLikeBlock(node))
  if (joinables.length === 0) return
  const at = joinables.findIndex((node) => node.id === useUi.getState().selected.nodes[0])
  // Forward for right and down, back for left and up; from nothing, the first when going forward and the last when going back.
  const step = direction.dx + direction.dy >= 0 ? 1 : -1
  const next = at < 0 ? (step === 1 ? 0 : joinables.length - 1) : (at + step + joinables.length) % joinables.length
  const id = joinables[next]!.id
  useUi.getState().select({ nodes: [id] }, { keepTab: true })
  // Enter targets the focused item, so the connection tool's arrow navigation moves focus too.
  focusBlock(id)
}

/**
 * The keys that work anywhere on the page. They are caught on the way down, before a block or the
 * canvas sees them, so one key never does two things. A letter on its own always searches for a
 * block, with a capital or without, and a tool is chosen with Shift and a letter. Keys pressed
 * while typing in a field are left to the field, except undo and redo, which finish the edit first.
 */
export function useShortcuts(): void {
  const flow = useReactFlow()

  useEffect(() => {
    // The local editor remains mounted while the reader views the remote drawing.
    const liveSurfaceOpen = () => !!document.querySelector('.app__body > .live-view') || document.querySelector('.live-strip [role="dialog"][aria-modal="true"]') !== null
    const canvasCovered = () => document.querySelector('dialog.plan-canvas[open]') || document.querySelector('dialog.review-orbit[open]')
    const onKeyDown = (event: KeyboardEvent) => {
      // This listener runs before React. Leave the account draft and 3D viewer keys and
      // clipboard alone even when the active control is a button.
      if (canvasCovered()) return
      if (event.target instanceof Element && event.target.closest('dialog.assistant, dialog.drawing-chat')) return
      if (liveSurfaceOpen() && !((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's')) return
      // While presenting no key changes the diagram: the keys belong to the presentation.
      if (useUi.getState().presenting) {
        if (!event.metaKey && !event.ctrlKey) onPresentKey(event)
        return
      }

      const key = event.key
      // A letter that follows a tool key at once is the rest of a word typed with a capital, such as the "i" of "BigQuery".
      if (typedAfterTool(event)) {
        event.preventDefault()
        // The key held may be a way key (U or M) as well as a tool key: its letter starts the word, and its hold ends here (issue #330).
        // The word check is true only when a key is held, so the hold it proved is there is the seed.
        const letter = (heldTool ?? heldWay)!.letter
        dropHeldKey()
        openQuickAdd(flow, letter + key)
        return
      }
      // Any other key means the key held was one, a tool key or a way key.
      commitHeldKey()

      // Ctrl/Cmd+K is the one modified chord that works wherever the focus has gone: from a tree
      // row it still reaches the map's filter box (spec 19, N.3). Every other modified command
      // changes the diagram — the undoing, the saving, the copying, the cutting, the doubling, the
      // grouping, the choosing of everything — and the guard below stands before it, the way it
      // stands before the canvas's own keys.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        onCommandKey(event, 'k', flow)
        return
      }
      // A surface that manages its own keys — the map's tree, a menu, the map's rail — has them all:
      // the canvas reads nothing pressed there, and holds nothing back, so a letter walks the tree's
      // names instead of opening the quick-add box, and an arrow moves its cursor instead of a block.
      if (inManagedSurface(event.target)) return
      // The rest of the keys held with Ctrl or Cmd change the diagram: they read only where the
      // canvas does.
      // While the overview is on show the canvas is not: a chord read here would undo, redo or double
      // the drawing behind the page, or copy its picked blocks in place of the page's own selected
      // words. The one that saves still saves; every other chord is left to the browser.
      if (event.metaKey || event.ctrlKey) {
        if (useUi.getState().overview && event.key.toLowerCase() !== 's') return
        onCommandKey(event, event.key.toLowerCase(), flow)
        return
      }
      // While a name is being typed on the canvas, every other key is for that name, wherever the focus has gone.
      if (useUi.getState().renaming !== null) return
      // Alt and an arrow walks the diagrams visited, as the browser's own Back and Forward do, and
      // Alt with the up arrow opens the diagram above. They are read here, before the nudge of the
      // arrows below, which would move the block instead.
      if (event.altKey && !event.metaKey && !event.ctrlKey && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp')) {
        event.preventDefault()
        if (key === 'ArrowUp') {
          const ui = useUi.getState()
          // A menu or a dialog that is open handles the keys itself; going up is a change of diagram.
          if (ui.contextMenu || ui.exporting || ui.removing || ui.deleting || ui.detail) return
          void useDiagrams.getState().up()
          return
        }
        useDiagrams.getState().historyStep(key === 'ArrowRight')
        return
      }
      if (event.altKey || event.isComposing || isTyping(event.target)) return

      const ui = useUi.getState()
      // The overview page has the keys while it is on show, and the canvas is asked for none of them: a letter
      // would set the quick-add box, which opens the moment the page is put away; a tool key would choose a tool
      // for a canvas nobody sees; and Escape is the page's own, to put it away. So the drawing keeps what it had.
      if (ui.overview) return
      // A menu or a dialog that is open handles the keys itself.
      if (ui.contextMenu || ui.exporting || ui.removing || ui.deleting || ui.detail) return
      // While the diagram is only looked at, no key changes it. The keys that move the view and open a sheet go on.
      if (editingLocked(ui) && editsTheDiagram(event)) return
      if (deferToFocusedItem(event, ui)) return
      // What the key does from here is the table's to say: the first handler whose key it is takes it, the way the first
      // matching branch of the chain this table came from did, and a key none of them takes is left to the browser.
      for (const handler of KEY_HANDLERS) {
        if (!handler.matches(event, ui)) continue
        handler.run(event, useUi.getState(), flow)
        return
      }
    }

    // Pasting goes through the browser's own paste event, so no permission is asked for.
    const onPaste = (event: ClipboardEvent) => {
      if (liveSurfaceOpen() || canvasCovered()) return
      if (inManagedSurface(event.target)) return
      if (isTyping(event.target)) return
      // Nothing is pasted while the overview is on show: there is no canvas on show to paste into.
      if (useUi.getState().overview) return
      // Nothing is pasted while the diagram is only looked at.
      if (editingLocked(useUi.getState())) return
      // Reading the clipboard can throw — a paste nested past any bound once did — and a throw must
      // not reach the canvas: a toast says why nothing arrived, and the browser keeps its own paste.
      let clipboard: Clipboard | null = null
      try {
        clipboard = clipboardToPaste(event.clipboardData?.getData('text/plain') ?? '', copiedInTab.current())
      } catch {
        useUi.getState().toast('error', 'The clipboard could not be read.', { detail: 'What was pasted is too deeply nested to open.' })
        return
      }
      if (!clipboard) return

      event.preventDefault()
      void pasteBlocks(flow, clipboard)
    }

    // Leaving the page means the system clipboard may hold something else since.
    const onLeave = () => {
      copiedInTab.forget()
      commitHeldKey()
    }

    // The quick-add box opens where the pointer last was on the page.
    const onPointerMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
    }
    // A press with the pointer, or a turn of its wheel, means a held key was one, a tool key or a way key: nobody types a capital and clicks in the same breath.
    const onPointer = () => commitHeldKey()

    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('paste', onPaste)
    window.addEventListener('blur', onLeave)
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('wheel', onPointer, { capture: true, passive: true })
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('blur', onLeave)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('wheel', onPointer, true)
    }
  }, [flow])
}

/**
 * The keys of a presentation. Right and Enter go on, as does a click on the canvas (in
 * `Canvas`); Space plays or pauses; Left goes back; Home and End go to the first and the last
 * step; Escape leaves. The scenario picker keeps its own arrow keys, and a button that has the
 * focus, such as Next, handles Space and Enter itself.
 */
function onPresentKey(event: KeyboardEvent): void {
  const key = event.key
  if (key === 'Escape') {
    event.preventDefault()
    void stopPresenting().catch(() => undefined)
    return
  }
  if (isTyping(event.target)) return
  if ((key === ' ' || key === 'Enter') && isControl(event.target)) return

  switch (key) {
    case 'ArrowRight':
    case 'PageDown':
      event.preventDefault()
      void stepPresentation('next')
      break
    case 'ArrowLeft':
    case 'PageUp':
      event.preventDefault()
      void stepPresentation('back')
      break
    case ' ':
      event.preventDefault()
      // Space held down is one press, as it is on the canvas: the talk does not flicker between playing and paused.
      if (event.repeat) return
      void toggleAutoPlay()
      break
    case 'Enter':
      event.preventDefault()
      void stepPresentation('next')
      break
    case 'Home':
      event.preventDefault()
      void stepPresentation('first')
      break
    case 'End':
      event.preventDefault()
      void stepPresentation('last')
      break
    case 'a':
    case 'A': {
      if (event.altKey || event.repeat) return
      event.preventDefault()
      const focus = usePresentFocus.getState()
      focus.showFull(!focus.full)
      break
    }
    case 'f':
    case 'F':
      useUi.getState().setFollowCamera(!useUi.getState().followCamera)
      break
  }
}

/** The keys held with Ctrl or Cmd. */
function onCommandKey(event: KeyboardEvent, key: string, flow: ReactFlowInstance): void {
  if (key === 'z' || key === 'y') {
    // An uncommitted name has its own text history. Blurring it could commit a title or undo the source block.
    if (event.target instanceof Element && event.target.closest('#quick-add-name, #draft-system-name, #quick-add-search, #palette-search')) return
    event.preventDefault()
    // For a committed field the newer of the diagram and structural histories answers.
    finishEditing()
    if (key === 'y' || event.shiftKey) void stepForwardAny()
    else void stepBackAny()
    return
  }

  // Saving works while typing too, and stops the browser saving the page instead.
  if (key === 's') {
    event.preventDefault()
    void useDiagrams.getState().save()
    return
  }

  // Ctrl/Cmd+K goes to the map's filter box when the map is showing it, and otherwise searches the
  // whole system (spec 19, N.3), never while presenting or while a sheet, a menu or the search —
  // itself a dialog — stands in front.
  if (key === 'k') {
    if (useUi.getState().presenting) return
    if (aSheetIsOpen()) return
    event.preventDefault()
    if (focusMapFilter()) return
    useUi.getState().setSearchOpen(true)
    return
  }

  // While a sheet, a menu or a dialog is in front it has the keys: a chord pressed there changes nothing behind it.
  if (isTyping(event.target) || useUi.getState().renaming !== null || aSheetIsOpen()) return
  const { selected } = useUi.getState(), locked = editingLocked(useUi.getState())
  if (key === 'enter') {
    event.preventDefault()
    present()
  } else if (key === 'c') copySelection()
  // While the diagram is only looked at, a chord may copy and choose, and may not cut, double or group.
  else if (key === 'x' && !locked) {
    cutSelection()
  } else if (key === 'd' && !locked) {
    event.preventDefault()
    const result = useDiagram.getState().duplicate(selected.nodes)
    showPasted(flow, result.nodeIds, result.edgeIds)
  } else if (key === 'g' && !locked) {
    event.preventDefault()
    if (event.shiftKey) requestUngroup(selected.nodes)
    else useDiagram.getState().group(selected.nodes)
  } else if (key === 'a') {
    event.preventDefault()
    const { nodes, edges } = useDiagram.getState().model
    useUi.getState().select({ nodes: nodes.map((node) => node.id), edges: edges.map((edge) => edge.id) }, { keepTab: true })
  }
}

/** Copies the selected blocks, and the connections between them, to the system clipboard. */
export function copySelection(): void {
  // A plain copy is not a cut: whatever a cut said about its diagram is forgotten.
  forgetCut()
  const clipboard = useDiagram.getState().copy(useUi.getState().selected.nodes)
  if (clipboard.nodes.length === 0) return

  const text = clipboardText(clipboard)
  copiedInTab.keep(text)
  void navigator.clipboard?.writeText?.(text)?.then(
    () => copiedInTab.reachedSystem(text),
    // Without permission the copy still works inside this tab.
    () => undefined,
  )
}

/** Copies the selection, then takes it out of the diagram. */
export function cutSelection(): void {
  const { nodes, edges } = useUi.getState().selected
  copySelection()
  markCut(useDiagrams.getState().id)
  requestRemoval(nodes, edges, { cutting: true })
}

function nudge(event: KeyboardEvent, direction: { dx: number; dy: number }): void {
  const diagram = useDiagram.getState()
  const selected = new Set(useUi.getState().selected.nodes)
  const chosen = diagram.model.nodes.filter((node) => selected.has(node.id))
  if (chosen.length === 0) return

  // Caught here, before the canvas moves the block as well. Locked blocks stay where they are.
  event.preventDefault()
  event.stopPropagation()
  const movable = chosen.filter((node) => !node.locked)
  if (movable.length === 0) return

  const step = event.shiftKey ? 10 : 1
  diagram.nudgeBlocks(
    movable.map((node) => ({
      id: node.id,
      x: (diagram.model.layout[node.id]?.x ?? 0) + direction.dx * step,
      y: (diagram.model.layout[node.id]?.y ?? 0) + direction.dy * step,
    })),
  )
}

/** Opens the quick-add box at the pointer, or in the middle of the canvas when the pointer is elsewhere. */
function openQuickAdd(flow: ReactFlowInstance, seed: string): void {
  const canvas = document.querySelector('.react-flow')?.getBoundingClientRect()
  const spot = pointer ?? (canvas ? { x: canvas.left + canvas.width / 2, y: canvas.top + canvas.height / 2 } : { x: 0, y: 0 })
  // With one block selected, the new one is joined to it. Otherwise it goes where the pointer is.
  const chosen = useUi.getState().selected.nodes
  const source = chosen.length === 1 ? useDiagram.getState().model.nodes.find(node => node.id === chosen[0]) : undefined
  const connectFrom = source && joinsLikeBlock(source) ? source.id : undefined
  useUi.getState().setQuickAdd({ x: spot.x, y: spot.y, query: seed, sketch: seed !== '', preferFrame: true, placeAt: connectFrom ? undefined : flow.screenToFlowPosition(spot), connectFrom })
}

function zoomBy(flow: ReactFlowInstance, factor: number): void {
  if (factor < 1 && flow.getZoom() < ZOOM_LIMITS.min) return
  // A zoom chosen by hand ends the view following the whole diagram.
  useUi.getState().setViewFollows(false)
  const next = Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, flow.getZoom() * factor))
  void flow.zoomTo(next, { duration: 160 })
}

function fitSelection(flow: ReactFlowInstance): void {
  const { nodes, edges } = useUi.getState().selected
  const blocks = new Set(nodes)
  for (const id of edges) {
    const edge = useDiagram.getState().model.edges.find((candidate) => candidate.id === id)
    if (edge) {
      blocks.add(edge.from)
      blocks.add(edge.to)
    }
  }
  if (blocks.size === 0) return
  void flow.fitView({ nodes: [...blocks].map((id) => ({ id })), padding: withFootRoom(FIT_ROOM), duration: 400, maxZoom: 1 })
}

function finishEditing(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/** Whether a sheet, a menu or a dialog is in front. It has the keys then, and what is behind it is left as it is. */
function aSheetIsOpen(): boolean {
  return document.querySelector('.popover, [role="dialog"], [role="menu"]') !== null
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
}

/** Whether the key or the paste landed on a surface that manages its own keys — the map's tree, a menu, the map's rail. The canvas reads nothing there. */
function inManagedSurface(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="tree"], [role="menu"], .diagram-sidebar') !== null
}

/** Whether the key was pressed on a button-like control, which handles Enter and Space itself. */
function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a, summary, [role="button"], [role="menuitem"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="option"]') !== null
}

/** A look of the page's state, as the keydown handler holds it while it reads a key. */
type UiState = ReturnType<typeof useUi.getState>

/** A key pressed on the canvas, with what came with it. */
type PressedKey = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'code' | 'repeat' | 'target' | 'timeStamp'>

/**
 * One key's work once the gates in the keydown handler have had their say: whether the key is this handler's (`matches`),
 * what it then does (`run`, given the keydown's own event), and whether taking it would change the drawing (`edits`, what
 * `editsTheDiagram` reads, so what a key does and whether it would change the drawing cannot disagree).
 */
type KeyHandler = {
  edits: boolean
  matches(event: PressedKey, ui: UiState): boolean
  run(event: KeyboardEvent, ui: UiState, flow: ReactFlowInstance): void
}

/**
 * The keys' work, in the order the keydown handler reads them: the first handler whose key it is takes it, and a key
 * none of them takes is left to the browser. Each handler's `run` keeps the branch it came from, word for word.
 */
const KEY_HANDLERS: KeyHandler[] = [
  {
    edits: true,
    // In the connect tool, Enter makes the press a click would: the first one starts the link from the block chosen, and
    // the next, on another block, joins the two. A rename is reached again by the tool's Escape and a fresh Enter.
    matches: (event, ui) => ui.tool === 'connect' && (event.key === 'Enter' || event.key === 'F2'),
    run(event, ui) {
      const { key } = event
      if (ui.tool === 'connect' && (key === 'Enter' || key === 'F2')) {
        const { nodes, edges } = ui.selected
        const [only] = nodes
        if (only === undefined || nodes.length !== 1 || edges.length !== 0 || event.repeat || isControl(event.target)) return
        event.preventDefault()
        event.stopPropagation()
        connectClick(only)
      }
    },
  },
  {
    edits: true,
    matches: (event) => event.key === 'Enter' || event.key === 'F2',
    run(event, ui) {
      const { key } = event
      if (key === 'Enter' || key === 'F2') {
        // Enter on a button, a menu item or a tab is for that control.
        const { nodes, edges } = ui.selected
        if (event.repeat || isControl(event.target)) return
        // F2 with one connection selected edits its label inline on the canvas.
        if (key === 'F2' && nodes.length === 0 && edges.length === 1 && edges[0] !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          ui.setRenamingEdge(edges[0])
          return
        }
        const [only] = nodes
        if (only === undefined || nodes.length !== 1 || edges.length !== 0) return
        event.preventDefault()
        event.stopPropagation()
        // F2 always names. Enter goes in when the block has an inside, and names one that has none,
        // so a child is made only through Zoom in (the change, open decisions).
        if (key === 'F2' || childOfBlock(useDiagrams.getState().id, only, diagramsKept()) === undefined) ui.setRenaming(only)
        else void useDiagrams.getState().zoomIn(only)
      }
    },
  },
  {
    edits: false,
    // Space with one block selected peeks at what its marker opens (spec 19, N.2b): the card a rest of the pointer
    // shows. It is a way, not an edit, so it is read while the diagram is only looked at too. On the control the key
    // was pressed on, and while a sheet or the More sheet is in front, the key is theirs. With nothing to peek at it
    // goes on as it would: held, it pans the view.
    matches: (event, ui) => event.key === ' ' && !event.repeat && ui.morePage === null,
    run(event, ui) {
      const { key } = event
      if (key === ' ' && !event.repeat && !isControl(event.target) && ui.morePage === null && !aSheetIsOpen()) {
        if (peekSelected()) event.preventDefault()
      }
    },
  },
  {
    edits: true,
    matches: (event) => event.key in ARROWS,
    run(event, ui) {
      const { key } = event
      const direction = ARROWS[key]
      if (direction) {
        // On a tab, a menu item, a radio or an option the key moves that instead, and is left to it.
        if (arrowsAreFor(event.target instanceof Element ? event.target : null)) return
        // In the connect tool the arrows carry the choice, and move no block: the link is being picked, not placed.
        if (ui.tool === 'connect') {
          event.preventDefault()
          event.stopPropagation()
          chooseJoinable(direction)
          return
        }
        nudge(event, direction)
      }
    },
  },
  {
    edits: false,
    matches: (event) => event.key === 'Escape',
    run(event, ui) {
      const { key } = event
      if (key === 'Escape') {
        // An inline editor can cancel a draft before the canvas clears the selection.
        if (event.target instanceof Element && event.target.closest('[data-handles-escape]')) return
        // A sheet or menu that is open closes first. Only when none is does Escape clear the selection.
        if (ui.morePage !== null || document.querySelector('.popover, [role="dialog"]')) return
        event.preventDefault()
        keepItemFocus(event, ui.selected)
        ui.select({})
        ui.setLinkFrom(null)
        ui.setLayerFocus(null)
        ui.setComparisonShown(null)
        ui.setTool('select')
        // A step chosen in the Flows tab is no longer previewed, and recording stops.
        ui.setStep(null)
        ui.setRecording(false)
      }
    },
  },
  {
    edits: false,
    matches: (event) => event.key === '?',
    run(event, ui) {
      const { key } = event
      if (key === '?') {
        event.preventDefault()
        ui.setMorePage(ui.morePage === 'shortcuts' ? null : 'shortcuts')
      }
    },
  },
  {
    edits: false,
    matches: (event) => event.key === '\\',
    run(event, ui) {
      const { key } = event
      if (key === '\\') {
        event.preventDefault()
        ui.toggleAllPanels()
      }
    },
  },
  {
    edits: false,
    // With Shift a letter chooses a tool or starts a name. A zoom key is the same with Shift as without, on a keyboard that
    // has the plus on the equal key, and is read as one below.
    matches(event) {
      const { key } = event
      if (event.shiftKey && shiftCountsFor(key)) {
        // Shift and the 1 key, whatever character the keyboard layout makes of the two together.
        return key === '1' || event.code === 'Digit1'
      }
      return false
    },
    run(event, _ui, flow) {
      const { key } = event
      if (key === '1' || event.code === 'Digit1') {
        event.preventDefault()
        fitSelection(flow)
      }
    },
  },
  {
    edits: true,
    matches: (event) => event.shiftKey && shiftCountsFor(event.key) && event.key === 'F10',
    run(event, _ui, flow) {
      const { key } = event
      if (key === 'F10') {
        event.preventDefault()
        openContextMenuAtSelection(flow)
      }
    },
  },
  {
    edits: true,
    matches: (event) => event.shiftKey && shiftCountsFor(event.key) && TOOL_KEYS[event.key.toLowerCase()] !== undefined,
    run(event) {
      const { key } = event
      // A tool is chosen with Shift and a letter, so that a letter on its own can always search for a block.
      const tool = TOOL_KEYS[key.toLowerCase()]
      if (tool) {
        event.preventDefault()
        if (!event.repeat) holdTool(tool, key, event.timeStamp)
      }
    },
  },
  {
    edits: false,
    matches: (event) => event.shiftKey && shiftCountsFor(event.key) && WAY_KEYS[event.key.toLowerCase() as keyof typeof WAY_KEYS] !== undefined,
    run(event) {
      const { key } = event
      const way = WAY_KEYS[key.toLowerCase() as keyof typeof WAY_KEYS]
      if (way) {
        event.preventDefault()
        if (!event.repeat) holdWay(way, key, event.timeStamp)
      }
    },
  },
  {
    edits: false,
    matches: (event) => event.shiftKey && shiftCountsFor(event.key) && event.key.toLowerCase() === 'o',
    run(event, _ui, flow) {
      const { key } = event
      if (key.toLowerCase() === 'o' && !event.repeat && openSelected()) {
        event.preventDefault()
        return
      }
      // Any other character with Shift starts a quick add, seeded with it: a name typed with a capital first letter. A slash
      // starts it empty; on some keyboards it takes Shift to type one.
      if (key.length === 1 && key !== ' ') {
        event.preventDefault()
        openQuickAdd(flow, key === '/' ? '' : key)
      }
    },
  },
  {
    edits: true,
    matches: (event) => event.shiftKey && shiftCountsFor(event.key) && event.key.length === 1 && event.key !== ' ',
    run(event, _ui, flow) {
      const { key } = event
      // Any other character with Shift starts a quick add, seeded with it: a name typed with a capital first letter. A slash
      // starts it empty; on some keyboards it takes Shift to type one.
      if (key.length === 1 && key !== ' ') {
        event.preventDefault()
        openQuickAdd(flow, key === '/' ? '' : key)
      }
    },
  },
  {
    edits: true,
    // The shift branch matched every key with Shift except the zoom keys, and handled only some of them: the rest it
    // took and did nothing with. Of those, the menu key is the only one with a handler of its own further down, so this
    // nothing stands before that handler and holds the menu shut with Shift held, as the branch did.
    matches: (event) => event.key === 'ContextMenu' && event.shiftKey,
    run() {
      // Taken and left alone: no menu opened, and nothing held back from the browser, as the branch did.
    },
  },
  {
    edits: true,
    matches: (event) => event.key === 'ContextMenu',
    run(event, _ui, flow) {
      const { key } = event
      if (key === 'ContextMenu') {
        event.preventDefault()
        openContextMenuAtSelection(flow)
      }
    },
  },
  {
    edits: false,
    matches: (event) => ['+', '=', '-', '_', '0', '1'].includes(event.key),
    run(event, _ui, flow) {
      const { key } = event
      switch (key) {
        case '+':
        case '=':
          event.preventDefault()
          zoomBy(flow, 1.25)
          break
        case '-':
        case '_':
          event.preventDefault()
          zoomBy(flow, 1 / 1.25)
          break
        case '0':
          event.preventDefault()
          // A zoom chosen by hand ends the view following the whole diagram.
          useUi.getState().setViewFollows(false)
          void flow.zoomTo(1, { duration: 200 })
          break
        case '1':
          event.preventDefault()
          fitWhole(flow)
          break
      }
    },
  },
  {
    edits: true,
    matches: (event) => event.key.length === 1 && event.key !== ' ',
    run(event, _ui, flow) {
      const { key } = event
      // Any other character starts a quick add, seeded with that character. A slash starts it empty. That is every letter,
      // the ones that choose a tool with Shift among them.
      if (key.length === 1 && key !== ' ') {
        event.preventDefault()
        openQuickAdd(flow, key === '/' ? '' : key)
      }
    },
  },
]
