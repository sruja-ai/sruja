import type { StateCreator } from 'zustand'
import { toastsWhileInspecting } from './uiToasts.ts'
import type { UiState } from './ui.ts'

/*
 * The selection: what is picked on the canvas. Picking something opens its properties, so the slice
 * reaches into the tab slice.
 */

export type SelectionSlice = {
  selected: { nodes: string[]; edges: string[] }

  /** Replaces the selection. Picking something opens its properties unless `keepTab` is set. */
  select: (selection: { nodes?: string[]; edges?: string[] }, options?: { keepTab?: boolean }) => void
  /** Puts one thing in or out of the selection. Putting one in opens its properties. */
  setSelected: (kind: 'nodes' | 'edges', id: string, selected: boolean) => void
}

export const createSelectionSlice: StateCreator<UiState, [], [], SelectionSlice> = (set) => ({
  selected: { nodes: [], edges: [] },
  select: (selection, options) =>
    set((state) => {
      const picked = { nodes: selection.nodes ?? [], edges: selection.edges ?? [] }
      // Clearing the selection is not picking something, so it leaves the tab alone.
      const empty = picked.nodes.length === 0 && picked.edges.length === 0
      const keepTab = options?.keepTab || empty
      // A block that is no longer selected is no longer being renamed.
      const renaming = picked.nodes.includes(state.renaming ?? '') ? state.renaming : null
      const toasts = empty ? state.toasts : toastsWhileInspecting(state.toasts)
      return { toasts, reviewField: undefined, selected: picked, tab: keepTab ? state.tab : 'properties', renaming }
    }),
  setSelected: (kind, id, selected) =>
    set((state) => {
      const others = state.selected[kind].filter((selectedId) => selectedId !== id)
      const toasts = selected ? toastsWhileInspecting(state.toasts) : state.toasts
      return { toasts, reviewField: undefined, selected: { ...state.selected, [kind]: selected ? [...others, id] : others }, tab: selected ? 'properties' : state.tab }
    }),
})
