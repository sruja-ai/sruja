import { create } from 'zustand'
import type { PreviewDelta } from '../canvas/previewDelta.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams } from './diagrams.ts'
import { useUi } from './ui.ts'

/*
 * The proposal preview as the page holds it: what the canvas draws as ghosts, the checked draft
 * Accept would write, or the warning that stands in place of a preview. The canvas is locked only
 * while a delta is shown, and through `previewLock`, never `viewOnly`: that one is the person's
 * editing access, which `commitDraft` refuses on, so the preview neither sets it nor clears it.
 */

type ProposalPreviewState = {
  delta: PreviewDelta | null
  /** The checked draft the delta was taken against, which Accept applies. */
  checked: Model | null
  /** Why nothing can be previewed, in place of a preview. Never set beside a delta. */
  warning: string | null
  /** The mounted review that owns the current preview or warning, so another review closing cannot clear it. */
  owner: symbol | null
  /** Shows a delta, forgets any warning, claims ownership and locks the canvas. */
  show: (delta: PreviewDelta, checked: Model, owner?: symbol) => void
  /** Shows a warning in place of a preview and unlocks the canvas, when owned by the caller or unowned. */
  warn: (message: string, owner?: symbol) => void
  /** Forgets the delta, the draft and any warning, and unlocks the canvas, when owned by the caller or unowned. */
  clear: (owner?: symbol) => void
}

const mayChange = (current: symbol | null, owner?: symbol) => owner === undefined || current === null || current === owner

export const useProposalPreview = create<ProposalPreviewState>()((set, get) => ({
  delta: null,
  checked: null,
  warning: null,
  owner: null,
  show: (delta, checked, owner) => {
    set({ delta, checked, warning: null, owner: owner ?? null })
    useUi.getState().setPreviewLock(true)
  },
  warn: (message, owner) => {
    if (!mayChange(get().owner, owner)) return
    set({ delta: null, checked: null, warning: message, owner: owner ?? null })
    useUi.getState().setPreviewLock(false)
  },
  clear: (owner) => {
    if (!mayChange(get().owner, owner)) return
    set({ delta: null, checked: null, warning: null, owner: null })
    useUi.getState().setPreviewLock(false)
  },
}))

/** Clears the preview whenever the open diagram changes, so a preview never outlives the drawing it was made for. Returns the subscription's removal. */
export function clearOnDiagramChange(): () => void {
  return useDiagrams.subscribe((state, before) => {
    if (state.id !== before.id) useProposalPreview.getState().clear()
  })
}
