import { createContext } from 'react'

/** Holds what had the focus when a sheet was opened, or null until a dialog of that sheet has read it. */
export type SheetOpener = { current: HTMLElement | null }

/**
 * Shared by the dialog that says a sheet is loading and the sheet that replaces it. A press can leave nothing focused
 * between the two, and the second could then not tell where to give the focus back.
 */
export const SheetOpenerContext = createContext<SheetOpener | null>(null)

/**
 * Returns what the focus goes back to when `card` closes: what is focused now, or the opener of the sheet when the focus
 * is on nothing or already in the card. Keeps the first one it finds in `sheetOpener`.
 */
export function focusBefore(card: HTMLElement | null, sheetOpener: SheetOpener | null): HTMLElement | null {
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (sheetOpener === null) return focused
  if (focused === null || focused === document.body || card?.contains(focused)) return sheetOpener.current ?? focused
  sheetOpener.current ??= focused
  return focused
}
