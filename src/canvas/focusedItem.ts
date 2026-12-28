import type { UiState } from '../state/ui.ts'

const ITEM = '.react-flow__node[data-id], .react-flow__edge[data-id]'

/** React Flow selects on bubble. A shortcut captured earlier must not edit a previous selection. */
export function deferToFocusedItem(event: KeyboardEvent, ui: UiState): boolean {
  const target = event.target
  if (!(target instanceof Element)) return false
  if (!target.matches(ITEM)) {
    // Buttons inside a wrapper handle activation themselves. Moving a badge must not nudge another block.
    return event.key.startsWith('Arrow') && target.closest(ITEM) !== null
  }
  const id = target.getAttribute('data-id')
  if (!id) return false
  const kind = target.matches('.react-flow__node') ? 'nodes' : 'edges'
  const selected = ui.selected[kind].includes(id)
  switch (event.key) {
    case 'Enter':
    case ' ':
      return !selected || kind === 'edges'
    case 'F2':
      if (kind === 'edges') return true
      if (!selected || ui.selected.nodes.length + ui.selected.edges.length > 1) ui.select({ nodes: [id] })
      break
    case 'ContextMenu':
    case 'F10': {
      const opensMenu = event.key === 'F10' ? event.shiftKey : !event.shiftKey
      if (opensMenu && !selected) ui.select({ [kind]: [id] })
      break
    }
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight':
      return ui.tool !== 'connect' && (!selected || kind === 'edges')
  }
  return false
}

/**
 * Stop React Flow from reselecting a node or blurring an edge after Escape. Called before the selection is cleared: the
 * properties of what is selected go with it, so a control in them hands the focus to the Properties tab.
 */
export function keepItemFocus(event: KeyboardEvent, selected: UiState['selected'] = { nodes: [], edges: [] }): void {
  if (!(event.target instanceof Element)) return
  const item = event.target.closest<HTMLElement | SVGElement>(ITEM)
  if (!item) {
    if (event.target.closest('.selection-bar, .canvas-block-focus')) event.target.closest<HTMLElement>('main.app__canvas')?.focus({ preventScroll: true })
    else if (selected.nodes.length + selected.edges.length > 0 && event.target.closest('[role="tabpanel"][aria-labelledby="tab-properties"]')) document.getElementById('tab-properties')?.focus({ preventScroll: true })
    return
  }
  event.stopPropagation()
  item.focus({ preventScroll: true })
}

/** End an inline edit through its normal blur handler and leave focus on the block. */
export function finishEditing(input: HTMLInputElement | HTMLTextAreaElement): void {
  const block = input.closest<HTMLElement>('.react-flow__node')
  input.blur()
  block?.focus({ preventScroll: true })
}

/** The mark of the focusout a field is told with when the page goes away or out of sight, where the focus really stays. */
const FOCUS_STAYS = 'srujaFocusStays'

/**
 * Ends the typing in a field so far without moving the focus. The field is told the focus left, as the browser tells
 * it, so it writes what was typed, and the focus and the caret stay for when the page is back in sight. It is told
 * rather than blurred because WebKit sends no focus events to a page that is not the focused one, as one going away
 * or out of sight no longer is.
 */
export function endTyping(field: HTMLInputElement | HTMLTextAreaElement): void {
  const told = new FocusEvent('focusout', { bubbles: true })
  Object.defineProperty(told, FOCUS_STAYS, { value: true })
  field.dispatchEvent(told)
}

/**
 * Runs `move`, which takes the focus elsewhere. Returns the field that had the focus when the browser did not tell it
 * that it was left, as it does not in a page that is not the focused one, and otherwise null. A box like that stays
 * open looking ready for typing, so whoever took the focus has to give it back.
 */
export function fieldLeftUntold(move: () => void): Element | null {
  const field = document.activeElement
  if (field === null || (field.tagName !== 'INPUT' && field.tagName !== 'TEXTAREA')) {
    move()
    return null
  }
  let isTold = false
  const noteTold = () => (isTold = true)
  field.addEventListener('focusout', noteTold)
  move()
  field.removeEventListener('focusout', noteTold)
  return isTold || document.activeElement === field ? null : field
}

/**
 * Whether the focus comes back to the field after this blur: it is `endTyping`, or the whole page lost the focus, as on a
 * switch to another tab or app. The browser then keeps the field as the active element, and does not when the focus moves
 * within the page. A box that closes when it is left reads it to write what was typed and stay open.
 */
export function focusStays({ nativeEvent }: { nativeEvent: Event }): boolean {
  if (nativeEvent === undefined) return false
  const field = nativeEvent.target as Element | null
  return FOCUS_STAYS in nativeEvent || (field !== null && field.ownerDocument?.activeElement === field)
}

/**
 * Selects the whole of a name as its box opens, so typing replaces it. Given as the box's `ref` and not on focus: the focus
 * also comes back from another tab, where the next key must go on in what was typed.
 */
export const selectOnOpen = (input: HTMLInputElement | null) => input?.select()

/** Gives a drawn block the keyboard focus, without the page scrolling to it. */
export function focusBlock(id: string): void {
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
}
