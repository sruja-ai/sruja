import type { StateCreator } from 'zustand'
import type { UiState } from './ui.ts'

/* The tab of the side panel: which of its pages is open. */

export type Tab = 'review' | 'properties' | 'challenge' | 'flows'

export type TabsSlice = {
  tab: Tab
  reviewField?: string
  setTab: (tab: Tab, reviewField?: string) => void
}

export const createTabsSlice: StateCreator<UiState, [], [], TabsSlice> = (set) => ({
  tab: 'review',
  setTab: (tab, reviewField) => set({ tab, reviewField }),
})
