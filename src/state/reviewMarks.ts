import { pageStorage } from '../io/storage.ts'
import type { UiState } from './ui.ts'

const KEY = 'sruja:review-marks'

export function rememberedMarks(): boolean {
  try {
    return pageStorage().getItem(KEY) === 'on'
  } catch {
    return false
  }
}

/** Keep this browser choice apart from the diagram and its shared copies. */
export function rememberMarks(reviewMarks: boolean) {
  try {
    pageStorage().setItem(KEY, reviewMarks ? 'on' : 'off')
  } catch {
    // The UI store still holds the choice for this visit.
  }
  return { reviewMarks }
}

export function showMarks(state: UiState): boolean {
  return state.reviewMarks && !state.presenting
}
