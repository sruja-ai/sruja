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
    if (event.target.closest('.selection-bar')) event.target.closest<HTMLElement>('main.app__canvas')?.focus({ preventScroll: true })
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

/** Gives a drawn block the keyboard focus, without the page scrolling to it. */
export function focusBlock(id: string): void {
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
}
