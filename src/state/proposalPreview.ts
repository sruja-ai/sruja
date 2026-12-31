import { create } from 'zustand'
import type { PreviewDrawing } from '../canvas/previewDrawing.ts'
import { useDiagrams } from './diagrams.ts'
import { useUi } from './ui.ts'

/*
 * The proposal preview as the page holds it: what the canvas draws as ghosts, the checked draft
 * Accept would write, or the warning that stands in place of a preview. The canvas is locked only
 * while a delta is shown, and through `previewLock`, never `viewOnly`: that one is the person's
 * editing access, which `commitDraft` refuses on, so the preview neither sets it nor clears it.
 */

type PreviewEntry = { drawing: PreviewDrawing; owner: symbol }

type ProposalPreviewState = {
  drawing: PreviewDrawing | null
  /** Why nothing can be previewed, in place of a preview. Never set beside a delta. */
  warning: string | null
  /** The mounted review that owns the current preview or warning, so another review closing cannot clear it. */
  owner: symbol | null
  /** Active owned previews in open order; closing the top preview restores the previous one. */
  stack: PreviewEntry[]
  /** Shows a delta, forgets any warning, pushes/promotes ownership and locks the canvas. */
  show: (drawing: PreviewDrawing, owner?: symbol) => void
  /** Shows a warning in place of a preview and unlocks the canvas, restoring any other still-open owned preview. */
  warn: (message: string, owner?: symbol) => void
  /** Removes the caller's preview (or clears all when unowned), restoring any previous owned preview and its lock. */
  clear: (owner?: symbol) => void
}

const activeFrom = (stack: PreviewEntry[]) => {
  const top = stack.at(-1)
  return top ? { drawing: top.drawing, warning: null, owner: top.owner, stack } : { drawing: null, warning: null, owner: null, stack }
}

export const useProposalPreview = create<ProposalPreviewState>()((set, get) => ({
  drawing: null,
  warning: null,
  owner: null,
  stack: [],
  show: (drawing, owner) => {
    if (owner === undefined) {
      set({ drawing, warning: null, owner: null, stack: [] })
      useUi.getState().setPreviewLock(true)
      return
    }
    const rest = get().stack.filter((entry) => entry.owner !== owner)
    const stack = [...rest, { drawing, owner }]
    set(activeFrom(stack))
    useUi.getState().setPreviewLock(true)
  },
  warn: (message, owner) => {
    if (owner === undefined) {
      set({ drawing: null, warning: message, owner: null, stack: [] })
      useUi.getState().setPreviewLock(false)
      return
    }
    const current = get()
    const stack = current.stack.filter((entry) => entry.owner !== owner)
    if (stack.length > 0) {
      set(activeFrom(stack))
      useUi.getState().setPreviewLock(true)
      return
    }
    if (current.owner !== null && current.owner !== owner) return
    set({ drawing: null, warning: message, owner, stack: [] })
    useUi.getState().setPreviewLock(false)
  },
  clear: (owner) => {
    if (owner === undefined) {
      set({ drawing: null, warning: null, owner: null, stack: [] })
      useUi.getState().setPreviewLock(false)
      return
    }
    const current = get()
    const stack = current.stack.filter((entry) => entry.owner !== owner)
    if (stack.length > 0) {
      set(activeFrom(stack))
      useUi.getState().setPreviewLock(true)
      return
    }
    if (current.owner !== null && current.owner !== owner) return
    set({ drawing: null, warning: null, owner: null, stack: [] })
    useUi.getState().setPreviewLock(false)
  },
}))

/** Clears the preview whenever the open diagram changes, so a preview never outlives the drawing it was made for. Returns the subscription's removal. */
export function clearOnDiagramChange(): () => void {
  return useDiagrams.subscribe((state, before) => {
    if (state.id !== before.id) useProposalPreview.getState().clear()
  })
}
