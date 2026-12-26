/*
 * Controls how much detail the canvas draws when zoomed out, without re-rendering nodes on every
 * zoom step. Nothing here is saved in the diagram or read by exports.
 */

export type ZoomDetail = 'full' | 'low'

/** Zoom level below which secondary canvas detail hides (below the 0.6 readable-fit floor). */
export const ZOOM_DETAIL_ENTER_LOW = 0.55

/** Zoom level at or above which full canvas detail returns (hysteresis gap prevents flicker). */
export const ZOOM_DETAIL_EXIT_LOW = 0.62

/** Minimum on-screen height of block and group names in pixels when zoomed out. */
export const MIN_SCREEN_NAME_PX = 11

/** Target on-screen font size for block names when zoomed out (buffer avoids subpixel dips under 11 px). */
export const LOW_ZOOM_BLOCK_PX = 11.2

/** Preferred on-screen font size for group names when zoomed out, falling back toward 11.2 px. */
const GROUP_CANDIDATE_PX = [14, 13, 12, 11.2] as const

const BLOCK_PAD_X = 6
const BLOCK_PAD_Y = 8
const GROUP_PAD_X = 8
const GROUP_PAD_Y = 12
const LINE_HEIGHT_RATIO = 1.05

/**
 * Returns the next zoom-detail mode with hysteresis around the threshold so small wheel or pinch
 * movements do not flicker between modes.
 */
export function nextZoomDetail(current: ZoomDetail, zoom: number): ZoomDetail {
  if (current === 'full' && zoom < ZOOM_DETAIL_ENTER_LOW) return 'low'
  if (current === 'low' && zoom >= ZOOM_DETAIL_EXIT_LOW) return 'full'
  return current
}

export type TextMeasure = (text: string, fontSizePx: number) => number

export type LowZoomFit =
  | { shown: false }
  | { shown: true; fontSizePx: number; wrap: boolean }

/** True if `name` fits within `maxWidth` on at most two word-wrapped lines using `measure`. */
function fitsTwoLines(name: string, fontSizePx: number, maxWidth: number, measure: TextMeasure): boolean {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return false
  let best = Infinity
  for (let split = 1; split < words.length; split++) {
    const first = words.slice(0, split).join(' ')
    const second = words.slice(split).join(' ')
    const widest = Math.max(measure(first, fontSizePx), measure(second, fontSizePx))
    if (widest < best) best = widest
  }
  return best <= maxWidth
}

/**
 * Decides whether a block or group name fits cleanly at or above `MIN_SCREEN_NAME_PX` on screen at
 * `zoom`, given its box size in canvas units. Returns `{ shown: false }` rather than shrinking
 * below the readable floor or overflowing the box.
 */
export function fitNameAtZoom(
  name: string,
  boxWidth: number,
  boxHeight: number,
  zoom: number,
  kind: 'block' | 'group',
  measure: TextMeasure,
): LowZoomFit {
  const trimmed = name.trim()
  if (!trimmed || !Number.isFinite(zoom) || zoom <= 0) return { shown: false }

  const padX = kind === 'group' ? GROUP_PAD_X : BLOCK_PAD_X
  const padY = kind === 'group' ? GROUP_PAD_Y : BLOCK_PAD_Y
  const availW = boxWidth - padX
  const availH = boxHeight - padY
  if (availW <= 0 || availH <= 0) return { shown: false }

  const candidates = kind === 'group' ? GROUP_CANDIDATE_PX : [LOW_ZOOM_BLOCK_PX]
  const baseCanvasPx = kind === 'group' ? 12 : 13

  // Prefer a single readable line before wrapping so group headers stay compact above their boxes.
  for (const screenPx of candidates) {
    const fontSizePx = Math.max(baseCanvasPx, screenPx / zoom)
    const lineH = fontSizePx * LINE_HEIGHT_RATIO
    if (lineH <= availH && measure(trimmed, fontSizePx) <= availW) {
      return { shown: true, fontSizePx, wrap: false }
    }
  }
  for (const screenPx of candidates) {
    const fontSizePx = Math.max(baseCanvasPx, screenPx / zoom)
    const lineH = fontSizePx * LINE_HEIGHT_RATIO
    if (lineH * 2 <= availH && fitsTwoLines(trimmed, fontSizePx, availW, measure)) {
      return { shown: true, fontSizePx, wrap: true }
    }
  }

  return { shown: false }
}

/** Quantizes zoom so DOM label measurements run only on meaningful zoom steps during gestures. */
export function zoomMeasureBucket(zoom: number): number {
  return Math.round(zoom * 50)
}

let cachedContext: CanvasRenderingContext2D | null | undefined

function textWidthMeasurer(fontFamily: string, fontWeight: string): TextMeasure {
  if (cachedContext === undefined) {
    cachedContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }
  const ctx = cachedContext
  if (!ctx) {
    return (text, fontSizePx) => text.length * fontSizePx * 0.56
  }
  return (text, fontSizePx) => {
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`
    return ctx.measureText(text).width
  }
}

/**
 * Updates low-zoom name visibility and sizing directly on the DOM inside `surface`, avoiding
 * React re-renders for every node while panning or zooming.
 */
export function applyLowZoomLabels(surface: HTMLElement, detail: ZoomDetail, zoom: number): void {
  const blocksAndGroups = surface.querySelectorAll<HTMLElement>('.react-flow__node[data-id] > :is(.block, .group)')
  if (detail === 'full') {
    for (const el of blocksAndGroups) {
      el.removeAttribute('data-name-hidden')
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
    }
    return
  }

  const fontFamily = getComputedStyle(surface).fontFamily || 'system-ui, sans-serif'
  const measure = textWidthMeasurer(fontFamily, '600')

  for (const el of blocksAndGroups) {
    const wrapper = el.parentElement
    if (!wrapper) continue
    const width = Number.parseFloat(wrapper.style.width) || el.offsetWidth
    const height = Number.parseFloat(wrapper.style.height) || el.offsetHeight
    const kind = el.classList.contains('group') ? 'group' : 'block'
    const nameEl = el.querySelector<HTMLElement>(kind === 'group' ? '.group__name' : '.block__name')
    if (!nameEl) continue

    const parts = nameEl.querySelectorAll<HTMLElement>('.block__line')
    const rawName = parts.length > 0
      ? [...parts].map((part) => part.textContent ?? '').join(' ')
      : (nameEl.textContent ?? '')
    const fit = fitNameAtZoom(rawName, width, height, zoom, kind, measure)
    if (!fit.shown) {
      el.setAttribute('data-name-hidden', 'true')
      el.removeAttribute('data-name-wrap')
      el.style.removeProperty('--low-zoom-font')
    } else {
      el.removeAttribute('data-name-hidden')
      if (fit.wrap) el.setAttribute('data-name-wrap', 'true')
      else el.removeAttribute('data-name-wrap')
      if (kind === 'group') el.style.setProperty('--low-zoom-font', `${fit.fontSizePx.toFixed(1)}px`)
      else el.style.removeProperty('--low-zoom-font')
    }
  }
}
