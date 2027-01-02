import { rememberedMarks, rememberMarks } from './reviewMarks.ts'
import type { StateCreator } from 'zustand'
import { toastsWhileInspecting } from './uiToasts.ts'
import type { UiState } from './ui.ts'

/* The tab of the side panel: which of its pages is open. */

export type Tab = 'changes' | 'review' | 'context' | 'properties' | 'challenge' | 'flows'

export type TabsSlice = {
  showAssumptions: boolean
  reviewMarks: boolean
  /** True when review marks were enabled temporarily for a landing link rather than saved by the user. */
  reviewMarksFromLink?: boolean
  setDefaultTab: (challenge: boolean) => void
  tab: Tab
  reviewField?: string
  setTab: (tab: Tab, reviewField?: string) => void
}

export const createTabsSlice: StateCreator<UiState, [], [], TabsSlice> = (set, get) => {
  const reviewMarks = rememberedMarks()
  return {
    showAssumptions: false,
    reviewMarks,
    reviewMarksFromLink: false,
    tab: reviewMarks ? 'review' : 'properties',
    setDefaultTab: (challenge) => {
      const state = get()
      const marks = state.reviewMarksFromLink ? rememberedMarks() : state.reviewMarks
      if (state.reviewMarksFromLink) set({ reviewMarks: marks, reviewMarksFromLink: false })
      get().setTab(challenge ? 'challenge' : marks ? 'review' : 'properties')
    },
    setTab: (tab, reviewField) => set((state) => ({
      ...(tab === 'review' && !state.reviewMarks && { ...rememberMarks(true), reviewMarksFromLink: false }),
      tab,
      reviewField,
      toasts: tab === 'properties' ? toastsWhileInspecting(state.toasts) : state.toasts,
    })),
  }
}
