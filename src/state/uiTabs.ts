import type { StateCreator } from 'zustand'
import { toastsWhileInspecting } from './uiToasts.ts'
import type { UiState } from './ui.ts'

/* The tab of the side panel: which of its pages is open. */

export type Tab = 'changes' | 'review' | 'properties' | 'challenge' | 'flows'

export type TabsSlice = {
  tab: Tab
  reviewField?: string
  setTab: (tab: Tab, reviewField?: string) => void
}

export const createTabsSlice: StateCreator<UiState, [], [], TabsSlice> = (set) => ({
  tab: 'review',
  setTab: (tab, reviewField) => set((state) => ({
    tab,
    reviewField,
    toasts: tab === 'properties' ? toastsWhileInspecting(state.toasts) : state.toasts,
  })),
})
