import { rememberMarks } from './reviewMarks.ts'
import type { StateCreator } from 'zustand'
import type { UiState } from './ui.ts'

/*
 * The side panels: which of them are shown, what the left one holds, and the hand-chosen overrides
 * of the window's own comings and goings. Showing the review reaches into the tab slice.
 */

type ChatState = 'closed' | 'visible' | 'minimized'

/** A minimized chat stays mounted with its unsent draft. */
export function minimizedChats({ drawingChat, askAi }: PanelsSlice) {
  const minimize = (chat: ChatState): ChatState => chat === 'visible' ? 'minimized' : chat
  return { drawingChat: minimize(drawingChat), askAi: minimize(askAi) }
}

export type PanelsSlice = {
  drawingChat: ChatState
  askAi: ChatState
  showChat: (chat: 'drawingChat' | 'askAi') => void
  paletteOpen: boolean
  panelOpen: boolean
  /** Whether the left panel shows the blocks or the system map. */
  paletteTab: 'blocks' | 'map'
  /** What was open before both side panels were hidden, so the same ones come back. */
  panelsBeforeHide: { paletteOpen: boolean; panelOpen: boolean } | null
  /**
   * Whether the person has shown or hidden each panel by hand. Until they have, a panel follows the window: shown
   * where there is room for both beside the canvas, and put away where there is not.
   */
  panelsChosen: { palette: boolean; panel: boolean }
  /** The blocks panel shows only its icons. */
  paletteCompact: boolean
  /**
   * The person asked for the names of the blocks in a window that folds them away while the review is open. For this visit
   * alone: the next starts with the panel following the window again.
   */
  paletteNamesByHand: boolean
  /**
   * The person asked for the whole map in a window that keeps the left panel a rail of the way down. For this visit alone:
   * the next starts with the panel following the window again.
   */
  mapByHand: boolean
  /**
   * The person folded the blocks panel to its rail in a window too narrow for two panels, where the rail is for the visit
   * alone: the next visit, and a wider window, are with the names again.
   */
  paletteNarrowRail: boolean

  /** Shows or hides the blocks panel, which is then the person's own choice. */
  togglePalette: () => void
  /** Shows or hides the review panel, which is then the person's own choice. */
  togglePanel: () => void
  /** Shows the review panel on its questions. Where that meant showing the panel, it is then the person's own choice. */
  showReview: () => void
  hideReview: () => void
  /** Puts away each panel the person has said nothing about when the window is too narrow for it (`narrow`), and shows them again when it is not. */
  followWindow: (narrow: boolean) => void
  /** Hides both side panels for a clean canvas. Pressed again, it brings back the ones that were open. */
  toggleAllPanels: () => void
  togglePaletteCompact: () => void
  /** Folds the blocks panel to its rail for this visit, in a window too narrow for two panels. */
  togglePaletteNarrowRail: () => void
  /** Chooses the blocks or the system map in the left panel. */
  setPaletteTab: (tab: 'blocks' | 'map') => void
  /** Says whether the names of the blocks were asked for in a window that would fold them away. */
  setPaletteNamesByHand: (asked: boolean) => void
  /** Says whether the whole map was asked for in a window that would keep it a rail. */
  setMapByHand: (asked: boolean) => void
}

export const createPanelsSlice: StateCreator<UiState, [], [], PanelsSlice> = (set) => ({
  drawingChat: 'closed',
  askAi: 'closed',
  showChat: (chat) => set(state => ({ ...minimizedChats(state), [chat]: 'visible', panelOpen: false })),
  paletteOpen: true,
  panelOpen: true,
  panelsBeforeHide: null,
  panelsChosen: { palette: false, panel: false },
  paletteTab: 'blocks',
  paletteCompact: false,
  paletteNamesByHand: false,
  mapByHand: false,
  paletteNarrowRail: false,

  togglePalette: () => set((state) => ({ paletteOpen: !state.paletteOpen, panelsChosen: { ...state.panelsChosen, palette: true } })),
  togglePanel: () => set((state) => ({ panelOpen: !state.panelOpen, panelsChosen: { ...state.panelsChosen, panel: true } })),
  showReview: () =>
    set((state) => ({ ...rememberMarks(true), reviewMarksFromLink: false, panelOpen: true, tab: 'review', reviewField: undefined, panelsChosen: state.panelOpen ? state.panelsChosen : { ...state.panelsChosen, panel: true } })),
  hideReview: () =>
    set((state) => ({
      ...rememberMarks(false),
      reviewMarksFromLink: false,
      questionTip: null,
      reviewFocus: null,
      reviewSelection: null,
      ...(state.tab === 'review' && { tab: 'properties', panelOpen: false, panelsChosen: { ...state.panelsChosen, panel: true } }),
    })),
  toggleAllPanels: () =>
    set((state) => {
      const chosen = { palette: true, panel: true }
      if (state.paletteOpen || state.panelOpen) {
        return { paletteOpen: false, panelOpen: false, panelsBeforeHide: { paletteOpen: state.paletteOpen, panelOpen: state.panelOpen }, panelsChosen: chosen }
      }
      const before = state.panelsBeforeHide ?? { paletteOpen: true, panelOpen: true }
      return { ...before, panelsBeforeHide: null, panelsChosen: chosen }
    }),
  followWindow: (narrow) =>
    set((state) => ({
      paletteOpen: state.panelsChosen.palette ? state.paletteOpen : !narrow,
      panelOpen: state.drawingChat === 'visible' || state.askAi === 'visible'
        ? false
        : state.panelsChosen.panel ? state.panelOpen : !narrow,
    })),
  togglePaletteCompact: () => set((state) => ({ paletteCompact: !state.paletteCompact })),
  togglePaletteNarrowRail: () => set((state) => ({ paletteNarrowRail: !state.paletteNarrowRail })),
  setPaletteTab: (paletteTab) => set({ paletteTab }),
  setPaletteNamesByHand: (paletteNamesByHand) => set({ paletteNamesByHand }),
  setMapByHand: (mapByHand) => set({ mapByHand }),
})
