import { create } from 'zustand'
import { createCanvasSlice } from './uiCanvas.ts'
import { createFlowsSlice } from './uiFlows.ts'
import { createPanelsSlice, minimizedChats } from './uiPanels.ts'
import { createPresentationSlice } from './uiPresentation.ts'
import { createReviewSlice } from './uiReview.ts'
import { createSelectionSlice } from './uiSelection.ts'
import { createSessionSlice } from './uiSession.ts'
import { createSheetsSlice } from './uiSheets.ts'
import { createTabsSlice } from './uiTabs.ts'
import { createToastsSlice } from './uiToasts.ts'
import type { CanvasSlice } from './uiCanvas.ts'
import type { FlowsSlice } from './uiFlows.ts'
import type { PanelsSlice } from './uiPanels.ts'
import type { PresentationSlice } from './uiPresentation.ts'
import type { ReviewSlice } from './uiReview.ts'
import type { SelectionSlice } from './uiSelection.ts'
import type { SessionSlice } from './uiSession.ts'
import type { SheetsSlice } from './uiSheets.ts'
import type { TabsSlice } from './uiTabs.ts'
import type { ToastsSlice } from './uiToasts.ts'

/** How the app looks. "system" follows the setting of the computer. */
export type Theme = 'system' | 'light' | 'dark' | 'projector'
export type ResolvedTheme = Exclude<Theme, 'system'>

/** How the last save went, for the status line. */
export type SavedState = 'idle' | 'saving' | 'saved' | 'unsaved'

// The types each slice owns, still read from here so the store module stays the one to import.
export type { Toast } from './uiToasts.ts'
export type { Away, Presentation } from './uiPresentation.ts'
export type { RecordingVisit, RecordingContext } from './uiFlows.ts'
export type { MorePage, DetailRequest, DeleteRequest } from './uiSheets.ts'
export type { Tool, ContextMenu, QuickAdd } from './uiCanvas.ts'
export type { BadgeTarget, BadgeHover, ReviewFocus, ReviewScope, ReviewView } from './uiReview.ts'

/**
 * What is on screen but not in the diagram: the selection, which tab is open, messages, and the rest
 * of the interface's state, concern by concern. None of this belongs in the saved file or in undo
 * history, so it lives apart from the diagram. It is one zustand store, composed of one slice per
 * concern into the one hook.
 */
export type UiState = SelectionSlice &
  TabsSlice &
  PanelsSlice &
  ToastsSlice &
  PresentationSlice &
  ReviewSlice &
  SheetsSlice &
  CanvasSlice &
  FlowsSlice &
  SessionSlice & {
    theme: Theme
    /** How the last save went, for the status line. */
    saved: SavedState
    setTheme: (theme: Theme) => void
    setSaved: (saved: SavedState) => void
  }

export const useUi = create<UiState>()((set, get, api) => ({
  ...createSelectionSlice(set, get, api),
  ...createTabsSlice(set, get, api),
  ...createPanelsSlice(set, get, api),
  ...createToastsSlice(set, get, api),
  ...createPresentationSlice(set, get, api),
  ...createReviewSlice(set, get, api),
  ...createSheetsSlice(set, get, api),
  ...createCanvasSlice(set, get, api),
  ...createFlowsSlice(set, get, api),
  ...createSessionSlice(set, get, api),
  theme: 'system',
  saved: 'idle',
  setTheme: (theme) => set({ theme }),
  setSaved: (saved) => set({ saved }),
}))

// The toolbar, question badges and navigation can each open the inspector. Hand its space back
// on that transition, including when a caller restores a view directly with setState.
useUi.subscribe((ui, before) => {
  if (ui.panelOpen && !before.panelOpen && (ui.drawingChat === 'visible' || ui.askAi === 'visible')) {
    useUi.setState(minimizedChats(ui))
  }
})
