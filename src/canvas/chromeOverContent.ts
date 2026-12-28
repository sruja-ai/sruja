/*
 * The controls that stand over the canvas — the Add button and the way into a talk — are drawn over the drawing, and after
 * a zoom or a fit a block or a group's name can lie under one of them. Such a control then stands back: the canvas's styles
 * let the drawing show through it (is-over-content) until the pointer or the keyboard asks for it again. Nothing here
 * moves the view, so a zoom keeps its anchor and a pan stays where it was put.
 */

/** The controls standing over the canvas that stand back over the drawing. */
export const STANDING_CONTROLS = '.canvas-add, .canvas-play'

/** A rectangle on the page, as the DOM gives it. */
export type PageRect = { left: number; top: number; right: number; bottom: number }

/** True if the two rectangles share a point, touching edges not counted. */
export function pageRectsOverlap(a: PageRect, b: PageRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

/** True if any of `drawn`, the parts of the drawing a control must not hide, lies under any part of `rect`. */
export function underDrawing(rect: PageRect, drawn: readonly PageRect[]): boolean {
  return drawn.some((box) => pageRectsOverlap(rect, box))
}

/**
 * The parts of the drawing a control must not hide, each as it stands on the page: every block and note, and the name of
 * every group whose name is on show (one hidden at low zoom is kept for screen readers alone, and does not count).
 */
function drawnParts(surface: HTMLElement): PageRect[] {
  return [...surface.querySelectorAll<HTMLElement>('.react-flow__node[data-id]')].flatMap((node) => {
    const title = node.querySelector<HTMLElement>(':scope > .group:not([data-name-hidden="true"]) > .group__title')
    if (title) return [title]
    return node.querySelector(':scope > .block, :scope > .note') ? [node] : []
  }).map((part) => part.getBoundingClientRect())
}

/** Marks each control standing over the canvas that is over the drawing, and unmarks each that is clear of it. */
export function markChromeOverContent(surface: HTMLElement): void {
  const drawn = drawnParts(surface)
  for (const control of surface.querySelectorAll<HTMLElement>(STANDING_CONTROLS)) {
    const rect = control.getBoundingClientRect()
    control.classList.toggle('is-over-content', rect.right > rect.left && underDrawing(rect, drawn))
  }
}
