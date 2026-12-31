import { useUi } from './ui.ts'
import type { UiState } from './ui.ts'

/*
 * The two facts differ: may not edit (viewOnly) and is previewing (previewLock). commitDraft refuses while viewOnly is
 * set, so the preview must never set it; chrome reads its own selector so a source test can tell chrome from a guard.
 */

/** True when editing is held, whether by view-friendly mode or by a proposal preview on the canvas. */
export function editingLocked(ui: Pick<UiState, 'viewOnly' | 'previewLock'>): boolean {
  return ui.viewOnly || ui.previewLock
}

export function useEditingLocked(): boolean {
  return useUi(editingLocked)
}

/** True when the view-friendly chrome should show, following view-friendly mode alone and ignoring the preview. */
export function viewOnlyChrome(ui: Pick<UiState, 'viewOnly'>): boolean {
  return ui.viewOnly
}

export function useViewOnlyChrome(): boolean {
  return useUi(viewOnlyChrome)
}
