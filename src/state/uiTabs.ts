import { rememberedMarks, rememberMarks } from './reviewMarks.ts'
import type { StateCreator } from 'zustand'
import { toastsWhileInspecting } from './uiToasts.ts'
import type { UiState } from './ui.ts'

/* The tab of the side panel: which of its pages is open. */

export type Tab = 'changes' | 'review' | 'properties' | 'challenge' | 'flows'

export type TabsSlice = {
  reviewMarks: boolean
  setDefaultTab: (challenge: boolean) => void
  tab: Tab
  reviewField?: string
  setTab: (tab: Tab, reviewField?: string) => void
}

export const createTabsSlice: StateCreator<UiState, [], [], TabsSlice> = (set, get) => {
  const reviewMarks = rememberedMarks()
  return {
    reviewMarks,
    tab: reviewMarks ? 'review' : 'properties',
    setDefaultTab: (challenge) => get().setTab(challenge ? 'challenge' : get().reviewMarks ? 'review' : 'properties'),
    setTab: (tab, reviewField) => set((state) => ({
      ...(tab === 'review' && !state.reviewMarks && rememberMarks(true)),
      tab,
      reviewField,
      toasts: tab === 'properties' ? toastsWhileInspecting(state.toasts) : state.toasts,
    })),
  }
}
