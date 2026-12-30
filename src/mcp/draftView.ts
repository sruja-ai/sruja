import type { UiState } from '../state/ui.ts'
import type { Model } from '../model/types.ts'

export type EditorDraft = { title: string; model: Model; view?: typeof draftView }

/** Show the drawing first. Keep explicit panel choices and restore marks on the next diagram. */
export function draftView({ panelsChosen }: UiState): Partial<UiState> {
  return {
    reviewMarks: false, reviewMarksFromLink: true, tab: 'properties',
    ...(!panelsChosen.panel && { panelOpen: false }),
    ...(!panelsChosen.palette && { paletteOpen: false }),
  }
}
